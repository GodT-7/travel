const MIN_SCALE = 1
const MAX_SCALE = 6

function clampScale(value) {
  const number = Number(value)
  if (!number || number < MIN_SCALE) return MIN_SCALE
  if (number > MAX_SCALE) return MAX_SCALE
  return Math.round(number * 10) / 10
}

function userKey() {
  try {
    const user = wx.getStorageSync('user') || {}
    if (user.openid && user.openid !== 'local-user') return user.openid
  } catch (error) {}
  return 'local'
}

function readAll() {
  try {
    return wx.getStorageSync('looks') || {}
  } catch (error) {
    return {}
  }
}

function readLook() {
  const all = readAll()
  const key = userKey()
  if (key !== 'local' && !all[key] && all.local) {
    all[key] = all.local
    try { wx.setStorageSync('looks', all) } catch (error) {}
  }
  const look = all[key] || {}
  return {
    fontScale: clampScale(look.fontScale || 1),
    bgPath: look.bgPath || '',
    bgFileId: look.bgFileId || '',
  }
}

function pageStyleFrom(look) {
  const source = look || readLook()
  const bg = source.bgPath
    ? "url('" + String(source.bgPath).replace(/['"]/g, '') + "')"
    : 'none'
  return '--fs:' + source.fontScale + ';--bg:' + bg + ';'
}

function writeLook(partial) {
  const all = readAll()
  const key = userKey()
  const prev = all[key] || {}
  const next = Object.assign({}, prev, partial || {})
  if (partial && partial.fontScale != null) next.fontScale = clampScale(partial.fontScale)
  all[key] = next
  dirty = true
  wx.setStorageSync('looks', all)
  const look = readLook()
  try {
    const app = getApp()
    if (app) app.globalData.look = look
  } catch (error) {}
  return look
}

let pulled = false
let dirty = false
let pulling = null

function pullLookOnce() {
  if (dirty) return Promise.resolve(readLook())
  if (pulling) return pulling
  if (pulled) return Promise.resolve(readLook())
  try {
    const app = getApp()
    const user = wx.getStorageSync('user') || {}
    if (!app || !app.globalData.cloudReady || !wx.cloud) return Promise.resolve(readLook())
    if (!user.openid || user.openid === 'local-user') return Promise.resolve(readLook())
    pulled = true
    const db = wx.cloud.database()
    pulling = db.collection('users').where({ openid: user.openid }).limit(1).get().then((found) => {
      if (dirty) return readLook()
      const doc = found.data && found.data[0]
      if (!doc) return readLook()
      const partial = {}
      if (doc.fontScale) partial.fontScale = doc.fontScale
      if (doc.bgFileId) {
        partial.bgPath = doc.bgFileId
        partial.bgFileId = doc.bgFileId
      }
      if (!Object.keys(partial).length) return readLook()
      const wasDirty = dirty
      const look = writeLook(partial)
      if (!wasDirty) dirty = false
      return look
    }).catch(() => readLook()).then((look) => {
      pulling = null
      return look
    })
    return pulling
  } catch (error) {
    return Promise.resolve(readLook())
  }
}

function syncLook(look) {
  const current = look || readLook()
  try {
    const app = getApp()
    const user = wx.getStorageSync('user') || {}
    if (!app || !app.globalData.cloudReady || !wx.cloud) return Promise.resolve()
    if (!user.openid || user.openid === 'local-user') return Promise.resolve()
    const db = wx.cloud.database()
    return db.collection('users').where({ openid: user.openid }).limit(1).get().then((found) => {
      const doc = found.data && found.data[0]
      if (!doc) return null
      return db.collection('users').doc(doc._id).update({
        data: {
          fontScale: current.fontScale,
          bgFileId: current.bgFileId || '',
        },
      })
    }).catch(() => {})
  } catch (error) {
    return Promise.resolve()
  }
}

function persistFile(tempPath) {
  return new Promise((resolve) => {
    wx.saveFile({
      tempFilePath: tempPath,
      success(res) { resolve(res.savedFilePath || tempPath) },
      fail() { resolve(tempPath) },
    })
  })
}

function uploadBackground(filePath) {
  try {
    const app = getApp()
    if (!app || !app.globalData.cloudReady || !wx.cloud) return Promise.resolve('')
    const matched = String(filePath).match(/\.[a-zA-Z0-9]+$/)
    const ext = matched ? matched[0] : '.jpg'
    return wx.cloud.uploadFile({
      cloudPath: 'backgrounds/' + Date.now() + ext,
      filePath,
    }).then((res) => res.fileID || '').catch(() => '')
  } catch (error) {
    return Promise.resolve('')
  }
}

module.exports = {
  MIN_SCALE,
  MAX_SCALE,
  clampScale,
  readLook,
  writeLook,
  pageStyleFrom,
  pullLookOnce,
  syncLook,
  persistFile,
  uploadBackground,
}
