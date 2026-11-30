// Pure logic behind the global search: fuzzy matching, ranking, highlighting and the static page list.

export type SearchKind = 'page' | 'project' | 'environment' | 'target' | 'account' | 'certificate' | 'feed' | 'lifecycle' | 'policy' | 'variableSet';

export interface SearchEntry {
  key: string;
  kind: SearchKind;
  title: string;
  subtitle: string;
  path: string;
}

export interface MatchRange {
  start: number;
  end: number;
}

export interface Match {
  score: number;
  ranges: MatchRange[];
}

function isWordStart(text: string, index: number): boolean {
  return index === 0 || /[\s\-_./]/.test(text[index - 1]) || (/[a-z]/.test(text[index - 1]) && /[A-Z]/.test(text[index]));
}

function substringMatch(lowerText: string, text: string, needle: string): Match | null {
  const index = lowerText.indexOf(needle);
  if (index < 0) return null;

  const score = index === 0 ? 100 : isWordStart(text, index) ? 80 : 60;
  return { score: score - Math.min(index, 20) * 0.1, ranges: [{ start: index, end: index + needle.length }] };
}

function pushRange(ranges: MatchRange[], index: number) {
  const last = ranges[ranges.length - 1];

  if (last && last.end === index) last.end = index + 1;
  else ranges.push({ start: index, end: index + 1 });
}

// Letters in order, gaps allowed ("crsm" → "Create Script Module"); fewer, earlier pieces rank higher.
function subsequenceMatch(lowerText: string, needle: string): Match | null {
  const ranges: MatchRange[] = [];
  let cursor = 0;

  for (const char of needle) {
    const index = lowerText.indexOf(char, cursor);
    if (index < 0) return null;

    pushRange(ranges, index);
    cursor = index + 1;
  }

  return { score: 40 - ranges.length * 4 - ranges[0].start * 0.2, ranges };
}

export function fuzzyMatch(query: string, text: string): Match | null {
  const needle = query.trim().toLowerCase();
  if (!needle) return { score: 0, ranges: [] };

  const lowerText = text.toLowerCase();
  return substringMatch(lowerText, text, needle) ?? (needle.includes(' ') ? null : subsequenceMatch(lowerText, needle));
}

export interface RankedEntry extends SearchEntry {
  match: Match;
}

const KIND_WEIGHT: Record<SearchKind, number> = { project: 6, page: 5, environment: 4, target: 4, variableSet: 3, account: 3, certificate: 3, feed: 3, lifecycle: 3, policy: 2 };

// Best matches first; a project or page wins a tie against a less-visited kind.
export function rankEntries(entries: SearchEntry[], query: string, limit = 50): RankedEntry[] {
  return entries
    .map((entry) => ({ ...entry, match: fuzzyMatch(query, entry.title) }))
    .filter((entry): entry is RankedEntry => entry.match !== null)
    .sort((a, b) => b.match.score + KIND_WEIGHT[b.kind] - (a.match.score + KIND_WEIGHT[a.kind]) || a.title.localeCompare(b.title))
    .slice(0, limit);
}

export interface Segment {
  text: string;
  match: boolean;
}

export function highlightSegments(text: string, ranges: MatchRange[]): Segment[] {
  const segments: Segment[] = [];
  let cursor = 0;

  for (const range of ranges) {
    if (range.start > cursor) segments.push({ text: text.slice(cursor, range.start), match: false });
    segments.push({ text: text.slice(range.start, range.end), match: true });
    cursor = range.end;
  }

  if (cursor < text.length) segments.push({ text: text.slice(cursor), match: false });
  return segments;
}

// Every place the Deploy menu and rail lead to, so "Everything" can jump straight there.
export function pageEntries(spaceSlug: string): SearchEntry[] {
  const page = (title: string, subtitle: string, path: string): SearchEntry => ({ key: `page:${path}`, kind: 'page', title, subtitle, path: path.startsWith('/') ? path : `/${spaceSlug}/${path}` });

  return [
    page('Projects', 'Deploy', 'projects'),
    page('Import Projects', 'Deploy / Projects', 'projects/import'),
    page('Variable Sets', 'Deploy / Library', 'library/variables'),
    page('Infrastructure Overview', 'Deploy / Infrastructure', 'infrastructure/overview'),
    page('Deployment Targets', 'Deploy / Infrastructure', 'deployment/targets'),
    page('Add Deployment Target', 'Deploy / Infrastructure', 'deployment/targets/add'),
    page('Environments', 'Deploy / Infrastructure', 'environments'),
    page('Machine Policies', 'Deploy / Infrastructure', 'infrastructure/machinepolicies'),
    page('Accounts', 'Deploy / Manage', 'infrastructure/accounts'),
    page('Certificates', 'Deploy / Manage', 'library/certificates'),
    page('External Feeds', 'Deploy / Manage', 'external/feeds'),
    page('Lifecycles', 'Deploy / Manage', 'lifecycles'),
    page('Packages', 'Deploy / Manage', 'library/packages'),
    page('Chat', 'Deploy / Other', 'chat'),
    page('Tasks', 'Tasks', '/tasks'),
    page('Settings', 'Configuration', 'settings'),
    page('My Profile', 'Account', '/users/me'),
  ];
}
