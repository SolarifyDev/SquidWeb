import { describe, expect, it } from 'vitest'
import { dropZoneState, dropZoneText, knownTotal, packageSummary, pageOfSkip, skipOfPage, uploadButtonLabel } from './packagesModel'

describe('knownTotal', () => {
  it.each([
    [0, 30, 135, 135],
    [30, 30, 70, 70],
    [0, 30, null, 30],
    [0, 4, null, 4],
    [0, 0, 0, 0],
  ])('skip %s count %s total %s -> %s', (skip, count, total, expected) => {
    expect(knownTotal(skip, count, total)).toBe(expected)
  })
})

describe('page <-> skip', () => {
  it.each([
    [0, 1],
    [30, 2],
    [60, 3],
  ])('skip %s is page %s', (skip, page) => {
    expect(pageOfSkip(skip, 30)).toBe(page)
    expect(skipOfPage(page, 30)).toBe(skip)
  })

  it('pageZeroClampsToTheStart', () => {
    expect(skipOfPage(0, 30)).toBe(0)
  })
})

describe('packageSummary', () => {
  it.each([
    ['2.1.0', 3, 'Latest 2.1.0 · 3 versions'],
    ['1.0.0', 1, 'Latest 1.0.0 · 1 version'],
    [null, 2, '2 versions'],
    [undefined, 1, '1 version'],
  ])('highest %s count %s', (highestVersion, versionCount, expected) => {
    expect(packageSummary({ highestVersion, versionCount })).toBe(expected)
  })
})

describe('dropZoneState', () => {
  it.each([
    [false, false, false, 'idle'],
    [true, false, false, 'dragging'],
    [true, true, false, 'reading'],
    [false, true, false, 'reading'],
    [true, true, true, 'busy'],
    [false, false, true, 'busy'],
  ] as const)('dragging %s reading %s busy %s -> %s', (dragging, reading, busy, expected) => {
    expect(dropZoneState(dragging, reading, busy)).toBe(expected)
  })

  it.each(['idle', 'dragging', 'reading', 'busy'] as const)('%s has its own text', (state) => {
    expect(dropZoneText(state)).toBeTruthy()
  })
})

describe('uploadButtonLabel', () => {
  it.each([
    ['idle', 'Upload'],
    ['packing', 'Packing…'],
    ['uploading', 'Uploading…'],
  ] as const)('%s -> %s', (phase, expected) => {
    expect(uploadButtonLabel(phase)).toBe(expected)
  })
})
