const config = require('./config')
const { splashReady } = require('./utils/splash')

App({
  globalData: {
    config,
    cloudReady: false,
    user: null,
    splashPending: false,
    suppressSplash: false,
  },
  onShow() {
    if (this.globalData.suppressSplash) {
      this.globalData.suppressSplash = false
      return
    }
    this.globalData.splashPending = true
  },
  onLaunch() {
    const user = wx.getStorageSync('user')
    if (user && user.loggedIn) this.globalData.user = user
    if (!wx.cloud || !config.envId) return
    wx.cloud.init({
      env: config.envId,
      traceUser: true,
    })
    this.globalData.cloudReady = true
    splashReady()
  },
})
