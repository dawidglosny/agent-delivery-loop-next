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

  /** Permissions of the current user on one issue. */
  async hasGlobalPermission(permission: string): Promise<boolean> {
    const r = await call<{ permissions: Record<string, { havePermission: boolean }> }>(
      'user',
      route`/rest/api/3/mypermissions?permissions=${permission}`,
    );
    return Boolean(r.permissions?.[permission]?.havePermission);
  },

  listFields: () =>
    call<{ id: string; name: string; custom: boolean; schema?: { type?: string; custom?: string } }[]>('user', route`/rest/api/3/field`),

  listProjects: () =>
    call<{ values?: { id: string; key: string; name: string }[] }>('user', route`/rest/api/3/project/search?maxResults=50&orderBy=name`).then(
      (r) => r?.values ?? [],
    ),

  projectIssueTypes: (projectKey: string) =>
    call<{ issueTypes?: { id: string; name: string; subtask?: boolean }[]; values?: { id: string; name: string; subtask?: boolean }[] }>(
      'user',
      route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`,
    ).then((r) => r?.issueTypes ?? r?.values ?? []),

  async myPermissions(issueId: string, permissions: string[]): Promise<Record<string, boolean>> {
    const r = await call<{ permissions: Record<string, { havePermission: boolean }> }>(
      'user',
      route`/rest/api/3/mypermissions?issueId=${issueId}&permissions=${permissions.join(',')}`,
    );
    return Object.fromEntries(Object.entries(r.permissions ?? {}).map(([k, v]) => [k, v.havePermission]));
  },
};
