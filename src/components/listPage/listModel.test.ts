import { clampPage, isDirty, matchesQuery, pageCount, pageSlice, rangeLabel } from './listModel'

describe('matchesQuery', () => {
  it.each([
    ['', ['Anything'], true],
    ['  prd ', ['Production', 'PRD'], true],
    ['web', ['api', null, undefined], false],
    ['API', ['my-api-server'], true],
  ] as const)('%j in %j → %s', (query, fields, expected) => {
    expect(matchesQuery(query, ...fields)).toBe(expected)
  })
})

describe('paging', () => {
  it.each([
    [0, 30, 1],
    [30, 30, 1],
    [31, 30, 2],
  ])('%s items / %s per page → %s pages', (total, size, expected) => {
    expect(pageCount(total, size)).toBe(expected)
  })

  it('clamps out-of-range pages', () => {
    expect(clampPage(5, 31, 30)).toBe(2)
    expect(clampPage(0, 31, 30)).toBe(1)
  })

  it('slices the requested page and falls back to the last page', () => {
    const items = Array.from({ length: 7 }, (_, index) => index)

    expect(pageSlice(items, 2, 3)).toEqual([3, 4, 5])
    expect(pageSlice(items, 9, 3)).toEqual([6])
  })

  it.each([
    [1, 30, 0, '0 items'],
    [1, 30, 45, '1–30 of 45'],
    [2, 30, 45, '31–45 of 45'],
  ])('page %s size %s total %s → %s', (page, size, total, expected) => {
    expect(rangeLabel(page, size, total)).toBe(expected)
  })
})

describe('isDirty', () => {
  it('compares loaded and current values', () => {
    expect(isDirty({ name: 'a', tags: ['x'] }, { name: 'a', tags: ['x'] })).toBe(false)
    expect(isDirty({ name: 'a' }, { name: 'b' })).toBe(true)
  })
})
