import { describe, expect, it } from 'vitest'
import { displayTitle } from './conversationTitle'

describe('displayTitle', () => {
  it.each([
    ['[Context: Project "Web Shop"] Deploy it', 'Deploy it'],
    ['[Context: Project "Web Shop", Tasks]   List tasks', 'List tasks'],
    ['[Context: Environments] what is here', 'what is here'],
    ['Plain title', 'Plain title'],
    ['Mentions [Context: x] later', 'Mentions [Context: x] later'],
  ])('%s -> %s', (title, shown) => {
    expect(displayTitle(title)).toBe(shown)
  })

  it('showsTheOriginalWhenNothingIsLeft', () => {
    expect(displayTitle('[Context: Project "Web Shop"]')).toBe('[Context: Project "Web Shop"]')
    expect(displayTitle('[Context: Project "Web Shop"]   ')).toBe('[Context: Project "Web Shop"]')
  })

  it('showsTheOriginalWhenTheServerCutTheTitleInsideTheContext', () => {
    expect(displayTitle('[Context: Project "Web Sho')).toBe('[Context: Project "Web Sho')
  })

  it('isEmptyForNoTitle', () => {
    expect(displayTitle(null)).toBe('')
    expect(displayTitle(undefined)).toBe('')
    expect(displayTitle('  ')).toBe('')
  })
})
