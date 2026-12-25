function charCount(value) {
  return Array.from(value || '').length
}

function stripNewlines(value) {
  return String(value || '').replace(/[\r\n]/g, '')
}

function trimEdges(value) {
  return String(value || '').replace(/^\s+|\s+$/g, '')
}

function utf8Bytes(value) {
  const text = String(value || '')
  const encoded = unescape(encodeURIComponent(text))
  const bytes = new Uint8Array(encoded.length)
  for (let i = 0; i < encoded.length; i += 1) {
    bytes[i] = encoded.charCodeAt(i)
  }
  return bytes
}

function extOf(path) {
  const match = String(path || '').toLowerCase().match(/\.([a-z0-9]+)(?:$|\?)/)
  if (!match) return '.jpg'
  if (match[1] === 'jpeg' || match[1] === 'jpg') return '.jpg'
  if (['png', 'gif', 'webp', 'heic', 'bmp'].indexOf(match[1]) >= 0) return '.' + match[1]
  return '.jpg'
}

function sanitizeFolder(name) {
  const cleaned = String(name || '')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\s+|\s+$/g, '')
    .slice(0, 40)
  return cleaned || '未命名'
}

function uniqueFolder(name, used) {
  const base = sanitizeFolder(name)
  if (!used[base]) {
    used[base] = 1
    return base
  }
  used[base] += 1
  return base + '-' + used[base]
}

function sequenceName(index, ext) {
  const number = String(index + 1)
  const padded = number.length < 2 ? '0' + number : number
  return padded + (ext || '.jpg')
}

module.exports = {
  charCount,
  stripNewlines,
  trimEdges,
  utf8Bytes,
  extOf,
  sanitizeFolder,
  uniqueFolder,
  sequenceName,
}
