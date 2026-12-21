// Task Poker UI: participant list and the AI-Fit readiness line.
import React from 'react';
import { Box, Inline, Lozenge, Text, User, xcss } from '@forge/react';
import { domainList } from '../../../aifit/copy';
import type { SessionView } from '../../../poker/domain/view';

export const Participants = ({ s }: { s: NonNullable<SessionView['session']> }) => (
  <Inline space="space.150" shouldWrap>
    {s.participants.map((p) => (
      <Inline key={p.accountId} space="space.050" alignBlock="center" shouldWrap>
        <User accountId={p.accountId} />
        <Lozenge appearance={p.hasVoted ? 'success' : 'default'}>{p.hasVoted ? 'Voted' : 'Waiting'}</Lozenge>
      </Inline>
    ))}
  </Inline>
);

/** "KAN-28" or "KAN-28 and KAN-29". */

export const ReadinessLine = ({ r, note }: { r: SessionView['readiness']; note: SessionView['readinessNote'] }) =>
  r ? (
    <Inline space="space.100" alignBlock="center" shouldWrap>
      <Lozenge appearance={r.band === 'agent' ? 'success' : r.band === 'hybrid' ? 'moved' : 'removed'}>{`AI-Fit ${r.score}/100`}</Lozenge>
      {r.bandCapped && <Lozenge appearance="removed">Capped by risk</Lozenge>}
      {(r.gapCount > 0 || (r.bandCapped && (r.capDomains?.length ?? 0) > 0)) && (
        <Text as="span" size="small" color="color.text.subtle">
          {[
            r.bandCapped && (r.capDomains?.length ?? 0) > 0 ? `Touches ${domainList(r.capDomains ?? [])}: a person reviews it.` : '',
            r.gapCount > 0 ? `${r.gapCount} gap${r.gapCount === 1 ? '' : 's'} to fix, listed in the AI-Fit panel.` : '',
          ]
            .filter(Boolean)
            .join(' ')}
        </Text>
      )}
    </Inline>
  ) : (
    <Text size="small" color="color.text.subtle">
      {note ?? 'No AI-Fit score yet.'}
    </Text>
  );


const STEPS = ['Vote', 'Resolve', 'Hand off', 'Review'] as const;
const stepOf = (state: NonNullable<SessionView['session']>['state']) => (state === 'VOTING' ? 0 : state === 'REVEALED' ? 1 : 2);
const headerBox = xcss({ paddingBlockEnd: 'space.050' });

/** Where the session is (Vote › Resolve › Hand off › Review), the round, and who has voted. */
export const StepHeader = ({ s }: { s: NonNullable<SessionView['session']> }) => {
  const at = stepOf(s.state);
  const binding = s.result?.binding;
  const bindingVoted = !!binding && !!s.votes?.some((v) => v.voterId === binding.executorId);
  // The steps already say where the session is; the side only adds what they can't: who voted, and a revote round.
  const status = [
    s.state !== 'VOTING' ? `${s.votedCount} of ${s.participantCount} voted` : '',
    s.state === 'REVEALED' && binding ? (bindingVoted ? "assignee's vote is binding" : "assignee didn't vote") : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <Box xcss={headerBox}>
      <Inline space="space.100" alignBlock="center" spread="space-between" shouldWrap>
        <Inline space="space.075" alignBlock="center" shouldWrap>
          {STEPS.flatMap((step, i) => [
            ...(i > 0 ? [<Text key={`${step}-sep`} as="span" color="color.text.subtlest">›</Text>] : []),
            // As spans: Jira gives every paragraph after the first a top margin, which tilts the row.
            <Text key={step} as="span" weight={i === at ? 'bold' : 'regular'} color={i < at ? 'color.text.success' : i === at ? 'color.text.brand' : 'color.text.subtle'}>
              {i < at ? `✓ ${step}` : step}
            </Text>,
          ])}
        </Inline>
        {(status || s.round > 1) && (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            {status && (
              <Text as="span" size="small" color="color.text.subtle">
                {status}
              </Text>
            )}
            {s.round > 1 && <Lozenge>{`Round ${s.round}`}</Lozenge>}
          </Inline>
        )}
      </Inline>
    </Box>
  );
};
