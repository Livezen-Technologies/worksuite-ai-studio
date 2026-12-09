/**
 * Blog posts = AI Studio's own release notes. CHANGELOG.md is read at build time ("## [1.19.0] — 2026-10-27 — Title"
 * followed by bullets), so every release is a post with no CMS and nothing to keep in sync.
 */
import history from '../../../docs/CHANGELOG-history.md?raw';
import current from '../../../CHANGELOG.md?raw';

/** Releases up to 1.50.0 live in docs/CHANGELOG-history.md (titled headings); newer ones in CHANGELOG.md (wsrel). */
const changelog = `${current}
${history}`;

export interface Post { slug: string; version: string; date: string; title: string; body: string; summary: string; category: string }

import { releaseSlug } from './slug';

/** A rough category from the title, for the blog filter. */
function categorise(t: string): string {
  const s = t.toLowerCase();
  if (/speech|whisper|transcri|voice|caption/.test(s)) return 'Speech';
  if (/train|pipeline|llm|fine-tune|agent|gpu/.test(s)) return 'Training';
  if (/dataset|data/.test(s)) return 'Data';
  if (/node|server|tunnel|enrol/.test(s)) return 'Nodes';
  if (/engine|package|gate|evaluation/.test(s)) return 'Engine';
  return 'Product';
}

let cache: Post[] | null = null;

export function posts(): Post[] {
  if (cache) return cache;
  const out: Post[] = [];
  const re = /^## \[(\d[^\]]*)\]\s*—\s*(\d{4}-\d{2}-\d{2})(?:\s*—\s*(.+))?$/gm;
  // A version in both files (1.50.0) keeps its titled history entry.
  const titled = new Set([...changelog.matchAll(re)].filter((h) => h[3]).map((h) => h[1]));
  const seen = new Set<string>();
  const heads = [...changelog.matchAll(re)];
  heads.forEach((m, i) => {
    const start = (m.index ?? 0) + m[0].length;
    const end = i + 1 < heads.length ? heads[i + 1].index ?? changelog.length : changelog.length;
    const body = changelog.slice(start, end).trim();
    const first = body.split('\n').find((l) => l.startsWith('- ')) ?? '';
    const summary = first.replace(/^- /, '').replace(/\*\*|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
    const [, version, date, t] = m;
    if (seen.has(version) || (!t && titled.has(version))) return;
    seen.add(version);
    const title = t ?? `Release ${version}`;
    out.push({ slug: releaseSlug(version, title), version, date, title: title.trim(), body, summary: summary.length > 220 ? summary.slice(0, 217) + '…' : summary, category: categorise(title) });
  });
  cache = out;
  return out;
}

export const latestPost = (): Post | undefined => posts()[0];
export const findPost = (slug: string): Post | undefined => posts().find((p) => p.slug === slug);

export function formatDate(d: string) {
  return new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}
