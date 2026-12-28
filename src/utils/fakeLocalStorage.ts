import { vi } from 'vitest'

/** Test helper: gives the auth helpers a working localStorage, which the test environment may not have. Undo it with `vi.unstubAllGlobals()`. */
export function fakeLocalStorage() {
  const store = new Map<string, string>()

  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value), removeItem: (key: string) => void store.delete(key) })
  Object.defineProperty(window, 'localStorage', { value: globalThis.localStorage, configurable: true })
}
