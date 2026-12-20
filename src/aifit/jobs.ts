// Trigger and queue handlers for AI-Fit (AF-FR-03, AF-FR-04, spec §7.6).
import { InvocationError, InvocationErrorCode, Queue } from '@forge/events';
import { planJobs, retryDecision, type JiraEvent, type Job } from './events';
import { scoreForIssue } from './service';
import { jira, JiraError } from '../infra/jira';
import { loadSettings } from '../infra/store';
import { trackOutcome } from '../outcome/service';

export const QUEUE_KEY = 'ai-fit-jobs';
const queue = new Queue({ key: QUEUE_KEY });

const log = (entry: Record<string, unknown>) => console.log(JSON.stringify(entry));

export const enqueue = async (jobs: Job[]) => {
  for (let i = 0; i < jobs.length; i += 50) {
    await queue.push(jobs.slice(i, i + 50).map((body) => ({ body })));
  }
};

/** The trigger does no REST work: it only plans and queues jobs. */
export async function onIssueEvent(event: JiraEvent) {
  const settings = await loadSettings();
  const plan = planJobs(event, settings);
  if (plan.jobs.length === 0) {
    log({ fn: 'onIssueEvent', eventType: event.eventType, issueId: event.issue?.id, code: `skipped: ${plan.skipped}` });
    return;
  }
  await enqueue(plan.jobs);
  log({ fn: 'onIssueEvent', eventType: event.eventType, issueId: event.issue?.id, jobs: plan.jobs.map((j) => j.kind) });
}

/** A value for a double-quoted JQL string. */
const jqlString = (v: string) => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

async function run(job: Job) {
  if (job.kind === 'rescore') {
    const out = await scoreForIssue(job.issueId, await loadSettings(), { as: 'app' });
    log({ fn: 'jobsConsumer', kind: job.kind, issueId: job.issueId, code: out.status === 'scored' ? (out.changed ? 'WRITTEN' : 'UNCHANGED') : 'NOT_APPLICABLE' });
    return;
  }
  if (job.kind === 'outcome') {
    const code = await trackOutcome(job.issueId);
    log({ fn: 'jobsConsumer', kind: job.kind, issueId: job.issueId, code });
    return;
  }
  if (job.kind !== 'dependents') {
    log({ fn: 'jobsConsumer', code: 'UNKNOWN_KIND' }); // a job from a newer version: never guess what it means
    return;
  }
  // Issues this one blocks, i.e. dependents whose C4.1 may have changed. The link type is the
  // admin's setting, and JQL names it by its outward description, which a site can rename.
  const settings = await loadSettings();
  const outward = await jira.linkTypeOutward('app', settings.blockingLinkTypeName);
  if (!outward) {
    log({ fn: 'jobsConsumer', kind: job.kind, code: 'LINK_TYPE_MISSING' });
    return;
  }
  const ids = await jira.searchIds('app', `issue in linkedIssues("${jqlString(job.issueKey)}", "${jqlString(outward)}")`, 100);
  await enqueue(ids.map((issueId) => ({ kind: 'rescore', issueId })));
  log({ fn: 'jobsConsumer', kind: job.kind, issueKey: job.issueKey, queued: ids.length });
}

export async function jobsConsumer(event: { body?: Job; retryContext?: { retryCount: number } }) {
  const job = event.body;
  if (!job) return;
  const attempt = (event.retryContext?.retryCount ?? 0) + 1;
  try {
    await run(job);
  } catch (e) {
    // No HTTP status: storage, network or queue error, retried as transient.
    const status = e instanceof JiraError ? e.status : undefined;
    if (status === 404) {
      log({ fn: 'jobsConsumer', kind: job.kind, code: 'NOT_FOUND' }); // deleted issue (AF-FR-08)
      return;
    }
    const d = retryDecision(status, attempt);
    log({ fn: 'jobsConsumer', kind: job.kind, code: d.retry ? 'RETRY' : 'DROPPED', status, attempt });
    if (d.retry) {
      return new InvocationError({
        retryAfter: d.afterSeconds,
        retryReason: status === 429 ? InvocationErrorCode.FUNCTION_UPSTREAM_RATE_LIMITED : InvocationErrorCode.FUNCTION_RETRY_REQUEST,
      });
    }
  }
}
