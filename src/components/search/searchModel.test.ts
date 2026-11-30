import { fuzzyMatch, highlightSegments, pageEntries, rankEntries, type SearchEntry } from './searchModel';

const entry = (title: string, kind: SearchEntry['kind'] = 'project'): SearchEntry => ({ key: `${kind}:${title}`, kind, title, subtitle: '', path: `/${title}` });

describe('fuzzyMatch', () => {
  it.each([
    ['test', 'Test Permission', 100, [[0, 4]]],
    ['test', 'Yamimeal test push', 80, [[9, 13]]],
    ['test', 'OmeAccountTest', 80, [[10, 14]]],
    ['test', 'SjFoodTestx', 80, [[6, 10]]],
    ['crsm', 'Create Script Module', null, [[0, 2], [7, 8], [14, 15]]],
  ] as const)('%s in %s', (query, text, minimumScore, ranges) => {
    const match = fuzzyMatch(query, text);

    expect(match?.ranges.map((range) => [range.start, range.end])).toEqual(ranges);
    if (minimumScore != null) expect(match!.score).toBeGreaterThan(minimumScore - 3);
  });

  it.each([
    ['xyz', 'Checkout Service'],
    ['check out', 'Checkout Service'],
  ])('%s does not match %s', (query, text) => {
    expect(fuzzyMatch(query, text)).toBeNull();
  });
});

describe('rankEntries', () => {
  it('puts prefix matches before word and loose matches', () => {
    const ranked = rankEntries([entry('Fatest'), entry('Test API'), entry('My test'), entry('t-e-s-t')], 'test');

    expect(ranked.map((item) => item.title)).toEqual(['Test API', 'My test', 'Fatest', 't-e-s-t']);
  });

  it('prefers a project over a policy on an equal match and honours the limit', () => {
    const ranked = rankEntries([entry('Default', 'policy'), entry('Default', 'project'), entry('Other')], 'default', 1);

    expect(ranked.map((item) => item.kind)).toEqual(['project']);
  });
});

describe('highlightSegments', () => {
  it('splits the text around the matched ranges', () => {
    expect(highlightSegments('Create Script', [{ start: 0, end: 2 }, { start: 7, end: 8 }])).toEqual([
      { text: 'Cr', match: true },
      { text: 'eate ', match: false },
      { text: 'S', match: true },
      { text: 'cript', match: false },
    ]);
  });
});

describe('pageEntries', () => {
  it('builds space-relative paths and leaves global ones alone', () => {
    const pages = pageEntries('Spaces-1');

    expect(pages.find((page) => page.title === 'Environments')?.path).toBe('/Spaces-1/environments');
    expect(pages.find((page) => page.title === 'Tasks')?.path).toBe('/tasks');
  });
});
