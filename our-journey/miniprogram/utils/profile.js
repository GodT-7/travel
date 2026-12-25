const ANON_AVATAR = 'POgEwh4mIHO4nibH0KlMECN'

function isAnonNick(name) {
  const text = String(name || '').trim()
  return !text || text === '微信用户'
}

function isAnonAvatar(url) {
  const text = String(url || '')
  return !text || text.indexOf(ANON_AVATAR) >= 0
}

function displayNick(name) {
  return isAnonNick(name) ? '' : String(name).trim()
}

function preferProfile(sent, returned) {
  const incoming = sent || {}
  const saved = returned || {}
  const nickName = !isAnonNick(incoming.nickName)
    ? incoming.nickName
    : (!isAnonNick(saved.nickName) ? saved.nickName : '微信用户')
  const avatarUrl = !isAnonAvatar(incoming.avatarUrl)
    ? incoming.avatarUrl
    : (!isAnonAvatar(saved.avatarUrl) ? saved.avatarUrl : '')
  return {
    nickName,
    avatarUrl,
  }
}

function keepAvatar(tempPath) {
  return new Promise((resolve) => {
    if (!tempPath || tempPath.indexOf('cloud://') === 0 || /^https?:/i.test(tempPath)) {
      resolve(tempPath || '')
      return
    }
    wx.saveFile({
      tempFilePath: tempPath,
      success(res) { resolve(res.savedFilePath || tempPath) },
      fail() { resolve(tempPath) },
    })
  })
}

function uploadAvatar(filePath) {
  try {
    const app = getApp()
    if (!filePath || !app || !app.globalData.cloudReady || !wx.cloud) return Promise.resolve('')
    if (String(filePath).indexOf('cloud://') === 0) return Promise.resolve(filePath)
    const matched = String(filePath).match(/\.[a-zA-Z0-9]+$/)
    const ext = matched ? matched[0] : '.jpg'
    return wx.cloud.uploadFile({
      cloudPath: 'avatars/' + Date.now() + ext,
      filePath,
    }).then((res) => res.fileID || '').catch(() => '')
  } catch (error) {
    return Promise.resolve('')
  }
}

module.exports = {
  isAnonNick,
  isAnonAvatar,
  displayNick,
  preferProfile,
  keepAvatar,
  uploadAvatar,
}
