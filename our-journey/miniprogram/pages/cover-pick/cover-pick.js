const store = require('../../services/store')
const charm = require('../../behaviors/charm')
const { requireSession } = require('../../utils/session')
const { toast, errorText } = require('../../utils/media')

Page({
  behaviors: [charm],
  data: {
    photos: [],
    failed: false,
  },
  onLoad(options) {
    if (!requireSession()) return
    this.tripId = options.tripId || ''
    try {
      this.channel = this.getOpenerEventChannel()
    } catch (error) {
      this.channel = null
    }
    this.load()
  },
  async load() {
    try {
      const result = await store.getTrip(this.tripId)
      if (!result.detail) {
        toast('这段旅程已经不在了')
        wx.navigateBack()
        return
      }
      this.setData({ photos: result.detail.photos, failed: false })
    } catch (error) {
      this.setData({ failed: true })
      toast(errorText(error, '没有加载出来'))
    }
  },
  pick(event) {
    const index = Number(event.currentTarget.dataset.index)
    const photo = this.data.photos[index]
    if (!photo) return
    if (this.channel && this.channel.emit) this.channel.emit('picked', photo)
    wx.navigateBack()
  },
})
