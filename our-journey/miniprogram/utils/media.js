const { mapPool } = require('./pool')

function suppressNextSplash() {
  try {
    const app = getApp()
    if (app && app.globalData) app.globalData.suppressSplash = true
  } catch (error) {}
}

function sdkVersion() {
  try {
    const info = wx.getAppBaseInfo ? wx.getAppBaseInfo() : wx.getSystemInfoSync()
    return info.SDKVersion || '2.25.0'
  } catch (error) {
    return '2.25.0'
  }
}

function atLeast(version, target) {
  const left = String(version || '0').split('.')
  const right = String(target || '0').split('.')
  const length = Math.max(left.length, right.length)
  for (let i = 0; i < length; i += 1) {
    const a = Number(left[i] || 0)
    const b = Number(right[i] || 0)
    if (a > b) return true
    if (a < b) return false
  }
  return true
}

function pickLimit() {
  return atLeast(sdkVersion(), '2.25.0') ? 20 : 9
}

function companionVideo(file) {
  if (!file) return ''
  if (file.fileType === 'video' && file.thumbTempFilePath && file.tempFilePath) return file.tempFilePath
  const names = Object.keys(file)
  for (let i = 0; i < names.length; i += 1) {
    const key = names[i]
    const value = file[key]
    if (key === 'tempFilePath' || key === 'thumbTempFilePath') continue
    if (typeof value === 'string' && value && /live|motion|video/i.test(key)) return value
  }
  return ''
}

function sniffImage(bytes) {
  if (!bytes || bytes.length < 12) return ''
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg'
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png'
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'gif'
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return 'webp'
  const box = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7])
  if (box !== 'ftyp') return 'unknown'
  const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11])
  if (brand === 'heic' || brand === 'heix' || brand === 'hevc' || brand === 'heif' || brand === 'mif1' || brand === 'msf1') return 'heic'
  if (brand === 'qt  ' || brand === 'isom' || brand.indexOf('mp4') === 0) return 'mov'
  return 'unknown'
}

function canShow(kind) {
  return kind === 'jpg' || kind === 'png' || kind === 'gif' || kind === 'webp'
}

function extOf(path) {
  const match = String(path || '').toLowerCase().match(/\.([a-z0-9]+)$/)
  if (!match) return ''
  return match[1] === 'jpeg' ? 'jpg' : match[1]
}

function fileExt(path, sniffed) {
  if (sniffed === 'jpg' || sniffed === 'png' || sniffed === 'gif' || sniffed === 'webp' || sniffed === 'heic') return sniffed
  if (sniffed === 'mov') return 'mov'
  return extOf(path) || 'jpg'
}

function imageInfo(src) {
  return new Promise((resolve) => {
    let done = false
    const finish = (value) => {
      if (done) return
      done = true
      resolve(value)
    }
    setTimeout(() => finish(null), 8000)
    wx.getImageInfo({
      src,
      success(res) { finish(res) },
      fail() { finish(null) },
    })
  })
}

function readHead(path) {
  return new Promise((resolve) => {
    let done = false
    const finish = (value) => {
      if (done) return
      done = true
      resolve(value)
    }
    setTimeout(() => finish(null), 4000)
    wx.getFileSystemManager().readFile({
      filePath: path,
      position: 0,
      length: 32,
      success(res) { finish(new Uint8Array(res.data)) },
      fail() { finish(null) },
    })
  })
}

function compressJpeg(src, maxSide, timeoutMs, quality) {
  return new Promise((resolve) => {
    let done = false
    const finish = (value) => {
      if (done) return
      done = true
      resolve(value || '')
    }
    if (!wx.compressImage) {
      finish('')
      return
    }
    if (timeoutMs) setTimeout(() => finish(''), timeoutMs)
    wx.compressImage({
      src,
      quality: quality || 82,
      compressedWidth: maxSide || 2560,
      success(res) { finish((res && res.tempFilePath) || '') },
      fail() { finish('') },
    })
  })
}

function fitSide(width, height, maxSide) {
  const limit = maxSide || 2560
  const w = width || 1
  const h = height || 1
  const scale = Math.min(1, limit / Math.max(w, h))
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  }
}

function drawJpeg(src, info, maxSide) {
  return new Promise((resolve) => {
    let done = false
    const finish = (value) => {
      if (done) return
      done = true
      resolve(value || '')
    }
    setTimeout(() => finish(''), 8000)
    if (!wx.createOffscreenCanvas) {
      finish('')
      return
    }
    const box = fitSide((info && info.width) || 1200, (info && info.height) || 1200, maxSide)
    let canvas
    try {
      canvas = wx.createOffscreenCanvas({ type: '2d', width: box.width, height: box.height })
    } catch (error) {
      finish('')
      return
    }
    const ctx = canvas.getContext('2d')
    const image = canvas.createImage()
    image.onload = () => {
      const next = fitSide(image.width || box.width, image.height || box.height, maxSide)
      canvas.width = next.width
      canvas.height = next.height
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, next.width, next.height)
      ctx.drawImage(image, 0, 0, next.width, next.height)
      wx.canvasToTempFilePath({
        canvas,
        fileType: 'jpg',
        quality: 0.92,
        destWidth: next.width,
        destHeight: next.height,
        success(res) { finish((res && res.tempFilePath) || '') },
        fail() { finish('') },
      })
    }
    image.onerror = () => finish('')
    image.src = src
  })
}

async function normalizeStill(src) {
  let path = src
  if (String(src || '').indexOf('cloud://') === 0) {
    try {
      path = await downloadToTemp(src)
    } catch (error) {
      return src
    }
  }
  const kind = sniffImage(await readHead(path))
  const info = await imageInfo(path)
  const type = String((info && info.type) || '').toLowerCase()
  const namedHeic = /heic|heif/i.test(String(path || ''))
  if (canShow(kind) && !namedHeic && type !== 'heic' && type !== 'heif' && type !== 'unknown') return src
  if (canShow(kind) && !namedHeic && type !== 'heic' && type !== 'heif') return src
  const drawn = await drawJpeg(path, info)
  if (drawn && canShow(sniffImage(await readHead(drawn)))) return drawn
  const compressed = await compressJpeg(path)
  if (compressed && canShow(sniffImage(await readHead(compressed)))) return compressed
  return src
}

let posterQueue = Promise.resolve()

function shrinkForExport(src) {
  return compressJpeg(src, 1600, 20000, 60)
}

function queueDisplayPoster(src) {
  const job = posterQueue.then(() => buildDisplayPoster(src))
  posterQueue = job.then(() => {}, () => {})
  return job
}

async function buildDisplayPoster(src) {
  if (!src) return ''
  const info = await imageInfo(src)
  const kind = sniffImage(await readHead(src))
  const type = String((info && info.type) || '').toLowerCase()
  const heic = kind === 'heic' || type === 'heic' || type === 'heif' || /heic|heif/i.test(String(src))
  const edge = Math.max((info && info.width) || 0, (info && info.height) || 0)
  if (!heic && canShow(kind) && edge && edge <= 1600) return ''
  const drawn = await drawJpeg(src, info, 1600)
  if (drawn && canShow(sniffImage(await readHead(drawn)))) return drawn
  const compressed = await compressJpeg(src, 1600)
  if (compressed && canShow(sniffImage(await readHead(compressed)))) return compressed
  return ''
}

async function prepareStill(file) {
  if (file && file.fileType === 'video') {
    return {
      path: file.tempFilePath,
      livePath: '',
      kind: 'video',
      posterPath: file.thumbTempFilePath || '',
      ext: fileExt(file.tempFilePath, ''),
    }
  }
  const path = file.tempFilePath || file
  const livePath = typeof file === 'string' ? '' : companionVideo(file)
  const sniffed = sniffImage(await readHead(path))
  const info = await imageInfo(path)
  const type = String((info && info.type) || '').toLowerCase()
  const heic = sniffed === 'heic' || type === 'heic' || type === 'heif' || /heic|heif/i.test(String(path))
  let posterPath = ''
  if (heic || (sniffed && !canShow(sniffed))) {
    posterPath = await drawJpeg(path, info, 960)
    if (!posterPath) posterPath = await compressJpeg(path, 960)
  }
  return {
    path,
    livePath,
    kind: 'image',
    posterPath: posterPath || '',
    ext: heic ? 'heic' : fileExt(path, sniffed),
  }
}

function chooseOnce(count) {
  const total = count || 1
  return new Promise((resolve, reject) => {
    const failed = (error) => {
      const msg = String((error && error.errMsg) || '')
      if (msg.indexOf('cancel') >= 0) resolve([])
      else reject(error)
    }
    suppressNextSplash()
    const media = {
      count: total,
      mediaType: ['image', 'video'],
      sourceType: ['album', 'camera'],
      sizeType: ['original'],
      maxDuration: 60,
      success(res) { resolve(res.tempFiles || []) },
      fail: failed,
    }
    if (wx.chooseMedia) {
      wx.chooseMedia(media)
      return
    }
    wx.chooseImage({
      count: total,
      sizeType: ['original'],
      sourceType: ['album', 'camera'],
      success(res) {
        resolve((res.tempFilePaths || []).map((tempFilePath) => ({ tempFilePath, fileType: 'image' })))
      },
      fail: failed,
    })
  })
}

function chooseCamera() {
  return new Promise((resolve, reject) => {
    suppressNextSplash()
    const failed = (error) => {
      const msg = String((error && error.errMsg) || '')
      if (msg.indexOf('cancel') >= 0) resolve(null)
      else reject(error)
    }
    const done = (file) => {
      if (!file || !file.tempFilePath) {
        resolve(null)
        return
      }
      resolve(stripFile(presentFile(file)))
    }
    if (wx.chooseMedia) {
      wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sourceType: ['camera'],
        sizeType: ['original'],
        camera: 'back',
        success(res) { done((res.tempFiles || [])[0]) },
        fail: failed,
      })
      return
    }
    wx.chooseImage({
      count: 1,
      sizeType: ['original'],
      sourceType: ['camera'],
      success(res) {
        const tempFilePath = (res.tempFilePaths || [])[0]
        done(tempFilePath ? { tempFilePath, fileType: 'image' } : null)
      },
      fail: failed,
    })
  })
}

function presentFile(file) {
  if (file && file.fileType === 'video') {
    return {
      path: file.tempFilePath,
      livePath: '',
      kind: 'video',
      posterPath: file.thumbTempFilePath || '',
      ext: fileExt(file.tempFilePath, ''),
      raw: file,
    }
  }
  const path = file.tempFilePath || file
  return {
    path,
    livePath: typeof file === 'string' ? '' : companionVideo(file),
    kind: 'image',
    posterPath: '',
    ext: fileExt(path, ''),
    raw: file,
  }
}

function stripFile(item) {
  return {
    path: item.path,
    livePath: item.livePath || '',
    kind: item.kind === 'video' ? 'video' : 'image',
    posterPath: item.posterPath || '',
    ext: item.ext || '',
  }
}

function thumbOf(item) {
  if (!item || item.kind === 'video') return Promise.resolve((item && item.posterPath) || '')
  return compressJpeg(item.path, 480, 5000, 60)
}

async function chooseImages(count, hooks) {
  const onBatch = hooks && hooks.onBatch
  const onPrepared = hooks && hooks.onPrepared
  const pickerMax = pickLimit()
  const target = count > 0 ? Math.min(count, pickerMax) : pickerMax
  const batch = await chooseOnce(target)
  const picked = batch.map(presentFile)
  if (onBatch && picked.length) onBatch(picked.map(stripFile))
  const fill = async (item) => {
    const poster = await thumbOf(item)
    if (!poster) return
    item.posterPath = poster
    if (onPrepared) onPrepared(stripFile(item))
  }
  const job = mapPool(picked, 4, fill)
  if (onPrepared) {
    job.catch(() => {})
    return picked.map(stripFile)
  }
  await job
  return picked.map(stripFile)
}

function statusBarHeight() {
  try {
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    return info.statusBarHeight || 20
  } catch (error) {
    return 20
  }
}

function downloadToTemp(fileId) {
  if (!fileId) return Promise.reject(new Error('empty'))
  if (String(fileId).indexOf('cloud://') !== 0) return Promise.resolve(fileId)
  return new Promise((resolve, reject) => {
    wx.cloud.downloadFile({
      fileID: fileId,
      success(res) { resolve(res.tempFilePath) },
      fail: reject,
    })
  })
}

function drawTitleCard(page, title) {
  return new Promise((resolve, reject) => {
    const query = wx.createSelectorQuery().in(page)
    query.select('#shareCanvas').fields({ node: true, size: true }).exec((res) => {
      const info = res && res[0]
      if (!info || !info.node) {
        reject(new Error('canvas'))
        return
      }
      const canvas = info.node
      const ctx = canvas.getContext('2d')
      const windowInfo = wx.getWindowInfo ? wx.getWindowInfo() : { pixelRatio: 2 }
      const dpr = windowInfo.pixelRatio || 2
      canvas.width = 500 * dpr
      canvas.height = 400 * dpr
      ctx.scale(dpr, dpr)
      ctx.fillStyle = '#f3ece2'
      ctx.fillRect(0, 0, 500, 400)
      ctx.fillStyle = '#221c16'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '600 42px serif'
      const chars = Array.from(title || '我们的旅途')
      const text = chars.length > 12 ? chars.slice(0, 12).join('') + '…' : chars.join('')
      ctx.fillText(text, 250, 200)
      wx.canvasToTempFilePath({
        canvas,
        width: 500 * dpr,
        height: 400 * dpr,
        destWidth: 500 * dpr,
        destHeight: 400 * dpr,
        success(result) { resolve(result.tempFilePath) },
        fail: reject,
      })
    })
  })
}

async function prepareCoverImage(page, trip) {
  if (trip && trip.listCoverFileId) {
    try {
      return await downloadToTemp(trip.listCoverFileId)
    } catch (error) {}
  }
  return drawTitleCard(page, trip && trip.title)
}

function getSetting() {
  return new Promise((resolve) => {
    wx.getSetting({
      success: resolve,
      fail() { resolve({ authSetting: {} }) },
    })
  })
}

function openAlbumSetting() {
  return new Promise((resolve) => {
    wx.openSetting({
      success: resolve,
      fail() { resolve(null) },
    })
  })
}

function albumDenied() {
  const error = new Error('请允许保存到相册')
  error.code = 'ALBUM'
  return error
}

async function ensureAlbum() {
  const setting = await getSetting()
  const auth = setting.authSetting && setting.authSetting['scope.writePhotosAlbum']
  if (auth === true) return
  if (auth === false) {
    const next = await openAlbumSetting()
    if (next && next.authSetting && next.authSetting['scope.writePhotosAlbum']) return
    throw albumDenied()
  }
  await new Promise((resolve, reject) => {
    wx.authorize({
      scope: 'scope.writePhotosAlbum',
      success: resolve,
      fail: reject,
    })
  }).catch(() => { throw albumDenied() })
}

function saveImageFile(filePath) {
  return new Promise((resolve, reject) => {
    wx.saveImageToPhotosAlbum({ filePath, success: resolve, fail: reject })
  })
}

function saveVideoFile(filePath) {
  return new Promise((resolve, reject) => {
    wx.saveVideoToPhotosAlbum({ filePath, success: resolve, fail: reject })
  })
}

async function saveOneToAlbum(photo) {
  const fileId = photo.fileId || photo.videoSrc
  const path = await downloadToTemp(fileId)
  if (photo.kind === 'video') await saveVideoFile(path)
  else await saveImageFile(path)
}

async function saveToAlbum(photos) {
  const list = photos || []
  if (!list.length) throw new Error('先点选要保存的照片')
  await ensureAlbum()
  let failed = 0
  for (let i = 0; i < list.length; i += 1) {
    try {
      await saveOneToAlbum(list[i])
    } catch (error) {
      const msg = String((error && (error.errMsg || error.message)) || '')
      if (msg.indexOf('auth') >= 0 || msg.indexOf('deny') >= 0 || msg.indexOf('允许') >= 0) throw albumDenied()
      failed += 1
    }
  }
  if (failed) throw new Error(failed === list.length ? '没有保存到相册' : '有几张没有保存到相册')
}

function toast(title) {
  wx.showToast({ title: title || '没有完成', icon: 'none' })
}

function chooseFailText(error) {
  const msg = String((error && (error.errMsg || error.message)) || '')
  if (msg.indexOf('privacy') >= 0 || msg.indexOf('授权') >= 0) return '微信还没有允许读取相册。请在小程序设置里打开相册后再试。'
  if (msg.indexOf('cancel') >= 0) return ''
  return '没有选到照片。一段旅程没有 270 张的上限。这次打开后，已经选过的原图还堆在手机临时空间里，再选就会失败。请完全退出小程序再进来，然后继续上传。已经传上的照片还在。'
}

function discardLocal(path) {
  const text = String(path || '')
  if (!text || text.indexOf('cloud://') === 0) return
  if (text.indexOf('tmp') < 0 && text.indexOf('wxfile://') !== 0) return
  try {
    wx.getFileSystemManager().unlink({ filePath: text, fail() {} })
  } catch (error) {}
}

function errorText(error, fallback) {
  if (error && error.message) return error.message
  return fallback || '没有完成，请再试一次'
}

module.exports = {
  sniffImage,
  chooseImages,
  chooseCamera,
  normalizeStill,
  queueDisplayPoster,
  shrinkForExport,
  statusBarHeight,
  downloadToTemp,
  drawTitleCard,
  prepareCoverImage,
  saveToAlbum,
  toast,
  errorText,
  chooseFailText,
  discardLocal,
}
