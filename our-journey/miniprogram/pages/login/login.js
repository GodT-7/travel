const store = require('../../services/store')
const charm = require('../../behaviors/charm')
const { toast } = require('../../utils/media')
const { isAnonNick, isAnonAvatar, keepAvatar, uploadAvatar } = require('../../utils/profile')
const config = require('../../config')

function remembered(user) {
  return !!(user && user.loggedIn && !user.guest)
}

function readWechatProfile() {
  return new Promise((resolve) => {
    if (!wx.getUserProfile) {
      resolve(null)
      return
    }
    wx.getUserProfile({
      desc: '用于展示你的头像和昵称',
      success(res) {
        resolve(res.userInfo || {})
      },
      fail() {
        resolve(null)
      },
    })
  })
}

Page({
  behaviors: [charm],
  data: {
    ready: false,
    loading: false,
    appName: config.appName,
    subtitle: config.subtitle,
    avatarUrl: '',
    nickDraft: '',
  },
  onLoad() {
    const user = wx.getStorageSync('user')
    if (remembered(user)) {
      this._goCatalogAfterSplash = true
      this._gateTimer = setTimeout(() => this.afterSplashGate(), 3200)
      return
    }
    wx.removeStorageSync('user')
    const app = getApp()
    if (app) app.globalData.user = null
    this.setData({ ready: true })
  },
  afterSplashGate() {
    if (this._splashPlaying || this._gone || !this._goCatalogAfterSplash) return
    this._gone = true
    if (this._gateTimer) {
      clearTimeout(this._gateTimer)
      this._gateTimer = null
    }
    wx.switchTab({ url: '/pages/catalog/catalog' })
  },
  async onChooseAvatar(event) {
    const temp = event.detail && event.detail.avatarUrl
    if (!temp) return
    const avatarUrl = await keepAvatar(temp)
    this.setData({ avatarUrl })
  },
  onNickInput(event) {
    this._nickDraft = event.detail.value
    this.setData({ nickDraft: event.detail.value })
  },
  onLogin() {
    if (this.data.loading) return
    const local = {
      nickName: String(this._nickDraft || this.data.nickDraft || '').trim(),
      avatarUrl: this.data.avatarUrl || '',
    }
    if (!isAnonNick(local.nickName) && !isAnonAvatar(local.avatarUrl)) {
      this.submit(local)
      return
    }
    readWechatProfile().then((info) => {
      const nickName = !isAnonNick(local.nickName)
        ? local.nickName
        : ((info && info.nickName) || '')
      const avatarUrl = !isAnonAvatar(local.avatarUrl)
        ? local.avatarUrl
        : ((info && info.avatarUrl) || '')
      this.submit({ nickName, avatarUrl })
    })
  },
  async submit(profile) {
    if (this.data.loading) return
    this.setData({ loading: true })
    wx.showLoading({ title: '正在登录', mask: true })
    try {
      let avatarUrl = profile.avatarUrl || ''
      if (avatarUrl && avatarUrl.indexOf('cloud://') !== 0 && !/^https?:/i.test(avatarUrl)) {
        const saved = await keepAvatar(avatarUrl)
        const fileId = await uploadAvatar(saved)
        avatarUrl = fileId || saved
      }
      const user = await store.login({
        nickName: profile.nickName,
        avatarUrl,
      })
      if (!user || !user.openid) throw new Error('login')
      const saved = Object.assign({}, user, {
        nickName: profile.nickName || user.nickName,
        avatarUrl: avatarUrl || user.avatarUrl,
        loggedIn: true,
        guest: false,
      })
      wx.setStorageSync('user', saved)
      const app = getApp()
      if (app) app.globalData.user = saved
      wx.hideLoading()
      wx.switchTab({ url: '/pages/catalog/catalog' })
    } catch (error) {
      wx.hideLoading()
      this.setData({ loading: false })
      toast('没有登录成功，请再试一次')
    }
  },
})
