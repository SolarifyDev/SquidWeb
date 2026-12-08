import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { sha256Hex } from './packageUploadModel'
import { Sha256 } from './sha256'

const text = (value: string) => new TextEncoder().encode(value)

describe('the incremental SHA-256', () => {
  it.each([
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq', '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'],
    ['a'.repeat(1_000_000), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0'],
  ])('matches the standard vector for %#', (input, digest) => {
    expect(new Sha256().update(text(input)).hex()).toBe(digest)
  })

  it('gives Web Crypto\'s digest for every length around the block edges, however the bytes are split', async () => {
    for (let length = 0; length <= 200; length++) {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 31 + length) & 0xff)
      const expected = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('')
      const hash = new Sha256()

      for (let offset = 0; offset < length; offset += 1 + (offset % 7)) hash.update(bytes.subarray(offset, Math.min(length, offset + 1 + (offset % 7))))

      expect(hash.hex()).toBe(expected)
    }
  })
})

describe('hashing a file', () => {
  // A large file as the page sees it: reading it whole throws; each chunk is read on its own.
  function largeFile(size: number) {
    const reads: number[] = []
    const file = {
      size,
      arrayBuffer: () => { throw new Error('the whole file was read into memory') },
      slice: (start: number, end: number) => {
        reads.push(end - start)
        return new Blob([new Uint8Array(end - start)])
      },
    } as unknown as Blob

    return { file, reads }
  }

  it('reads a large file a chunk at a time, never whole, and reports its progress', async () => {
    const size = 10 * 1024 * 1024 + 123
    const chunk = 1024 * 1024
    const { file, reads } = largeFile(size)
    const progress: number[] = []

    const digest = await sha256Hex(file, (fraction) => progress.push(fraction), chunk)

    expect(digest).toBe(createHash('sha256').update(Buffer.alloc(size)).digest('hex'))
    expect(Math.max(...reads)).toBeLessThanOrEqual(chunk)
    expect(reads.reduce((sum, n) => sum + n, 0)).toBe(size)
    expect(progress.at(-1)).toBe(1)
  })

  it('hashes an empty file without reading it', async () => {
    const { file, reads } = largeFile(0)

    expect(await sha256Hex(file)).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(reads).toEqual([])
  })
})
