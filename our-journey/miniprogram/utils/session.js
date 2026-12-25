function remembered(user) {
  return !!(user && user.loggedIn && !user.guest)
}

function ensureSession() {
  const user = wx.getStorageSync('user')
  if (!remembered(user)) return null
  const app = getApp()
  if (app) app.globalData.user = user
  return user
}

function requireSession() {
  const user = wx.getStorageSync('user')
  if (!remembered(user)) {
    wx.reLaunch({ url: '/pages/login/login' })
    return null
  }
  const app = getApp()
  if (app) app.globalData.user = user
  return user
}

function logout() {
  wx.removeStorageSync('user')
  const app = getApp()
  if (app) app.globalData.user = null
  wx.reLaunch({ url: '/pages/login/login' })
}

function currentUser() {
  const app = getApp()
  if (app && app.globalData && app.globalData.user) return app.globalData.user
  return wx.getStorageSync('user') || null
}

module.exports = {
  ensureSession,
  requireSession,
  logout,
  currentUser,
}
