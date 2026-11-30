const KEY_PREFIX = 'API-'
const KEY_BODY_LENGTH = 32

/**
 * A value shaped like a raw API key, for tests. It is built at runtime so no source file holds a literal that secret
 * scanners (GitHub push protection) take for a real key.
 */
export function sampleApiKey(seed = 'H0G4'): string {
  return `${KEY_PREFIX}${seed}${'X'.repeat(KEY_BODY_LENGTH - seed.length)}`
}
