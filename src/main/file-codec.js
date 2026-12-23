const BOMS = [
  ['utf8', [0xEF, 0xBB, 0xBF]],
  ['utf-16le', [0xFF, 0xFE]],
  ['utf-16be', [0xFE, 0xFF]],
]

// ignoreBOM: the BOM is already cut off, so a second U+FEFF is content and must survive
const decode = (encoding, bytes, fatal = false) => new TextDecoder(encoding, { fatal, ignoreBOM: true }).decode(bytes)

// lossy: some bytes mean nothing in this encoding and were read as U+FFFD, so a save loses them
function decodeOther(encoding, bom, bytes) {
  const raw = decode(encoding, bytes)
  return { encoding, bom, raw, lossy: raw.includes('\uFFFD') }
}

function detect(bytes) {
  for (const [encoding, mark] of BOMS) {
    if (mark.every((b, i) => bytes[i] === b)) {
      const body = bytes.subarray(mark.length)
      if (encoding === 'utf8') {
        try {
          return { encoding, bom: true, raw: decode(encoding, body, true) }
        } catch {
          return { encoding, bom: true, raw: decode(encoding, body), lossy: true }
        }
      }
      return decodeOther(encoding, true, body)
    }
  }
  try {
    return { encoding: 'utf8', bom: false, raw: decode('utf-8', bytes, true) }
  } catch {
    return decodeOther('euc-kr', false, bytes)
  }
}

export function decodeFile(bytes) {
  const { encoding, bom, raw, lossy } = detect(bytes)
  const crlf = raw.match(/\r\n/g)?.length ?? 0
  const lf = (raw.match(/\n/g)?.length ?? 0) - crlf
  // a lone \r cannot be restored on save, so it counts as mixed and the app asks first
  const mixedEol = (crlf > 0 && lf > 0) || /\r(?!\n)/.test(raw)
  return {
    text: raw.replace(/\r\n?/g, '\n'),
    info: { encoding, bom, eol: lf > crlf ? '\n' : '\r\n', mixedEol, ...(lossy && { lossy }) },
  }
}

export function savedInfo(info) {
  return { encoding: 'utf8', bom: info.encoding === 'utf8' && info.bom, eol: info.eol, mixedEol: false }
}

export function encodeFile(text, info) {
  const { bom, eol } = savedInfo(info)
  return Buffer.from((bom ? '\uFEFF' : '') + text.replaceAll('\n', eol), 'utf8')
}
