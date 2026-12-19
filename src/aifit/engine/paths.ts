// File paths a work item names, for the lane-vs-task fit check (ROADMAP "Later: Lane-vs-task fit").
// Pure, deterministic, no Forge imports. Only the paths and their class are kept: never the description text.

/** Classes in precedence order: a test UI file (foo.test.tsx) is a test, a Markdown file under components/ is docs. */
export type PathKind = 'test' | 'docs' | 'ui' | 'code';
export type PathHint = { path: string; kind: PathKind };

export const MAX_PATHS = 5;
export const MAX_PATH_CHARS = 120;

const URL_ANYWHERE = /https?:\/\/\S+/g;
/** A path with a folder (src/pay.ts) or a root file with a known extension (README.md). */
const PATH = /(?<![\w./@-])(?:[\w.-]+\/)+[\w.-]+\.[a-z]{1,5}(?![\w/])|(?<![\w./@-])[\w-]+\.(?:md|mdx|rst|adoc|ts|tsx|js|jsx|py|go|rb|java|kt|cs|css|scss|vue|svelte|json|ya?ml)(?![\w/.])/gi;

const TEST = /(^|\/)(tests?|__tests__|specs?|fixtures|__mocks__)\/|\.(test|spec)\.[a-z]+$|(^|\/)test_[\w-]+\.py$|_test\.(go|py)$/i;
const DOCS = /\.(md|mdx|rst|adoc|txt)$|(^|\/)docs?\//i;
const UI = /\.(tsx|jsx|css|scss|sass|less|vue|svelte|html)$|(^|\/)(components|styles|ui|frontend)\//i;

export function pathKind(path: string): PathKind {
  if (TEST.test(path)) return 'test';
  if (DOCS.test(path)) return 'docs';
  if (UI.test(path)) return 'ui';
  return 'code';
}

/**
 * The first MAX_PATHS unique paths named in the text (code blocks included, URLs excluded), with their class.
 * A version number or a domain is not a path: a path needs a folder, or a root file with a known extension.
 */
export function extractPaths(text: string): PathHint[] {
  const out: PathHint[] = [];
  const seen = new Set<string>();
  const clean = String(text ?? '').replace(URL_ANYWHERE, ' ');
  for (const m of clean.matchAll(PATH)) {
    const path = m[0].replace(/^\.\//, '');
    if (path.length > MAX_PATH_CHARS || /^\d+(\.\d+)+$/.test(path) || seen.has(path)) continue;
    seen.add(path);
    out.push({ path, kind: pathKind(path) });
    if (out.length >= MAX_PATHS) break;
  }
  return out;
}
