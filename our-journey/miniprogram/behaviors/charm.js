const { readLook, pageStyleFrom, pullLookOnce } = require('../utils/look')
const { splashReady } = require('../utils/splash')

function blocked(event) {
  const nodes = [event && event.target, event && event.currentTarget]
  for (let i = 0; i < nodes.length; i += 1) {
    const data = nodes[i] && nodes[i].dataset
    if (!data) continue
    if (data.noHeart === '1' || data.noHeart === 1 || data.noHeart === true) return true
  }
  return false
}

function pointOf(event) {
  const touch = (event.changedTouches && event.changedTouches[0])
    || (event.touches && event.touches[0])
    || {}
  const detail = event.detail || {}
  return {
    x: touch.clientX || detail.x || 0,
    y: touch.clientY || detail.y || 0,
  }
}

let heartSeq = 0

module.exports = Behavior({
  data: {
    splashOn: false,
    hearts: [],
    pageStyle: '',
    hasBg: false,
  },
  pageLifetimes: {
    show() {
      this._left = false
      this.refreshLook()
      pullLookOnce().then(() => {
        if (!this._left) this.refreshLook()
      })
      if (this._splashPlaying) return
      const app = getApp()
      if (!app || !app.globalData || !app.globalData.splashPending) {
        if (typeof this.afterSplashGate === 'function') this.afterSplashGate()
        return
      }
      app.globalData.splashPending = false
      this._splashPlaying = true
      splashReady().then(() => {
        if (this._left) {
          this._splashPlaying = false
          return
        }
        const open = () => this.setData({ splashOn: true })
        if (this.data.splashOn) {
          this.setData({ splashOn: false }, open)
          return
        }
        open()
      })
    },
    hide() {
      this._left = true
      this.stopHearts()
      if (this.data.hearts && this.data.hearts.length) this.setData({ hearts: [] })
    },
  },
  methods: {
    refreshLook() {
      const look = readLook()
      const pageStyle = pageStyleFrom(look)
      const hasBg = !!look.bgPath
      if (this.data.pageStyle === pageStyle && this.data.hasBg === hasBg) return
      this.setData({ pageStyle, hasBg })
    },
    onSplashDone() {
      this._splashPlaying = false
      this.setData({ splashOn: false })
      if (typeof this.afterSplashGate === 'function') this.afterSplashGate()
    },
    onCharmSwallow() {},
    onCharmStart(event) {
      const point = pointOf(event)
      if (!point.x && !point.y) return
      this._heartX = point.x
      this._heartY = point.y
    },
    onCharmTap(event) {
      if (blocked(event)) return
      const point = pointOf(event)
    const x = this._heartX || point.x || 0
    const y = this._heartY || point.y || 0
    this.addHeart(x, y)
  },
  onCharmHold(event) {
    if (blocked(event)) return
    const point = pointOf(event)
    const x = this._heartX || point.x || 0
    const y = this._heartY || point.y || 0
      this.addHeart(x, y)
      this.stopHearts()
      this._heartTimer = setInterval(() => {
        const drift = (Math.random() - 0.5) * 28
        this.addHeart(x + drift, y)
      }, 160)
    },
    onCharmEnd() {
      this.stopHearts()
    },
    stopHearts() {
      if (this._heartTimer) {
        clearInterval(this._heartTimer)
        this._heartTimer = null
      }
    },
    addHeart(x, y) {
      heartSeq += 1
      const id = heartSeq
      const hearts = (this.data.hearts || []).concat([{
        id,
        x,
        y,
        spin: Math.round((Math.random() - 0.5) * 24),
      }])
      this.setData({ hearts: hearts.slice(-24) })
      setTimeout(() => {
        if (this._left) return
        this.setData({
          hearts: (this.data.hearts || []).filter((item) => item.id !== id),
        })
      }, 900)
    },
  },
})
