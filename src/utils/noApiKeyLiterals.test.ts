import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// Built from pieces so this file does not match itself.
const RAW_KEY_PATTERN = new RegExp(['API', '-', '[A-Z0-9]{26,}'].join(''))
const SOURCE_ROOT = join(__dirname, '..')
const SOURCE_FILE = /\.(ts|tsx|js|jsx|json)$/

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return SOURCE_FILE.test(name) ? [path] : []
  })
}

describe('source files', () => {
  it('hold no literal shaped like a raw API key, which push protection rejects', () => {
    const offenders = sourceFiles(SOURCE_ROOT).filter((path) => RAW_KEY_PATTERN.test(readFileSync(path, 'utf8'))).map((path) => relative(SOURCE_ROOT, path))

    expect(offenders).toEqual([])
  })
})
