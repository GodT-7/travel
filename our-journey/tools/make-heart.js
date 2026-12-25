const fs = require('fs')
const path = require('path')
const zlib = require('zlib')

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const body = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(zlib.crc32(body) >>> 0, 0)
  return Buffer.concat([length, body, crc])
}

function heartPng(size) {
  const alpha = []
  for (let y = 0; y < size; y += 1) alpha.push(new Array(size).fill(false))
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const nx = (x / (size - 1)) * 2.6 - 1.3
      const ny = 1.2 - (y / (size - 1)) * 2.5
      const a = nx * nx + ny * ny - 1
      const v = a * a * a - nx * nx * ny * ny * ny
      if (v > 0) continue
      const step = 2.6 / (size - 1) * 1.6
      const probes = [[step, 0], [-step, 0], [0, step], [0, -step]]
      const edge = probes.some(([dx, dy]) => {
        const ax = nx + dx
        const ay = ny + dy
        const aa = ax * ax + ay * ay - 1
        return aa * aa * aa - ax * ax * ay * ay * ay > 0
      })
      if (edge) alpha[y][x] = true
    }
  }
  const thick = alpha.map((row) => row.slice())
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!alpha[y][x]) continue
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const yy = y + dy
          const xx = x + dx
          if (yy >= 0 && xx >= 0 && yy < size && xx < size) thick[yy][xx] = true
        }
      }
    }
  }
  const raw = Buffer.alloc((size * 4 + 1) * size)
  let offset = 0
  let count = 0
  for (let y = 0; y < size; y += 1) {
    raw[offset] = 0
    offset += 1
    for (let x = 0; x < size; x += 1) {
      if (thick[y][x]) {
        raw[offset] = 242
        raw[offset + 1] = 122
        raw[offset + 2] = 160
        raw[offset + 3] = 255
        count += 1
      }
      offset += 4
    }
  }
  if (count < 400) throw new Error('heart outline too thin: ' + count)
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const target = path.join(__dirname, '..', 'miniprogram', 'assets', 'heart.png')
fs.writeFileSync(target, heartPng(160))
console.log('wrote ' + target)
