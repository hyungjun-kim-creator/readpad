import { test, expect } from 'vitest'
import { decodeFile, encodeFile, savedInfo } from '../../src/main/file-codec.js'

const u8 = (s) => Buffer.from(s, 'utf8')
const bom = Buffer.from([0xEF, 0xBB, 0xBF])
const roundTrip = (b) => { const { text, info } = decodeFile(b); return encodeFile(text, info).equals(b) }

test('UTF-8 LF', () => {
  const { text, info } = decodeFile(u8('# 제목\n본문\n'))
  expect(text).toBe('# 제목\n본문\n')
  expect(info).toEqual({ encoding: 'utf8', bom: false, eol: '\n', mixedEol: false })
  expect(roundTrip(u8('# 제목\n본문\n'))).toBe(true)
})
test('BOM + CRLF 보존', () => {
  const b = Buffer.concat([bom, u8('a\r\nb\r\n')])
  const { text, info } = decodeFile(b)
  expect(text).toBe('a\nb\n')
  expect(info).toEqual({ encoding: 'utf8', bom: true, eol: '\r\n', mixedEol: false })
  expect(roundTrip(b)).toBe(true)
})
test('EUC-KR은 읽고 UTF-8로 저장', () => {
  const { text, info } = decodeFile(Buffer.from([0xC7, 0xD1, 0xB1, 0xDB]))   // '한글'
  expect(text).toBe('한글'); expect(info.encoding).toBe('euc-kr')
  expect(encodeFile(text, info).equals(u8('한글'))).toBe(true)
})
test('UTF-16 LE/BE (BOM 있음)', () => {
  expect(decodeFile(Buffer.from([0xFF, 0xFE, 0x41, 0x00, 0x0A, 0x00]))).toMatchObject({ text: 'A\n', info: { encoding: 'utf-16le' } })
  expect(decodeFile(Buffer.from([0xFE, 0xFF, 0x00, 0x41]))).toMatchObject({ text: 'A', info: { encoding: 'utf-16be' } })
})
test('섞인 줄바꿈은 많은 쪽으로, 동률이면 CRLF', () => {
  const a = decodeFile(u8('a\r\nb\r\nc\nd'))
  expect(a.info).toMatchObject({ eol: '\r\n', mixedEol: true }); expect(a.text).toBe('a\nb\nc\nd')
  expect(encodeFile(a.text, a.info).toString()).toBe('a\r\nb\r\nc\r\nd')
  expect(decodeFile(u8('a\nb\nc\r\nd')).info).toMatchObject({ eol: '\n', mixedEol: true })
  expect(decodeFile(u8('a\r\nb\n')).info.eol).toBe('\r\n')
})
test('줄바꿈이 없으면 CRLF를 기본으로', () => {
  expect(decodeFile(u8('abc')).info).toMatchObject({ eol: '\r\n', mixedEol: false }); expect(roundTrip(u8('abc'))).toBe(true)
})
test('빈 파일', () => {            // Review Focus 4
  const { text, info } = decodeFile(Buffer.alloc(0))
  expect(text).toBe(''); expect(info).toEqual({ encoding: 'utf8', bom: false, eol: '\r\n', mixedEol: false })
  expect(encodeFile('', info).length).toBe(0)
})
test('savedInfo', () => {
  expect(savedInfo({ encoding: 'euc-kr', bom: false, eol: '\n', mixedEol: true })).toEqual({ encoding: 'utf8', bom: false, eol: '\n', mixedEol: false })
  expect(savedInfo({ encoding: 'utf8', bom: true, eol: '\r\n', mixedEol: false }).bom).toBe(true)
})
test('혼자 있는 \\r도 줄바꿈이며 섞임으로 표시', () => {
  const a = decodeFile(u8('a\rb'))
  expect(a.text).toBe('a\nb'); expect(a.info).toMatchObject({ eol: '\r\n', mixedEol: true })
  const b = decodeFile(u8('a\r\nb\rc'))
  expect(b.text).toBe('a\nb\nc'); expect(b.info).toMatchObject({ eol: '\r\n', mixedEol: true })
})
test('BOM 두 개는 바이트가 보존됨', () => {
  const b = Buffer.concat([bom, bom, u8('a\n')])
  expect(decodeFile(b).text).toBe('\uFEFFa\n')
  expect(roundTrip(b)).toBe(true)
})
test('EUC-KR, UTF-16에도 읽지 못한 글자가 있으면 lossy 표시', () => {
  const latin1 = decodeFile(Buffer.from([0x63, 0x61, 0x66, 0xE9, 0x20, 0x61]))   // 'café a' in Latin-1
  expect(latin1.text).toBe('caf\uFFFD a'); expect(latin1.info).toMatchObject({ encoding: 'euc-kr', lossy: true })
  expect(decodeFile(Buffer.from([0xFF, 0xFE, 0x41, 0x00, 0x00, 0xD8])).info).toMatchObject({ encoding: 'utf-16le', lossy: true })
  expect(decodeFile(Buffer.from([0xFE, 0xFF, 0x00, 0x41, 0x00])).info).toMatchObject({ encoding: 'utf-16be', lossy: true })
  for (const b of [[0xC7, 0xD1, 0xB1, 0xDB], [0xFF, 0xFE, 0x41, 0x00], [0xFE, 0xFF, 0x00, 0x41]]) {
    expect('lossy' in decodeFile(Buffer.from(b)).info).toBe(false)
  }
})
test('BOM UTF-8에 잘못된 바이트가 있으면 lossy 표시', () => {
  const { text, info } = decodeFile(Buffer.concat([bom, Buffer.from([0x61, 0xFF])]))
  expect(text).toBe('a\uFFFD'); expect(info).toMatchObject({ encoding: 'utf8', bom: true, lossy: true })
  expect('lossy' in savedInfo(info)).toBe(false)
  expect('lossy' in decodeFile(Buffer.concat([bom, u8('a\uFFFD')])).info).toBe(false)
})
