const charm = require('../../behaviors/charm')

Page({
  behaviors: [charm],
  data: {
    text: '这段旅程已经不在了',
  },
  onLoad(options) {
    this.setData({
      text: options.type === 'photo' ? '这张照片已经不在了' : '这段旅程已经不在了',
    })
  },
  goHome() {
    wx.switchTab({ url: '/pages/catalog/catalog' })
  },
})
