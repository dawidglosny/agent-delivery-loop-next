// Jira REST wrappers. asUser for panel reads and edits, asApp for background
// work and property writes (AI-Fit spec §7.8, §9.2).
import api, { route } from '@forge/api';

export type As = 'user' | 'app';

export class JiraError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'JiraError';
  }
}

const client = (as: As) => (as === 'user' ? api.asUser() : api.asApp());

type Route = ReturnType<typeof route>;

async function call<T>(as: As, path: Route, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await client(as).requestJira(path, {
    method: init?.method ?? 'GET',
    headers: { Accept: 'application/json', ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  if (!res.ok) {
    // Never include response bodies that may echo issue content in logs.
    throw new JiraError(res.status, `Jira request failed with status ${res.status}`);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export const jira = {
  getIssue: <T>(as: As, issueIdOrKey: string, fields: string[], properties: string[]) =>
    call<T>(
      as,
      route`/rest/api/3/issue/${issueIdOrKey}?fields=${fields.join(',')}&properties=${properties.join(',')}`,
    ),

  getRemoteLinks: <T>(as: As, issueIdOrKey: string) => call<T>(as, route`/rest/api/3/issue/${issueIdOrKey}/remotelink`),

  /** Number of child work items (`parent = KEY`). */
  async childCount(as: As, issueKey: string): Promise<number> {
    const r = await call<{ count?: number }>(as, route`/rest/api/3/search/approximate-count`, {
      method: 'POST',
      body: { jql: `parent = ${issueKey}` },
    });
    return typeof r?.count === 'number' ? r.count : 0;
  },

  getProperty: <T>(as: As, issueIdOrKey: string, key: string) =>
    call<{ key: string; value: T }>(as, route`/rest/api/3/issue/${issueIdOrKey}/properties/${key}`),

  setProperty: (as: As, issueIdOrKey: string, key: string, value: unknown) =>
    call<void>(as, route`/rest/api/3/issue/${issueIdOrKey}/properties/${key}`, { method: 'PUT', body: value }),

  deleteProperty: (as: As, issueIdOrKey: string, key: string) =>
    call<void>(as, route`/rest/api/3/issue/${issueIdOrKey}/properties/${key}`, { method: 'DELETE' }),

  setFields: (as: As, issueIdOrKey: string, fields: Record<string, unknown>) =>
    call<void>(as, route`/rest/api/3/issue/${issueIdOrKey}`, { method: 'PUT', body: { fields } }),

  setDescription: (as: As, issueIdOrKey: string, description: unknown) =>
    call<void>(as, route`/rest/api/3/issue/${issueIdOrKey}`, { method: 'PUT', body: { fields: { description } } }),

  addComment: (as: As, issueIdOrKey: string, body: unknown) =>
    call<{ id: string }>(as, route`/rest/api/3/issue/${issueIdOrKey}/comment`, { method: 'POST', body: { body } }),

  addRemoteLink: (as: As, issueIdOrKey: string, url: string, title: string) =>
    call<{ id: number }>(as, route`/rest/api/3/issue/${issueIdOrKey}/remotelink`, {
      method: 'POST',
      body: { object: { url, title } },
    }),

  /** Issues matching a JQL query, with fields and entity properties (one page). */
  search: <T>(as: As, jql: string, fields: string[], properties: string[], maxResults = 50) =>
    call<{ issues?: T[] }>(as, route`/rest/api/3/search/jql`, {
      method: 'POST',
      body: { jql, fields, properties, maxResults },
    }).then((r) => r?.issues ?? []),

  createIssue: (as: As, fields: Record<string, unknown>) =>
    call<{ id: string; key: string }>(as, route`/rest/api/3/issue`, { method: 'POST', body: { fields } }),

  createIssueLink: (as: As, typeName: string, inwardKey: string, outwardKey: string) =>
    call<void>(as, route`/rest/api/3/issueLink`, {
      method: 'POST',
      body: { type: { name: typeName }, inwardIssue: { key: inwardKey }, outwardIssue: { key: outwardKey } },
    }),

  /** Issue ids matching a JQL query (one page). */
  async searchIds(as: As, jql: string, maxResults = 50): Promise<string[]> {
    const r = await call<{ issues?: { id: string }[] }>(as, route`/rest/api/3/search/jql`, {
      method: 'POST',
      body: { jql, fields: ['id'], maxResults },
    });
    return (r?.issues ?? []).map((i) => String(i.id));
  },

  /** A global permission of the current user, such as ADMINISTER (Jira admin). */
  async hasGlobalPermission(permission: string): Promise<boolean> {
    const r = await call<{ permissions: Record<string, { havePermission: boolean }> }>(
      'user',
      route`/rest/api/3/mypermissions?permissions=${permission}`,
    );
    return Boolean(r.permissions?.[permission]?.havePermission);
  },

  /** A project permission of the current user, such as ADMINISTER_PROJECTS. */
  async hasProjectPermission(projectKey: string, permission: string): Promise<boolean> {
    const r = await call<{ permissions: Record<string, { havePermission: boolean }> }>(
      'user',
      route`/rest/api/3/mypermissions?projectKey=${projectKey}&permissions=${permission}`,
    );
    return Boolean(r.permissions?.[permission]?.havePermission);
  },

  listFields: () =>
    call<{ id: string; name: string; custom: boolean; schema?: { type?: string; custom?: string } }[]>('user', route`/rest/api/3/field`),

  listProjects: () =>
    call<{ values?: { id: string; key: string; name: string }[] }>('user', route`/rest/api/3/project/search?maxResults=50&orderBy=name&typeKey=software`).then(
      (r) => r?.values ?? [],
    ),

  projectIssueTypes: (projectKey: string) =>
    call<{ issueTypes?: { id: string; name: string; subtask?: boolean }[]; values?: { id: string; name: string; subtask?: boolean }[] }>(
      'user',
      route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`,
    ).then((r) => r?.issueTypes ?? r?.values ?? []),

  /** Status changes of a work item, oldest first: ISO time and the status ids (at most 20 pages of 100). */
  async statusChanges(as: As, issueId: string): Promise<{ at: string; to: string }[]> {
    const out: { at: string; to: string }[] = [];
    for (let page = 0, startAt = 0; page < 20; page++) {
      const r = await call<{ values?: { created?: string; items?: { fieldId?: string; field?: string; to?: string | null }[] }[]; isLast?: boolean }>(
        as,
        route`/rest/api/3/issue/${issueId}/changelog?startAt=${String(startAt)}&maxResults=100`,
      );
      const values = r?.values ?? [];
      for (const v of values) {
        const at = v.created ? new Date(v.created) : null;
        if (!at || Number.isNaN(at.getTime())) continue;
        for (const i of v.items ?? []) {
          if ((i.fieldId ?? i.field) === 'status' && i.to) out.push({ at: at.toISOString(), to: String(i.to) });
        }
      }
      if (r?.isLast !== false || values.length === 0) break;
      startAt += values.length;
    }
    return out;
  },

  /**
   * Times the description changed after `sinceIso`, from the newest changelog page (up to 50 entries).
   * Used after appending criteria to notice an edit that may have overwritten them.
   */
  async descriptionEditsSince(as: As, issueId: string, sinceIso: string): Promise<string[]> {
    type Page = { values?: { created?: string; items?: { fieldId?: string; field?: string }[] }[]; total?: number };
    const head = await call<Page>(as, route`/rest/api/3/issue/${issueId}/changelog?maxResults=1`);
    const startAt = Math.max(0, (head?.total ?? 0) - 50);
    const r = await call<Page>(as, route`/rest/api/3/issue/${issueId}/changelog?startAt=${String(startAt)}&maxResults=50`);
    const since = Date.parse(sinceIso);
    return (r?.values ?? [])
      .filter((v) => v.created && Date.parse(v.created) > since)
      .filter((v) => (v.items ?? []).some((i) => (i.fieldId ?? i.field) === 'description'))
      .map((v) => v.created as string);
  },

  /** The outward description of a link type ("blocks" for Blocks), as JQL `linkedIssues` names it; null when no type has that name. */
  async linkTypeOutward(as: As, name: string): Promise<string | null> {
    const r = await call<{ issueLinkTypes?: { name?: string; outward?: string }[] }>(as, route`/rest/api/3/issueLinkType`);
    return (r?.issueLinkTypes ?? []).find((t) => t.name === name)?.outward ?? null;
  },

  /** Ids of every status in the Done category. */
  async doneStatusIds(as: As): Promise<Set<string>> {
    const r = await call<{ id?: string; statusCategory?: { key?: string } }[]>(as, route`/rest/api/3/status`);
    return new Set((r ?? []).filter((x) => x.statusCategory?.key === 'done' && x.id).map((x) => String(x.id)));
  },

  /**
   * Whether another person can edit a work item (Task Poker TP-FR-62: a vote counts only while its
   * voter can). Asked as the app: a person can only ask Jira about their own permissions. Takes the
   * work item key: this endpoint answers 404 for an id.
   */
  /** A person's display name as the calling user may see it; null when Jira does not say. */
  async displayName(accountId: string): Promise<string | null> {
    const r = await call<{ displayName?: string }>('user', route`/rest/api/3/user?accountId=${accountId}`);
    return typeof r?.displayName === 'string' && r.displayName ? r.displayName : null;
  },

  async userCanEdit(issueKey: string, accountId: string): Promise<boolean> {
    const r = await call<{ accountId?: string }[]>(
      'app',
      route`/rest/api/3/user/permission/search?accountId=${accountId}&issueKey=${issueKey}&permissions=EDIT_ISSUES`,
    );
    return (r ?? []).some((u) => u.accountId === accountId);
  },

  async myPermissions(issueId: string, permissions: string[]): Promise<Record<string, boolean>> {
    const r = await call<{ permissions: Record<string, { havePermission: boolean }> }>(
      'user',
      route`/rest/api/3/mypermissions?issueId=${issueId}&permissions=${permissions.join(',')}`,
    );
    return Object.fromEntries(Object.entries(r.permissions ?? {}).map(([k, v]) => [k, v.havePermission]));
  },
};
