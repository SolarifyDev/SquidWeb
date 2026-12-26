import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const read = (file: string) => readFileSync(resolve(__dirname, file), 'utf8')
const css = read('toolMark.css')
const toolMarkSource = read('ToolMark.tsx')

const hslToRgb = (h: number, s: number, l: number): [number, number, number] => {
  const k = (n: number) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))

  return [f(0), f(8), f(4)]
}
const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))

  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)

  return (hi + 0.05) / (lo + 0.05)
}
const blend = (fg: number[], bg: number[], alpha: number) => fg.map((v, i) => v * alpha + bg[i] * (1 - alpha))
const hex = (value: string) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16) / 255)

// What the mark can sit on: the page, a card, a menu, and a row that is hovered or chosen.
const LIGHT_SURFACES = ['#ffffff', '#f6f6f4', '#f1f1ee', '#e6f0fa']
const DARK_SURFACES = ['#141e29', '#1b2736', '#192533', '#334559']

const number = (pattern: RegExp) => {
  const match = css.match(pattern)

  if (!match) throw new Error(`not found in toolMark.css: ${pattern}`)

  return match.slice(1).map(Number)
}

describe('ToolMark contrast', () => {
  const hues = [...toolMarkSource.matchAll(/hue: (\d+)/g)].map((match) => Number(match[1]))
  const [tintAlpha] = number(/data-known='true'\] \{\s*background: hsl\(var\(--h\) 70% 50% \/ ([\d.]+)\)/)
  const [lightS, lightL] = number(/color: hsl\(var\(--h\) (\d+)% (\d+)%\);\s*\}\s*html/)
  const [darkS, darkL] = number(/html\[data-theme='dark'\][^{]*\{\s*color: hsl\(var\(--h\) (\d+)% (\d+)%\)/)

  it('knowsEveryHueOfTheKnownTools', () => {
    expect(hues.length).toBeGreaterThanOrEqual(5)
  })

  it.each(hues)('keepsTheLettersAtWcagAAInTheLightTheme_hue%i', (hue) => {
    for (const surface of LIGHT_SURFACES) {
      const tile = blend(hslToRgb(hue, 0.7, 0.5), hex(surface), tintAlpha)

      expect(ratio(hslToRgb(hue, lightS / 100, lightL / 100), tile)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it.each(hues)('keepsTheLettersAtWcagAAInTheDarkTheme_hue%i', (hue) => {
    for (const surface of DARK_SURFACES) {
      const tile = blend(hslToRgb(hue, 0.7, 0.5), hex(surface), tintAlpha)

      expect(ratio(hslToRgb(hue, darkS / 100, darkL / 100), tile)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('usesTheThemesOwnTextColourOnTheNeutralMark', () => {
    expect(css).toMatch(/\.sq-tool-mark \{\s*background: var\(--sq-bg-subtle\);\s*color: var\(--sq-text-primary\);/)
    expect(ratio(hex('#18181b'), hex('#f1f1ee'))).toBeGreaterThanOrEqual(4.5)
    expect(ratio(hex('#edf2f7'), hex('#192533'))).toBeGreaterThanOrEqual(4.5)
  })
})
