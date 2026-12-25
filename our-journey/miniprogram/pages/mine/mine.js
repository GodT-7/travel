const store = require('../../services/store')
const charm = require('../../behaviors/charm')
const { requireSession, logout, currentUser } = require('../../utils/session')
const { isAnonNick, isAnonAvatar, displayNick } = require('../../utils/profile')

function selectTab() {
  const pages = getCurrentPages()
  const page = pages[pages.length - 1]
  if (page && typeof page.getTabBar === 'function' && page.getTabBar()) {
    page.getTabBar().setData({ selected: 1 })
  }
}

function initial(name) {
  const chars = Array.from(name || '微')
  return chars[0] || '微'
}

function shownUser(user) {
  const source = user || {}
  return Object.assign({}, source, {
    nickName: displayNick(source.nickName),
    avatarUrl: isAnonAvatar(source.avatarUrl) ? '' : source.avatarUrl,
    loggedIn: true,
  })
}

function keepFile(tempPath) {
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

Page({
  behaviors: [charm],
  data: {
    user: null,
    nickDraft: '',
    initial: '微',
    tripCount: 0,
    photoCount: 0,
    cloudReady: false,
    fromCache: false,
  },
  onShow() {
    selectTab()
    if (!requireSession()) return
    const app = getApp()
    const user = shownUser(currentUser() || {})
    this.setData({
      user,
      nickDraft: user.nickName,
      initial: initial(user.nickName),
      cloudReady: !!(app && app.globalData && app.globalData.cloudReady),
    })
    this.load()
  },
  async onChooseAvatar(event) {
    const temp = event.detail && event.detail.avatarUrl
    if (!temp) return
    const saved = await keepFile(temp)
    await this.saveProfile({ avatarUrl: saved })
    const fileId = await uploadAvatar(saved)
    if (fileId && fileId !== saved) this.saveProfile({ avatarUrl: fileId })
  },
  onNickInput(event) {
    this._nickDraft = event.detail.value
  },
  onNickBlur(event) {
    const nickName = String((event.detail && event.detail.value) || this._nickDraft || '').trim()
    if (isAnonNick(nickName)) return
    const current = this.data.user && this.data.user.nickName
    if (nickName === current) return
    this.saveProfile({ nickName })
  },
  async saveProfile(partial) {
    const prev = currentUser() || {}
    const next = Object.assign({}, prev, partial, { loggedIn: true, guest: false })
    if (isAnonNick(next.nickName)) next.nickName = isAnonNick(prev.nickName) ? '' : prev.nickName
    if (isAnonAvatar(next.avatarUrl)) next.avatarUrl = isAnonAvatar(prev.avatarUrl) ? '' : prev.avatarUrl
    wx.setStorageSync('user', next)
    const app = getApp()
    if (app) app.globalData.user = next
    const user = shownUser(next)
    this.setData({
      user,
      nickDraft: user.nickName,
      initial: initial(user.nickName),
    })
    try {
      const saved = await store.login({
        nickName: user.nickName,
        avatarUrl: user.avatarUrl,
      })
      if (!saved) return
      const merged = Object.assign({}, next, saved, {
        nickName: user.nickName || saved.nickName,
        avatarUrl: user.avatarUrl || saved.avatarUrl,
        loggedIn: true,
      })
      wx.setStorageSync('user', merged)
      if (app) app.globalData.user = merged
    } catch (error) {}
  },
  openCatalog() {
    wx.switchTab({ url: '/pages/catalog/catalog' })
  },
  openSettings() {
    wx.navigateTo({ url: '/pages/settings/settings' })
  },
  async load() {
    try {
      const result = await store.stats()
      this.setData({
        tripCount: result.tripCount,
        photoCount: result.photoCount,
        fromCache: !!result.fromCache,
      })
    } catch (error) {
      this.setData({ fromCache: false })
    }
  },
  onLogout() {
    wx.showModal({
      title: '退出登录？',
      content: '下次打开会回到登录页。回忆还在，不会被删掉。',
      confirmText: '退出',
      confirmColor: '#a33b32',
      success(res) {
        if (res.confirm) logout()
      },
    })
  },
})
