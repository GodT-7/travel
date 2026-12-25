const { formatRange, formatMeta, formatUploaded, uploadStamp } = require('../miniprogram/utils/date')
const { validateTrip, validateCaption } = require('../miniprogram/utils/validate')
const { touchTrip, assignPhotoCover, assignUploadCover, stillFile } = require('../miniprogram/utils/cover')
const { groupTrips, sectionTrips } = require('../miniprogram/utils/catalog')
const { pickNear, windowLimit, loadEnd } = require('../miniprogram/utils/window')
const { buildTripText } = require('../miniprogram/utils/trip-text')
const { createZip, crc32 } = require('../miniprogram/utils/zip')
const { utf8Bytes, uniqueFolder } = require('../miniprogram/utils/text')
const { isAdmin, isSuper, roleFor } = require('../miniprogram/utils/perm')
const { sniffImage } = require('../miniprogram/utils/media')

let passed = 0
let failed = 0

function assert(condition, message) {
  if (!condition) {
    failed += 1
    console.error('FAIL ' + message)
    return
  }
  passed += 1
}

function equal(actual, expected, message) {
  assert(actual === expected, (message || '') + ' expected ' + expected + ' got ' + actual)
}

equal(formatRange('2026-01-12', '2026-01-12'), '2026.01.12', 'same day')
equal(formatRange('2026-01-12', '2026-01-15'), '2026.01.12 – 01.15', 'same year')
equal(formatRange('2025-12-30', '2026-01-02'), '2025.12.30 – 2026.01.02', 'cross year')
equal(formatMeta({ startDate: '2026-01-12', endDate: '2026-01-15', location: '' }), '2026.01.12 – 01.15', 'no location')
equal(
  formatMeta({ startDate: '2026-01-12', endDate: '2026-01-15', location: '京都' }),
  '2026.01.12 – 01.15 · 京都',
  'with location'
)
equal(formatUploaded(0), '', 'missing upload time')
equal(formatUploaded(new Date(2026, 10, 2, 10, 35, 8).getTime()), '2026.11.02 10:35:08', 'upload time')
equal(uploadStamp({ kind: 'image', createdAt: new Date(2026, 10, 2, 10, 35, 8).getTime() }), '2026.11.02 10:35:08', 'older photo uses created time')
equal(uploadStamp({ kind: 'image', uploadedAt: new Date(2026, 10, 25, 17, 24, 1).getTime(), createdAt: 1 }), '2026.11.25 17:24:01', 'upload time wins')
equal(uploadStamp({ kind: 'video', createdAt: Date.now() }), '', 'video has no stamp')

const emptyTitle = validateTrip({ title: '  \n ', startDate: '2026-01-12', endDate: '2026-01-12' })
assert(!emptyTitle.ok && emptyTitle.errors[0] === '请填写标题', 'blank title')
const badDate = validateTrip({ title: '京都', startDate: '2026-01-15', endDate: '2026-01-12' })
assert(!badDate.ok && badDate.errors.indexOf('结束日期不能早于开始日期') >= 0, 'date order')
const longPlace = validateTrip({
  title: '京都',
  startDate: '2026-01-12',
  endDate: '2026-01-12',
  location: '城'.repeat(41),
})
assert(!longPlace.ok, 'location length')
const okTrip = validateTrip({
  title: '京都\n初雪',
  startDate: '2026-01-12',
  endDate: '2026-01-15',
  location: ' 京都 ',
  story: ' 下雪了 ',
})
assert(okTrip.ok, 'valid trip')
equal(okTrip.value.title, '京都初雪', 'newline stripped')
equal(okTrip.value.location, '京都', 'location trimmed')
assert(!validateCaption('字'.repeat(201)).ok, 'caption length')
assert(validateCaption('   ').ok && validateCaption('   ').value === '', 'empty caption')

const photos = [
  { _id: 'a', fileId: 'fa', sort: 2, createdAt: 2 },
  { _id: 'b', fileId: 'fb', sort: 1, createdAt: 1 },
  { _id: 'c', fileId: 'fc', sort: 3, createdAt: 3 },
]
let trip = touchTrip({
  coverMode: 'auto',
  coverFileId: '',
  coverPhotoId: '',
  listCoverFileId: '',
}, photos, 1)
equal(trip.listCoverFileId, 'fb', 'auto cover is earliest photo')
equal(trip.photoCount, 3, 'photo count')

trip = assignPhotoCover(trip, photos[2])
trip = touchTrip(trip, photos.filter((item) => item._id !== 'c'), 2)
equal(trip.listCoverFileId, 'fb', 'deleted cover falls back to first remaining')
equal(trip.coverPhotoId, 'b', 'fallback photo id')

trip = assignPhotoCover(trip, photos[0])
trip = touchTrip(trip, [photos[0]], 3)
equal(trip.listCoverFileId, 'fa', 'other photo deleted keeps chosen cover')

trip = assignUploadCover(trip, 'cover-file')
trip = touchTrip(trip, [], 4)
equal(trip.coverMode, 'upload', 'upload cover mode')
equal(trip.listCoverFileId, 'cover-file', 'upload cover remains without photos')
equal(trip.photoCount, 0, 'count after empty')

const groups = groupTrips([
  { title: '旧', startDate: '2025-04-02', createdAt: 1 },
  { title: '新', startDate: '2026-01-12', createdAt: 2 },
  { title: '同年更早', startDate: '2026-01-01', createdAt: 3 },
  { title: '同一天更晚创建', startDate: '2026-01-12', createdAt: 4 },
])
equal(groups[0].year, '2026', 'newer year first')
equal(groups[1].year, '2025', 'older year second')
equal(groups[0].trips.map((item) => item.title).join(','), '同一天更晚创建,新,同年更早', 'inside year by start date')

const sections = sectionTrips([
  { title: '黄', startDate: '2026-06-01', category: 'solo', createdAt: 1 },
  { title: '红', startDate: '2024-01-01', category: 'together', createdAt: 2 },
  { title: '朋友行', startDate: '2023-02-01', category: 'c1', categoryName: '和朋友', categoryColor: '#3d6a56', createdAt: 3 },
], [
  { id: 'c1', name: '和朋友', color: '#3d6a56', sort: 2 },
])
equal(sections.map((item) => item.name).join(','), '唐鸿坤和黄静的旅程,唐鸿坤的旅程,和朋友', 'category order')
equal(sections[0].groups[0].trips[0].title, '红', 'red section first')
equal(sections[2].name, '和朋友', 'custom category name')

const near = pickNear([
  { id: 'a', top: -900, bottom: -800 },
  { id: 'b', top: 10, bottom: 200 },
  { id: 'c', top: 400, bottom: 700 },
  { id: 'd', top: 2000, bottom: 2200 },
], 700, 2)
equal(near.join(','), 'c,b', 'keep covers near the screen')
equal(windowLimit('full'), 4, 'full layout window')
equal(windowLimit('quad'), 16, 'quad layout window')
const ahead = loadEnd(10, 4, 'quad', 80)
equal(ahead.seen, 10, 'quad remembers how far')
equal(ahead.end, 26, 'quad keeps 16 more below')
const stayed = loadEnd(6, 26, 'quad', 80)
equal(stayed.seen, 26, 'earlier photos stay')
equal(stayed.end, 26, 'do not drop photos already passed')
const fullEnd = loadEnd(8, 3, 'full', 40)
equal(fullEnd.end, 8, 'full does not prefetch 16')

const text = buildTripText({
  title: '京都初雪',
  startDate: '2026-01-12',
  endDate: '2026-01-15',
  location: '',
  story: '',
}, [
  { exportName: '01.jpg', caption: '' },
  { exportName: '02.jpg', caption: '台阶很多' },
])
assert(text.indexOf('地点：') < 0, 'omit empty location')
assert(text.indexOf('想说的话') < 0, 'omit empty story')
assert(text.indexOf('1. 01.jpg') >= 0, 'photo line')
assert(text.indexOf('简介：台阶很多') >= 0, 'caption line')
assert(text.indexOf('01.jpg') < text.indexOf('简介'), 'no caption for first photo')

const used = {}
equal(uniqueFolder('京都/初雪', used), '京都 初雪', 'sanitize folder')
equal(uniqueFolder('京都/初雪', used), '京都 初雪-2', 'duplicate folder')

const sample = utf8Bytes('123456789')
equal(crc32(sample).toString(16), 'cbf43926', 'crc32 vector')

const zip = createZip([
  { name: '京都初雪/旅程.txt', data: utf8Bytes('标题：京都初雪') },
  { name: '京都初雪/01.jpg', data: Uint8Array.from([1, 2, 3, 4]) },
], new Date('2026-01-12T00:00:00'))

function readU16(buf, offset) {
  return buf[offset] | (buf[offset + 1] << 8)
}
function readU32(buf, offset) {
  return (buf[offset] | (buf[offset + 1] << 8) | (buf[offset + 2] << 16) | (buf[offset + 3] << 24)) >>> 0
}
function walk(buf) {
  const files = []
  let offset = 0
  while (offset + 30 <= buf.length) {
    if (readU32(buf, offset) !== 0x04034b50) break
    const method = readU16(buf, offset + 8)
    const size = readU32(buf, offset + 18)
    const nameLen = readU16(buf, offset + 26)
    const extraLen = readU16(buf, offset + 28)
    const nameStart = offset + 30
    const name = buf.slice(nameStart, nameStart + nameLen).toString('utf8')
    const dataStart = nameStart + nameLen + extraLen
    files.push({
      name,
      method,
      flag: readU16(buf, offset + 6),
      data: buf.slice(dataStart, dataStart + size),
    })
    offset = dataStart + size
  }
  return files
}

const packed = walk(Buffer.from(zip))
equal(packed.length, 2, 'zip file count')
equal(packed[0].name, '京都初雪/旅程.txt', 'utf8 name')
equal(packed[0].method, 0, 'store method')
assert((packed[0].flag & 0x800) !== 0, 'utf8 flag')
equal(packed[0].data.toString('utf8'), '标题：京都初雪', 'zip text')
equal(packed[1].data.length, 4, 'zip bytes')

const superId = 'of_cmxnZnDVb6aXZKS91q-stvoOs'
assert(isSuper(superId), 'super openid')
assert(!isSuper('someone-else'), 'other openid is not super')
equal(roleFor(superId, { role: 'guest' }), 'admin', 'super stays admin')
equal(roleFor('someone-else', null), 'guest', 'new user is guest')
equal(roleFor('someone-else', { role: 'admin' }), 'admin', 'admin role is kept')
assert(isAdmin({ openid: superId, role: 'guest' }), 'super user is admin')
assert(!isAdmin({ openid: 'someone-else', role: 'guest' }), 'guest is not admin')

function bytes(text, prefix) {
  const head = prefix || []
  const rest = Array.from(text).map((char) => char.charCodeAt(0))
  return head.concat(rest)
}
equal(sniffImage(bytes('', [0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), 'jpg', 'jpeg magic')
equal(sniffImage(bytes('heic', [0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70])), 'heic', 'heic brand')
equal(sniffImage(bytes('png extra', [0x89, 0x50, 0x4e, 0x47])), 'png', 'png magic')
equal(stillFile({ kind: 'video', fileId: 'mov', posterFileId: 'poster' }), 'poster', 'video cover uses poster')
equal(stillFile({ fileId: 'heic', posterFileId: 'preview' }), 'preview', 'heic cover uses preview')
equal(stillFile({ fileId: 'still' }), 'still', 'photo cover uses file')

if (failed) {
  console.error(failed + ' failed, ' + passed + ' passed')
  process.exit(1)
}
console.log(passed + ' passed')
