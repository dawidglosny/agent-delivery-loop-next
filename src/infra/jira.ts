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

  setDescription: (as: As, issueIdOrKey: string, description: unknown) =>
    call<void>(as, route`/rest/api/3/issue/${issueIdOrKey}`, { method: 'PUT', body: { fields: { description } } }),

  addRemoteLink: (as: As, issueIdOrKey: string, url: string, title: string) =>
    call<{ id: number }>(as, route`/rest/api/3/issue/${issueIdOrKey}/remotelink`, {
      method: 'POST',
      body: { object: { url, title } },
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
  async myPermissions(issueId: string, permissions: string[]): Promise<Record<string, boolean>> {
    const r = await call<{ permissions: Record<string, { havePermission: boolean }> }>(
      'user',
      route`/rest/api/3/mypermissions?issueId=${issueId}&permissions=${permissions.join(',')}`,
    );
    return Object.fromEntries(Object.entries(r.permissions ?? {}).map(([k, v]) => [k, v.havePermission]));
  },
};
