const store = require('./store')
const { mapPool } = require('../utils/pool')
const {
  crc32Start,
  crc32Update,
  crc32End,
  dosFields,
  localHeader,
  centralHeader,
  endOfCentral,
} = require('../utils/zip')
const { buildTripText } = require('../utils/trip-text')
const { groupTrips } = require('../utils/catalog')
const { extOf, uniqueFolder, sequenceName, utf8Bytes } = require('../utils/text')
const { shrinkForExport } = require('../utils/media')
const { createError } = require('./errors')

function videoExt(path) {
  const match = String(path || '').toLowerCase().match(/\.([a-z0-9]+)(?:$|\?)/)
  if (match && (match[1] === 'mov' || match[1] === 'm4v')) return '.mov'
  return '.mp4'
}

const CHUNK = 512 * 1024

function asBuffer(bytes) {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
}

function unlinkFile(filePath) {
  return new Promise((resolve) => {
    if (!filePath) {
      resolve()
      return
    }
    wx.getFileSystemManager().unlink({ filePath, complete: resolve })
  })
}

function appendBytes(filePath, bytes) {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().appendFile({
      filePath,
      data: asBuffer(bytes),
      success: resolve,
      fail: reject,
    })
  })
}

function fileSize(filePath) {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().stat({
      path: filePath,
      success(res) { resolve((res.stats && res.stats.size) || 0) },
      fail: reject,
    })
  })
}

function readChunk(filePath, position, length) {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().readFile({
      filePath,
      position,
      length,
      success(res) { resolve(new Uint8Array(res.data)) },
      fail: reject,
    })
  })
}

function downloadToPath(fileId) {
  if (!fileId) return Promise.reject(createError('UNKNOWN', '缺少文件'))
  if (String(fileId).indexOf('cloud://') !== 0) return Promise.resolve(fileId)
  return new Promise((resolve, reject) => {
    wx.cloud.downloadFile({
      fileID: fileId,
      success(res) { resolve(res.tempFilePath) },
      fail: reject,
    })
  })
}

async function checksumFile(filePath) {
  const size = await fileSize(filePath)
  let crc = crc32Start()
  let position = 0
  while (position < size) {
    const chunk = await readChunk(filePath, position, Math.min(CHUNK, size - position))
    if (!chunk.length) break
    crc = crc32Update(crc, chunk)
    position += chunk.length
  }
  return { size, checksum: crc32End(crc) }
}

async function appendFileContents(zipPath, filePath) {
  const size = await fileSize(filePath)
  let position = 0
  while (position < size) {
    const chunk = await readChunk(filePath, position, Math.min(CHUNK, size - position))
    if (!chunk.length) break
    await appendBytes(zipPath, chunk)
    position += chunk.length
  }
}

async function exportAlbum(onProgress) {
  const listed = await store.listTrips()
  if (listed.fromCache) throw createError('OFFLINE', '没有网络，无法保存')
  const trips = []
  groupTrips(listed.trips || []).forEach((group) => {
    group.trips.forEach((trip) => trips.push(trip))
  })
  if (!trips.length) throw createError('EMPTY', '还没有旅程')

  const details = new Array(trips.length)
  await mapPool(trips, 4, async (trip, index) => {
    details[index] = await store.getTrip(trip._id)
  })

  const used = {}
  const entries = []
  details.forEach((loaded) => {
    if (!loaded || !loaded.detail || !loaded.detail.trip) return
    const trip = loaded.detail.trip
    const folder = uniqueFolder(trip.title, used)
    const named = (loaded.detail.photos || []).map((photo, index) => {
      const video = photo.kind === 'video'
      return Object.assign({}, photo, {
        exportName: sequenceName(index, video ? videoExt(photo.fileId) : '.jpg'),
      })
    })
    const body = utf8Bytes(buildTripText(trip, named))
    const textBytes = new Uint8Array(3 + body.length)
    textBytes[0] = 0xef
    textBytes[1] = 0xbb
    textBytes[2] = 0xbf
    textBytes.set(body, 3)
    entries.push({ name: folder + '/旅程.txt', data: textBytes })
    if (trip.listCoverFileId) {
      entries.push({
        name: folder + '/封面' + extOf(trip.listCoverFileId),
        fileId: trip.listCoverFileId,
      })
    }
    named.forEach((photo) => {
      const video = photo.kind === 'video'
      entries.push({
        name: folder + '/' + photo.exportName,
        fileId: video ? photo.fileId : (photo.posterFileId || photo.fileId),
        shrink: !video && !photo.posterFileId,
      })
    })
  })

  const filePath = wx.env.USER_DATA_PATH + '/our-journey.zip'
  await unlinkFile(filePath)
  const dos = dosFields(new Date())
  const records = []
  const cursor = { offset: 0 }
  let done = 0
  const report = () => {
    done += 1
    if (onProgress) onProgress(done, entries.length)
  }
  for (let start = 0; start < entries.length; start += 10) {
    const batch = entries.slice(start, start + 10)
    const ready = await Promise.all(batch.map(async (entry) => {
      if (entry.data) return { entry, data: entry.data }
      const path = await downloadToPath(entry.fileId)
      const fromCloud = String(entry.fileId).indexOf('cloud://') === 0
      if (!entry.shrink) return { entry, path, temp: fromCloud }
      const smaller = await shrinkForExport(path)
      if (smaller && smaller !== path) {
        if (fromCloud) await unlinkFile(path)
        return { entry, path: smaller, temp: true }
      }
      return { entry, path, temp: fromCloud }
    }))
    for (let i = 0; i < ready.length; i += 1) {
      await writeZipEntry(filePath, ready[i], records, cursor, dos)
      if (ready[i].temp) await unlinkFile(ready[i].path)
      ready[i].data = null
      report()
    }
  }
  await writeZipTail(filePath, records, dos, cursor.offset)
  return filePath
}

async function writeZipEntry(zipPath, item, records, cursor, dos) {
  const nameBytes = utf8Bytes(String(item.entry.name || '').replace(/\\/g, '/'))
  let checksum = 0
  let size = 0
  if (item.data) {
    checksum = crc32End(crc32Update(crc32Start(), item.data))
    size = item.data.length
  } else {
    const measured = await checksumFile(item.path)
    checksum = measured.checksum
    size = measured.size
  }
  const header = localHeader(nameBytes, checksum, size, dos)
  await appendBytes(zipPath, header)
  await appendBytes(zipPath, nameBytes)
  if (item.data) await appendBytes(zipPath, item.data)
  else await appendFileContents(zipPath, item.path)
  records.push({
    nameBytes,
    checksum,
    size,
    offset: cursor.offset,
  })
  cursor.offset += header.length + nameBytes.length + size
}

async function writeZipTail(zipPath, records, dos, offset) {
  let centralSize = 0
  for (let i = 0; i < records.length; i += 1) {
    const record = records[i]
    const header = centralHeader(record.nameBytes, record.checksum, record.size, record.offset, dos)
    await appendBytes(zipPath, header)
    await appendBytes(zipPath, record.nameBytes)
    centralSize += header.length + record.nameBytes.length
  }
  await appendBytes(zipPath, endOfCentral(records.length, centralSize, offset))
}

function sendZip(filePath) {
  if (!wx.shareFileMessage) {
    wx.showToast({ title: '没有发送成功', icon: 'none' })
    return
  }
  wx.shareFileMessage({
    filePath,
    fileName: '我们的旅途.zip',
    fail() {
      wx.showToast({ title: '没有发送成功', icon: 'none' })
    },
  })
}

function pickZipPath(filePath) {
  if (!wx.saveFileToDisk) {
    wx.showModal({
      title: '手机上不能选文件夹',
      content: '请点「发给自己」。在联系人里选「文件传输助手」。发出后打开那个聊天，点开「我们的旅途.zip」，再保存到手机。',
      confirmText: '发给自己',
      cancelText: '取消',
      success(res) {
        if (res.confirm) sendZip(filePath)
      },
    })
    return
  }
  wx.saveFileToDisk({
    filePath,
    success() {
      wx.showModal({
        title: '已保存',
        content: '文件名是「我们的旅途.zip」，就在你刚才窗口里选的那个文件夹。',
        showCancel: false,
      })
    },
    fail() {
      wx.showModal({
        title: '没有打开保存位置',
        content: '当前微信不能自己选文件夹。请发给「文件传输助手」，在聊天里点开「我们的旅途.zip」，再保存到手机。',
        confirmText: '发给自己',
        cancelText: '取消',
        success(res) {
          if (res.confirm) sendZip(filePath)
        },
      })
    },
  })
}

function deliverZip(filePath) {
  const canPick = !!(wx.saveFileToDisk && wx.canIUse && wx.canIUse('saveFileToDisk'))
  wx.showModal({
    title: '压缩包已经打好',
    content: canPick
      ? '文件名是「我们的旅途.zip」。手机微信不能选文件夹：点「发给自己」，在联系人里选「文件传输助手」，再从那个聊天里保存到手机。电脑微信点「选位置」，可以自己选文件夹。'
      : '文件名是「我们的旅途.zip」。手机微信不能选文件夹。点「发给自己」，在联系人里选「文件传输助手」。发出后打开那个聊天，点开压缩包，再保存到手机。',
    confirmText: '发给自己',
    cancelText: canPick ? '选位置' : '取消',
    success(res) {
      if (res.confirm) sendZip(filePath)
      else if (canPick) pickZipPath(filePath)
    },
  })
}

module.exports = {
  exportAlbum,
  deliverZip,
}
