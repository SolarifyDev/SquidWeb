/** An in-memory `Storage` for tests: the test environment has none of its own. */
export function createMemoryStorage(): Storage {
  const store = new Map<string, string>()

  return {
    get length() { return store.size },
    clear() { store.clear() },
    getItem(key: string) { return store.has(key) ? store.get(key)! : null },
    key(index: number) { return [...store.keys()][index] ?? null },
    removeItem(key: string) { store.delete(key) },
    setItem(key: string, value: string) { store.set(key, String(value)) },
  }
}

/** Puts a fresh memory storage in `window.localStorage`; call the result to put back what was there. */
export function installMemoryStorage(): () => void {
  const original = Object.getOwnPropertyDescriptor(window, 'localStorage')

  Object.defineProperty(window, 'localStorage', { value: createMemoryStorage(), configurable: true, writable: true })

  return () => {
    if (original) Object.defineProperty(window, 'localStorage', original)
    else delete (window as { localStorage?: Storage }).localStorage
  }
}
