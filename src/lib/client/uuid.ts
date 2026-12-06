// A random v4 id for the client. Browsers only expose crypto.randomUUID in a secure context (https
// or localhost); a self-hosted server opened over plain http on a LAN address has none, and every
// save failed before it left the page (#29). crypto.getRandomValues works everywhere.
export function uuid(): string {
  const c = globalThis.crypto
  if (typeof c?.randomUUID === 'function') {
    try {
      return c.randomUUID()
    } catch {
      // some WebViews define it but throw outside a secure context
    }
  }
  const b = c.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40 // version 4
  b[8] = (b[8] & 0x3f) | 0x80 // variant 10
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
