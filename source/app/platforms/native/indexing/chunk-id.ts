/**
 * The phone's `book_chunks.id` (spec 020-5, data-model `book_chunks.id`: a deterministic hash of book, chunk index
 * and content). Desktop uses SHA-1 in Main; the WebView's `crypto.subtle` is async and absent on a non-secure origin
 * (Expo Go over the LAN), so the phone uses two seeded cyrb53 hashes (≈ 106 bits) — synchronous, same input → same id.
 * The id is a row key only: nothing compares it across hosts.
 */
function cyrb53(text: string, seed: number): string {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0')
}

export function chunkIdOf(bookId: string, chunkIndex: number, content: string): string {
  const input = `${bookId}\n${chunkIndex}\n${content}`
  return cyrb53(input, 0) + cyrb53(input, 0x9e3779b9)
}
