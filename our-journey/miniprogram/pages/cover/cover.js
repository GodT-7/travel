const store = require('../../services/store')
const charm = require('../../behaviors/charm')
const { ensureSession, requireSession } = require('../../utils/session')
const { formatRange } = require('../../utils/date')
const { statusBarHeight } = require('../../utils/media')

Page({
  behaviors: [charm],
  data: {
    statusBarHeight: 20,
    trip: null,
    src: '',
    dateText: '',
    failed: false,
    ticking: false,
    loadError: false,
  },
  onLoad(options) {
    this.id = options.id || ''
    this.from = options.from || ''
    if (this.from === 'share') ensureSession()
    if (!requireSession()) return
    this.setData({ statusBarHeight: statusBarHeight() })
    this.load()
  },
  onShow() {
    wx.setNavigationBarColor({
      frontColor: '#ffffff',
      backgroundColor: '#1a1612',
    })
  },
  onHide() {
    wx.setNavigationBarColor({
      frontColor: '#000000',
      backgroundColor: '#f7f3ec',
    })
  },
  dropImage() {
    this.left = true
    if (this.timer) clearTimeout(this.timer)
    if (this.data.src) this.setData({ src: '' })
  },
  onUnload() {
    this.left = true
    if (this.timer) clearTimeout(this.timer)
  },
  async load() {
    try {
      const result = await store.getTrip(this.id)
      if (!result.detail) {
        wx.redirectTo({ url: '/pages/missing/missing?type=trip' })
        return
      }
      const trip = result.detail.trip
      if (!trip.listCoverFileId) {
        this.goTrip()
        return
      }
      this.setData({
        trip,
        src: trip.listCoverFileId,
        dateText: formatRange(trip.startDate, trip.endDate),
        failed: false,
        loadError: false,
      })
    } catch (error) {
      this.setData({ loadError: true })
    }
  },
  onImgLoad() {
    this.startTimer()
  },
  onImgError() {
    this.setData({ failed: true })
    this.startTimer()
  },
  startTimer() {
    if (this.started || this.left) return
    this.started = true
    this.setData({ ticking: true })
    this.timer = setTimeout(() => this.goTrip(), 2000)
  },
  skip() {
    if (!this.data.trip) return
    this.goTrip()
  },
  goTrip() {
    if (this.left || !this.id) return
    this.left = true
    if (this.timer) clearTimeout(this.timer)
    const from = this.from ? '&from=' + this.from : ''
    wx.redirectTo({ url: '/pages/trip/trip?id=' + this.id + from })
  },
  retry() {
    this.started = false
    this.setData({ loadError: false, ticking: false })
    this.load()
  },
})
