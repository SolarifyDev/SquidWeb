import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Guards the dark theme two ways: every colour a page uses must have a dark counterpart, and the shared text colours must stay
// readable on every dark surface.

const SRC = resolve(__dirname, '..')
const css = readFileSync(resolve(__dirname, 'dark-theme.css'), 'utf8')
const tailwindConfig = readFileSync(resolve(SRC, '../tailwind.config.mjs'), 'utf8')

const NAMED_FAMILY = /(?:text|bg|border(?:-[trblxy])?|ring|divide|fill|stroke|placeholder|from|via|to)-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(\d{2,3})\b/g
const FIXED_HEX = /(?<![\w/-])((?:[a-z-]+:|!)*(?:text|bg|border|ring|fill|stroke|divide)-\[#[0-9a-fA-F]{3,8}\](?:\/(?:\d+|\[[\d.]+\]))?)/g

// Solid status dots and check marks: the same colour reads well on both themes.
const SAME_IN_BOTH_THEMES = new Set(['bg-[#00874d]'])

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((item) => {
    const path = join(directory, item.name)
    if (item.isDirectory()) return sourceFiles(path)
    return /\.tsx?$/.test(item.name) && !/\.test\.tsx?$/.test(item.name) ? [path] : []
  })
}

const sources = sourceFiles(SRC).map((path) => ({ path: path.slice(SRC.length + 1), text: readFileSync(path, 'utf8') }))

function usages(pattern: RegExp, keyOf: (match: RegExpMatchArray) => string): Map<string, string> {
  return new Map(sources.flatMap(({ path, text }) => Array.from(text.matchAll(pattern), (match): [string, string] => [keyOf(match), path])))
}

function cssName(className: string): string {
  return className.replace(/([[\]#/:.!()%,])/g, '\\$1')
}

function channels(name: string): number[] {
  const match = css.match(new RegExp(`${name}: (\\d+) (\\d+) (\\d+);`)) ?? []
  return match.slice(1).map(Number)
}

function hexToken(name: string): number[] {
  const hex = css.match(new RegExp(`${name}: #([0-9a-f]{6});`))?.[1] ?? ''
  return [0, 2, 4].map((start) => parseInt(hex.slice(start, start + 2), 16))
}

function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((value) => value / 255).map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: number[], b: number[]): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

describe('dark theme coverage', () => {
  it('re-points every named colour step the pages use', () => {
    const missing = Array.from(usages(NAMED_FAMILY, ([, family, step]) => `${family}-${step}`)).filter(([step]) => !css.includes(`--c-${step}:`) || !tailwindConfig.includes(`'${step.split('-')[0]}'`))

    expect(missing, 'Add the colour family to THEMED_FAMILIES in tailwind.config.mjs and its ramp to dark-theme.css').toEqual([])
  })

  it('has a dark rule for every one-off [#hex] colour', () => {
    const missing = Array.from(usages(FIXED_HEX, ([, className]) => className)).filter(([className]) => !SAME_IN_BOTH_THEMES.has(className) && !css.includes(`.${cssName(className)}`))

    expect(missing, 'Prefer a --sq-* token such as text-[var(--sq-text-secondary)]; otherwise add the class to dark-theme.css').toEqual([])
  })
})

describe('dark theme contrast', () => {
  const surfaces = ['--sq-bg-canvas', '--sq-bg-surface', '--sq-bg-subtle', '--sq-bg-elevated']

  it.each(['--sq-text-primary', '--sq-text-secondary', '--sq-text-tertiary', '--sq-text-quaternary', '--sq-accent-text', '--sq-success', '--sq-warning', '--sq-danger'])('%s is readable on every surface', (token) => {
    surfaces.forEach((surface) => expect(contrast(hexToken(token), hexToken(surface)), `${token} on ${surface}`).toBeGreaterThanOrEqual(4.5))
  })

  it.each(['slate', 'blue', 'emerald', 'amber', 'orange', 'rose', 'purple'])('%s text steps are readable on their own tint and on cards', (family) => {
    const backgrounds = [channels(`--c-${family}-50`), hexToken('--sq-bg-surface'), hexToken('--sq-bg-elevated')]

    ;[600, 700, 800, 900].forEach((step) => backgrounds.forEach((background) => expect(contrast(channels(`--c-${family}-${step}`), background), `${family}-${step}`).toBeGreaterThanOrEqual(4.5)))
  })

  it.each(['--sq-primary', '--sq-primary-hover', '--sq-btn-blue', '--sq-btn-blue-hover', '--sq-btn-red', '--sq-btn-red-hover'])('white text is readable on %s', (token) => {
    expect(contrast([255, 255, 255], hexToken(token))).toBeGreaterThanOrEqual(4.5)
  })
})
