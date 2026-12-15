import { describe, expect, it } from 'vitest'
import { toolLabel } from './thread'

describe('toolLabel', () => {
  it.each([
    ['squid_list_environments', 'List environments'],
    ['get_project', 'Get project'],
    ['squid_', 'Tool'],
    ['', 'Tool'],
  ])('labels %s', (name, label) => {
    expect(toolLabel(name)).toBe(label)
  })
})
