import { toNamePathStr } from 'antd/es/form/hooks/useForm'
import { describe, expect, it, vi } from 'vitest'
import { leanLibraries } from './leanLibraries'

type Hooks = {
  resolveId: (this: { resolve: (source: string, importer?: string) => Promise<{ id: string }> }, source: string, importer?: string) => Promise<{ id: string }> | string | null
  load: (id: string) => string | null
}

const plugin = leanLibraries() as unknown as Hooks
const ANTD = '/app/node_modules/.pnpm/antd@5.29.3/node_modules/antd/es'

function resolve(source: string, importer: string) {
  const context = { resolve: vi.fn(async (id: string) => ({ id })) }
  return plugin.resolveId.call(context, source, importer)
}

/** What the module we put in place of a library file exports. */
function run(code: string) {
  const exports: { default?: unknown; toNamePathStr?: (name: unknown) => string } = {}
  new Function('exports', code.replace('export default', 'exports.default =').replace('export const toNamePathStr', 'exports.toNamePathStr'))(exports)
  return exports
}

describe('leanLibraries', () => {
  it('gives antd inputs the one context they use, not the whole form library', async () => {
    expect(await resolve('rc-field-form', `${ANTD}/form/context.js`)).toEqual({ id: 'rc-field-form/es/FormContext' })
  })

  it.each([
    ['a form', 'rc-field-form', `${ANTD}/form/Form.js`],
    ['another import of the same file', 'rc-util/es/omit', `${ANTD}/form/context.js`],
    ["a form's own hook", '../hooks/useForm', `${ANTD}/form/FormItem/index.js`],
  ])('leaves %s alone', (_, source, importer) => {
    expect(resolve(source, importer)).toBeNull()
  })

  it.each([[undefined], ['color'], [['spec', 'color']], [['rules', 0, 'color']], [[]]])('gives a radio group the name antd gives it for %j', (name) => {
    const id = resolve('../form/hooks/useForm', `${ANTD}/radio/group.js`) as string

    expect(run(plugin.load(id)!).toNamePathStr!(name)).toBe(toNamePathStr(name as never))
  })

  it("uses the browser's own ResizeObserver", () => {
    class Native {}
    vi.stubGlobal('ResizeObserver', Native)

    const id = resolve('resize-observer-polyfill', '/app/node_modules/rc-resize-observer/es/utils/observerUtil.js') as string

    expect(run(plugin.load(id)!).default).toBe(Native)
    expect(plugin.load('/app/src/index.tsx')).toBeNull()

    vi.unstubAllGlobals()
  })
})
