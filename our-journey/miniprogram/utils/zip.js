const { utf8Bytes } = require('./text')

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32Start() {
  return 0xffffffff
}

function crc32Update(crc, bytes) {
  let c = crc >>> 0
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  }
  return c >>> 0
}

function crc32End(crc) {
  return (crc ^ 0xffffffff) >>> 0
}

function crc32(bytes) {
  return crc32End(crc32Update(crc32Start(), bytes))
}

function dosFields(date) {
  const current = date || new Date()
  const time = ((current.getHours() & 0x1f) << 11)
    | ((current.getMinutes() & 0x3f) << 5)
    | (Math.floor(current.getSeconds() / 2) & 0x1f)
  const year = Math.max(current.getFullYear() - 1980, 0)
  const day = (year << 9) | (((current.getMonth() + 1) & 0xf) << 5) | (current.getDate() & 0x1f)
  return { time, day }
}

function pushU16(list, value) {
  list.push(value & 0xff, (value >>> 8) & 0xff)
}

function pushU32(list, value) {
  list.push(value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff)
}

function createZip(files, date) {
  const dos = dosFields(date)
  const locals = []
  const centrals = []
  let offset = 0

  ;(files || []).forEach((file) => {
    const nameBytes = utf8Bytes(String(file.name || '').replace(/\\/g, '/'))
    const data = file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data || [])
    const checksum = crc32(data)
    const local = []
    pushU32(local, 0x04034b50)
    pushU16(local, 20)
    pushU16(local, 0x0800)
    pushU16(local, 0)
    pushU16(local, dos.time)
    pushU16(local, dos.day)
    pushU32(local, checksum)
    pushU32(local, data.length)
    pushU32(local, data.length)
    pushU16(local, nameBytes.length)
    pushU16(local, 0)
    locals.push(new Uint8Array(local))
    locals.push(nameBytes)
    locals.push(data)

    const central = []
    pushU32(central, 0x02014b50)
    pushU16(central, 20)
    pushU16(central, 20)
    pushU16(central, 0x0800)
    pushU16(central, 0)
    pushU16(central, dos.time)
    pushU16(central, dos.day)
    pushU32(central, checksum)
    pushU32(central, data.length)
    pushU32(central, data.length)
    pushU16(central, nameBytes.length)
    pushU16(central, 0)
    pushU16(central, 0)
    pushU16(central, 0)
    pushU16(central, 0)
    pushU32(central, 0)
    pushU32(central, offset)
    centrals.push(new Uint8Array(central))
    centrals.push(nameBytes)
    offset += local.length + nameBytes.length + data.length
  })

  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0)
  const eocd = []
  pushU32(eocd, 0x06054b50)
  pushU16(eocd, 0)
  pushU16(eocd, 0)
  pushU16(eocd, (files || []).length)
  pushU16(eocd, (files || []).length)
  pushU32(eocd, centralSize)
  pushU32(eocd, offset)
  pushU16(eocd, 0)

  const parts = locals.concat(centrals, [new Uint8Array(eocd)])
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(total)
  let cursor = 0
  parts.forEach((part) => {
    out.set(part, cursor)
    cursor += part.length
  })
  return out
}

function localHeader(nameBytes, checksum, size, dos) {
  const local = []
  pushU32(local, 0x04034b50)
  pushU16(local, 20)
  pushU16(local, 0x0800)
  pushU16(local, 0)
  pushU16(local, dos.time)
  pushU16(local, dos.day)
  pushU32(local, checksum)
  pushU32(local, size)
  pushU32(local, size)
  pushU16(local, nameBytes.length)
  pushU16(local, 0)
  return new Uint8Array(local)
}

function centralHeader(nameBytes, checksum, size, offset, dos) {
  const central = []
  pushU32(central, 0x02014b50)
  pushU16(central, 20)
  pushU16(central, 20)
  pushU16(central, 0x0800)
  pushU16(central, 0)
  pushU16(central, dos.time)
  pushU16(central, dos.day)
  pushU32(central, checksum)
  pushU32(central, size)
  pushU32(central, size)
  pushU16(central, nameBytes.length)
  pushU16(central, 0)
  pushU16(central, 0)
  pushU16(central, 0)
  pushU16(central, 0)
  pushU32(central, 0)
  pushU32(central, offset)
  return new Uint8Array(central)
}

function endOfCentral(count, centralSize, offset) {
  const eocd = []
  pushU32(eocd, 0x06054b50)
  pushU16(eocd, 0)
  pushU16(eocd, 0)
  pushU16(eocd, count)
  pushU16(eocd, count)
  pushU32(eocd, centralSize)
  pushU32(eocd, offset)
  pushU16(eocd, 0)
  return new Uint8Array(eocd)
}

module.exports = {
  crc32,
  crc32Start,
  crc32Update,
  crc32End,
  dosFields,
  localHeader,
  centralHeader,
  endOfCentral,
  createZip,
}
