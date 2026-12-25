const KEY = 'splash_bg'
const FILE = '/splash-bg.jpg'

let pending = null

function cloudOn() {
  try {
    const app = getApp()
    return !!(app && app.globalData && app.globalData.cloudReady && wx.cloud)
  } catch (error) {
    return false
  }
}

function readMeta() {
  try {
    const raw = wx.getStorageSync(KEY)
    if (raw && typeof raw === 'object') {
      return { fileId: raw.fileId || '', localPath: raw.localPath || '' }
    }
    if (typeof raw === 'string' && raw) return { fileId: raw, localPath: '' }
  } catch (error) {}
  return { fileId: '', localPath: '' }
}

function writeMeta(meta) {
  const next = {
    fileId: (meta && meta.fileId) || '',
    localPath: (meta && meta.localPath) || '',
  }
  try { wx.setStorageSync(KEY, next) } catch (error) {}
  try {
    const app = getApp()
    if (app && app.globalData) app.globalData.splashFileId = next.fileId
  } catch (error) {}
  if (!next.localPath) unlinkSplash()
  return next
}

function readSplash() {
  const meta = readMeta()
  return meta.localPath || meta.fileId || ''
}

function readSplashLocal() {
  return readMeta().localPath || ''
}

function unlinkSplash() {
  try {
    const root = wx.env && wx.env.USER_DATA_PATH
    if (!root) return
    wx.getFileSystemManager().unlink({ filePath: root + FILE, fail() {} })
  } catch (error) {}
}

function fileReady(path) {
  return new Promise((resolve) => {
    if (!path || String(path).indexOf('cloud://') === 0) {
      resolve(false)
      return
    }
    wx.getFileSystemManager().access({
      path,
      success() { resolve(true) },
      fail() { resolve(false) },
    })
  })
}

function preload(path) {
  return new Promise((resolve) => {
    if (!path) {
      resolve()
      return
    }
    wx.getImageInfo({
      src: path,
      success() { resolve() },
      fail() { resolve() },
    })
  })
}

function copyToSplash(tempPath) {
  return new Promise((resolve) => {
    if (!tempPath) {
      resolve('')
      return
    }
    const root = wx.env && wx.env.USER_DATA_PATH
    if (!root) {
      resolve(tempPath)
      return
    }
    const dest = root + FILE
    const fsm = wx.getFileSystemManager()
    fsm.unlink({
      filePath: dest,
      complete() {
        fsm.saveFile({
          tempFilePath: tempPath,
          filePath: dest,
          success() { resolve(dest) },
          fail() { resolve(tempPath) },
        })
      },
    })
  })
}

function downloadToLocal(fileId) {
  if (!cloudOn() || !fileId) return Promise.resolve('')
  return new Promise((resolve) => {
    wx.cloud.downloadFile({
      fileID: fileId,
      success(res) { resolve((res && res.tempFilePath) || '') },
      fail() { resolve('') },
    })
  }).then((temp) => copyToSplash(temp))
}

function fetchFileId() {
  if (!cloudOn()) return Promise.resolve(readMeta().fileId || '')
  return wx.cloud.callFunction({
    name: 'login',
    data: { action: 'getSplash' },
  }).then((res) => {
    const result = (res && res.result) || {}
    if (Object.prototype.hasOwnProperty.call(result, 'splashFileId')) return result.splashFileId || ''
    return readMeta().fileId || ''
  }).catch(() => readMeta().fileId || '')
}

function refreshLater(currentId) {
  fetchFileId().then((fileId) => {
    if (fileId === currentId) return null
    if (!fileId) {
      writeMeta({ fileId: '', localPath: '' })
      return null
    }
    return downloadToLocal(fileId).then((saved) => {
      if (saved) writeMeta({ fileId, localPath: saved })
    })
  }).catch(() => {})
}

function ensureLocal() {
  if (pending) return pending
  pending = doEnsure().then((path) => {
    pending = null
    return path
  }, (error) => {
    pending = null
    throw error
  })
  return pending
}

async function doEnsure() {
  const meta = readMeta()
  if (meta.localPath && await fileReady(meta.localPath)) {
    refreshLater(meta.fileId)
    await preload(meta.localPath)
    return meta.localPath
  }
  const fileId = await fetchFileId()
  if (!fileId) {
    writeMeta({ fileId: '', localPath: '' })
    return ''
  }
  const saved = await downloadToLocal(fileId)
  if (!saved) {
    writeMeta({ fileId, localPath: '' })
    return ''
  }
  writeMeta({ fileId, localPath: saved })
  await preload(saved)
  return saved
}

function splashReady() {
  const job = ensureLocal().catch(() => readSplashLocal())
  return new Promise((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      resolve(readSplashLocal())
    }
    setTimeout(finish, 5000)
    job.then(finish, finish)
  })
}

function uploadSplashFile(filePath) {
  if (!cloudOn() || !filePath) return Promise.resolve('')
  const matched = String(filePath).match(/\.[a-zA-Z0-9]+$/)
  const ext = matched ? matched[0].toLowerCase() : '.jpg'
  return wx.cloud.uploadFile({
    cloudPath: 'splash/' + Date.now() + ext,
    filePath,
  }).then((res) => (res && res.fileID) || '').catch(() => '')
}

function writeSplash(fileId) {
  const id = fileId || ''
  const prev = readMeta()
  const localPath = id && prev.fileId === id ? prev.localPath : ''
  writeMeta({ fileId: id, localPath })
  return id
}

function saveSplash(fileId) {
  if (!cloudOn()) return Promise.reject(new Error('没有连上云'))
  const id = fileId || ''
  if (id && id.indexOf('cloud://') !== 0) return Promise.reject(new Error('没有这张图'))
  return wx.cloud.callFunction({
    name: 'login',
    data: { action: 'setSplash', fileId: id },
  }).then((res) => {
    const result = (res && res.result) || {}
    if (result.error) throw new Error(result.error)
    if (!result.ok) throw new Error('请先重新上传登录云函数')
    return writeSplash(result.splashFileId || '')
  })
}

function pinSplash(fileId, srcPath) {
  if (!fileId) return Promise.resolve('')
  return copyToSplash(srcPath).then((saved) => {
    writeMeta({ fileId, localPath: saved || '' })
    return saved || fileId
  })
}

module.exports = {
  readSplash,
  readSplashLocal,
  writeSplash,
  pullSplash: ensureLocal,
  splashReady,
  uploadSplashFile,
  saveSplash,
  pinSplash,
}
