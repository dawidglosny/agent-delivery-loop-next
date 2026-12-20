// Dates in indexed issue properties. Pure: no Forge imports.
// Jira's entity property index reads `date` values as YYYY-MM-DDThh:mm:ssZ (or a +hh:mm offset)
// and silently drops a value with milliseconds, so a JQL date alias never matched it (QA H2).

/** An instant as Jira's property index reads it: UTC, to the second, e.g. 2026-12-20T09:15:02Z. */
/** A value that is not a date is returned as given: a pure rule never throws on stored data. */
export const indexDate = (at: Date | string): string => {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? String(at) : d.toISOString().replace(/\.\d{3}Z$/, 'Z');
};

/** Whether a stored value is in the indexable form (older writes carry milliseconds). */
export const isIndexDate = (v: unknown): boolean => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(v);

/** YYYY-MM-DD in the viewer's time zone (frontend), so a late-evening action shows today's date (QA L2). */
export const localDay = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
