const store = require('../../services/store')
const charm = require('../../behaviors/charm')
const { ensureSession, requireSession } = require('../../utils/session')
const { downloadToTemp, toast, errorText, statusBarHeight, normalizeStill, saveToAlbum } = require('../../utils/media')
const { uploadStamp } = require('../../utils/date')

Page({
  behaviors: [charm],
  data: {
    statusBarHeight: 20,
    single: false,
    autoplay: false,
    progressOn: false,
    index: 0,
    photos: [],
    trip: null,
    navTitle: '',
    canAutoplay: false,
    failed: false,
    failText: '',
    sheet: false,
    liveOn: false,
    liveSrc: '',
    zoomScale: 1,
    panX: 0,
    panY: 0,
    zoomed: false,
    zoomWidth: '375px',
    zoomHeight: '700px',
    uploadedText: '',
    actions: [
      { id: 'caption', text: '修改简介' },
      { id: 'delete', text: '删除这张照片' },
    ],
  },
  onLoad(options) {
    this.options = options || {}
    if (this.options.from === 'share') ensureSession()
    if (!requireSession()) return
    this.loaded = {}
    this.skipShow = true
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    this._zoomW = info.windowWidth || 375
    this._zoomH = info.windowHeight || 700
    this._scale = 1
    this._panX = 0
    this._panY = 0
    this.setData({
      statusBarHeight: statusBarHeight(),
      zoomWidth: this._zoomW + 'px',
      zoomHeight: this._zoomH + 'px',
    })
    this.load()
  },
  onShow() {
    wx.setNavigationBarColor({ frontColor: '#ffffff', backgroundColor: '#0e0e0c' })
    wx.showShareMenu({ menus: ['shareAppMessage'] })
    if (this.skipShow) {
      this.skipShow = false
      return
    }
    this.reload()
  },
  onHide() {
    this.stopTimer()
    wx.setNavigationBarColor({ frontColor: '#000000', backgroundColor: '#f7f3ec' })
  },
  onUnload() {
    this.left = true
    this.stopTimer()
  },
  viewState(data) {
    const photos = data.photos || []
    const index = data.index || 0
    return {
      navTitle: data.single ? '1 / 1' : ((index + 1) + ' / ' + photos.length),
      canAutoplay: !data.single && photos.length > 1,
      uploadedText: (photos[index] && photos[index].uploadedText) || '',
    }
  },
  patch(partial) {
    const next = Object.assign({}, this.data, partial)
    this.setData(Object.assign({}, partial, this.viewState(next)))
  },
  mapPhotos(photos, index) {
    const current = index || 0
    return (photos || []).map((photo, i) => {
      const video = photo.kind === 'video'
      const displaySrc = photo.posterFileId || (video ? '' : photo.fileId)
      const active = Math.abs(i - current) <= 1
      return {
        _id: photo._id,
        fileId: photo.fileId,
        displaySrc,
        liveSrc: photo.liveFileId || '',
        caption: photo.caption || '',
        uploadedText: uploadStamp(photo),
        kind: video ? 'video' : 'image',
        active,
        src: active ? displaySrc : '',
        videoSrc: active && i === current && video ? photo.fileId : '',
        failed: false,
      }
    })
  },
  armAt(index) {
    const data = { index }
    ;(this.data.photos || []).forEach((photo, i) => {
      const active = Math.abs(i - index) <= 1
      const src = active ? (photo.displaySrc || '') : ''
      const videoSrc = active && i === index && photo.kind === 'video' ? photo.fileId : ''
      if (photo.src !== src) data['photos[' + i + '].src'] = src
      if (photo.videoSrc !== videoSrc) data['photos[' + i + '].videoSrc'] = videoSrc
      if (photo.active !== active) data['photos[' + i + '].active'] = active
    })
    this.setData(data)
  },
  async load() {
    try {
      if (this.options.photoId && this.options.from === 'share') {
        const result = await store.getPhoto(this.options.photoId)
        if (!result.found) {
          wx.redirectTo({ url: '/pages/missing/missing?type=photo' })
          return
        }
        this.patch({
          single: true,
          autoplay: false,
          progressOn: false,
          index: 0,
          photos: this.mapPhotos([result.found.photo]),
          trip: result.found.trip,
          failed: false,
        })
        this.prepareShare(0)
        return
      }
      const result = await store.getTrip(this.options.tripId)
      if (!result.detail) {
        wx.redirectTo({ url: '/pages/missing/missing?type=trip' })
        return
      }
      let index = Number(this.options.index || 0)
      if (!result.detail.photos.length) index = 0
      else if (index < 0 || index >= result.detail.photos.length) index = 0
      const photos = this.mapPhotos(result.detail.photos, index)
      if (!photos.length) {
        toast('还没有照片')
        wx.navigateBack()
        return
      }
      if (index < 0 || index >= photos.length) index = 0
      const autoplay = this.options.autoplay === '1' && photos.length > 1
      this.patch({
        single: false,
        autoplay,
        progressOn: false,
        index,
        photos,
        trip: result.detail.trip,
        failed: false,
      })
      this.prepareShare(index)
      if (autoplay) this.armIfReady(index)
    } catch (error) {
      this.setData({ failed: true, failText: errorText(error, '没有加载出来') })
    }
  },
  async reload() {
    try {
      await this.reloadInner()
    } catch (error) {
      if (!this.data.photos.length) {
        this.setData({ failed: true, failText: errorText(error, '没有加载出来') })
      }
    }
  },
  async reloadInner() {
    if (this.data.single && this.options.photoId) {
      const result = await store.getPhoto(this.options.photoId)
      if (!result.found) {
        wx.redirectTo({ url: '/pages/missing/missing?type=photo' })
        return
      }
      this.patch({
        photos: this.mapPhotos([result.found.photo]),
        trip: result.found.trip,
        index: 0,
      })
      return
    }
    if (!this.options.tripId) return
    const result = await store.getTrip(this.options.tripId)
    if (!result.detail) {
      wx.redirectTo({ url: '/pages/missing/missing?type=trip' })
      return
    }
    let index = this.data.index
    const count = (result.detail.photos || []).length
    if (index >= count) index = Math.max(0, count - 1)
    const photos = this.mapPhotos(result.detail.photos, index)
    if (!photos.length) {
      wx.navigateBack()
      return
    }
    this.loaded = {}
    this.stopTimer()
    this.patch({
      photos,
      trip: result.detail.trip,
      index,
      autoplay: false,
      progressOn: false,
    })
    this.prepareShare(index)
  },
  async prepareShare(index) {
    const photo = this.data.photos[index]
    if (!photo) return
    try {
      this.shareImage = await downloadToTemp(photo.kind === 'video' ? (photo.displaySrc || photo.src) : photo.fileId)
    } catch (error) {
      this.shareImage = ''
    }
  },
  onShareAppMessage() {
    const photo = this.data.photos[this.data.index]
    const trip = this.data.trip
    if (!photo) return { title: '我们的旅途', path: '/pages/catalog/catalog' }
    return {
      title: photo.caption || (trip && trip.title) || '我们的旅途',
      path: '/pages/viewer/viewer?photoId=' + photo._id + '&from=share',
      imageUrl: this.shareImage || '',
    }
  },
  onImgLoad(event) {
    const index = Number(event.currentTarget.dataset.index)
    this.loaded[index] = true
    const width = event.detail.width
    const height = event.detail.height
    if (width && height) this.placeCaption(index, width, height)
    if (this.data.autoplay && index === this.data.index) this.startTimer()
  },
  placeCaption(index, naturalW, naturalH) {
    const apply = (rect) => {
      if (!rect || !rect.width || !rect.height || !naturalW || !naturalH) return
      const scale = Math.min(rect.width / naturalW, rect.height / naturalH)
      const drawnW = naturalW * scale
      const drawnH = naturalH * scale
      const left = (rect.width - drawnW) / 2 + 10
      const gapBelow = (rect.height - drawnH) / 2
      const bottom = Math.max(gapBelow + 10, 96)
      this.setData({
        ['photos[' + index + '].capLeft']: Math.round(left),
        ['photos[' + index + '].capBottom']: Math.round(bottom),
      })
    }
    if (this._frameRect) {
      apply(this._frameRect)
      return
    }
    wx.createSelectorQuery().in(this).select('.frame').boundingClientRect((rect) => {
      if (rect) this._frameRect = rect
      apply(rect)
    }).exec()
  },
  async onImgError(event) {
    const index = Number(event.currentTarget.dataset.index)
    const photo = this.data.photos[index]
    if (!photo || photo.repairing || photo.repaired || photo.kind === 'video') {
      this.loaded[index] = true
      this.setData({ ['photos[' + index + '].failed']: true })
      if (this.data.autoplay && index === this.data.index) this.startTimer()
      return
    }
    this.setData({ ['photos[' + index + '].repairing']: true, ['photos[' + index + '].failed']: false })
    try {
      const next = await normalizeStill(photo.fileId)
      if (!next || next === photo.fileId) {
        this.loaded[index] = true
        this.setData({ ['photos[' + index + '].failed']: true, ['photos[' + index + '].repaired']: true })
        if (this.data.autoplay && index === this.data.index) this.startTimer()
        return
      }
      const saved = await store.updatePhoto(photo._id, {
        caption: photo.caption || '',
        posterPath: next,
      })
      this.loaded[index] = false
      this.setData({
        ['photos[' + index + '].displaySrc']: saved.posterFileId || photo.displaySrc || '',
        ['photos[' + index + '].src']: saved.posterFileId || photo.displaySrc || photo.src,
        ['photos[' + index + '].failed']: false,
        ['photos[' + index + '].repairing']: false,
        ['photos[' + index + '].repaired']: true,
      })
    } catch (error) {
      this.loaded[index] = true
      this.setData({ ['photos[' + index + '].failed']: true, ['photos[' + index + '].repaired']: true })
      if (this.data.autoplay && index === this.data.index) this.startTimer()
    }
  },
  retry(event) {
    const index = Number(event.currentTarget.dataset.index)
    const fileId = this.data.photos[index].fileId
    this.loaded[index] = false
    this.setData({
      ['photos[' + index + '].failed']: false,
      ['photos[' + index + '].src']: '',
    })
    setTimeout(() => {
      this.setData({ ['photos[' + index + '].src']: fileId })
    }, 40)
  },
  startTimer() {
    this.stopTimer()
    if (!this.data.autoplay || this.left) return
    const current = this.data.photos[this.data.index]
    if (current && current.kind === 'video') return
    this.setData({ progressOn: false })
    this.kick = setTimeout(() => {
      if (this.data.autoplay && !this.left) this.setData({ progressOn: true })
    }, 30)
    this.timer = setTimeout(() => this.advance(), 2000)
  },
  stopTimer() {
    if (this.timer) clearTimeout(this.timer)
    if (this.kick) clearTimeout(this.kick)
    this.timer = null
    this.kick = null
  },
  armIfReady(index) {
    if (this.loaded[index]) this.startTimer()
  },
  advance() {
    if (!this.data.autoplay || this.left) return
    const next = this.data.index + 1
    if (next >= this.data.photos.length) {
      this.patch({ autoplay: false, progressOn: false })
      return
    }
    this.armAt(next)
    this.patch({ progressOn: false })
    this.prepareShare(next)
    if (this.loaded[next]) this.startTimer()
  },
  onVideoEnd() {
    if (this.data.autoplay) this.advance()
  },
  onSwipe(event) {
    if (event.detail.source !== 'touch') return
    this.stopLive()
    try { wx.createVideoContext('trip-video', this).stop() } catch (error) {}
    this.stopTimer()
    this.resetZoom()
    const index = event.detail.current
    this.armAt(index)
    this.patch({ autoplay: false, progressOn: false })
    this.prepareShare(index)
  },
  distanceOf(a, b) {
    const dx = a.clientX - b.clientX
    const dy = a.clientY - b.clientY
    return Math.sqrt(dx * dx + dy * dy) || 1
  },
  applyView(scale, panX, panY) {
    const next = Math.max(1, Math.min(4, scale || 1))
    const w = this._zoomW || 375
    const h = this._zoomH || 700
    const limitX = Math.max(0, (w * (next - 1)) / 2)
    const limitY = Math.max(0, (h * (next - 1)) / 2)
    const x = next <= 1.01 ? 0 : Math.max(-limitX, Math.min(limitX, panX || 0))
    const y = next <= 1.01 ? 0 : Math.max(-limitY, Math.min(limitY, panY || 0))
    this._scale = next <= 1.01 ? 1 : next
    this._panX = x
    this._panY = y
    this.setData({
      zoomScale: this._scale,
      panX: x,
      panY: y,
      zoomed: this._scale > 1.05,
    })
  },
  onZoomStart(event) {
    const touches = event.touches || []
    if (touches.length >= 2) {
      this._pinch = {
        dist: this.distanceOf(touches[0], touches[1]),
        scale: this._scale || 1,
        panX: this._panX || 0,
        panY: this._panY || 0,
        cx: (touches[0].clientX + touches[1].clientX) / 2,
        cy: (touches[0].clientY + touches[1].clientY) / 2,
      }
      this._drag = null
      this._swipe = null
      this._pinching = true
      if (typeof this.stopHearts === 'function') this.stopHearts()
      return
    }
    const touch = touches[0]
    if (!touch) return
    this._lastX = touch.clientX
    this._lastY = touch.clientY
    if ((this._scale || 1) > 1.05) {
      this._drag = {
        x: touch.clientX,
        y: touch.clientY,
        panX: this._panX || 0,
        panY: this._panY || 0,
      }
      this._swipe = null
      return
    }
    this._swipe = { x: touch.clientX, y: touch.clientY }
    this._drag = null
    if (typeof this.onCharmStart === 'function') this.onCharmStart(event)
  },
  onZoomMove(event) {
    const touches = event.touches || []
    if (touches.length >= 2 && this._pinch) {
      const next = this._pinch.scale * (this.distanceOf(touches[0], touches[1]) / this._pinch.dist)
      const scale = Math.max(1, Math.min(4, next))
      const ratio = scale / (this._pinch.scale || 1)
      const ox = this._pinch.cx - (this._zoomW || 375) / 2
      const oy = this._pinch.cy - (this._zoomH || 700) / 2
      const panX = ox - (ox - this._pinch.panX) * ratio
      const panY = oy - (oy - this._pinch.panY) * ratio
      this.applyView(scale, panX, panY)
      return
    }
    const touch = touches[0]
    if (!touch) return
    this._lastX = touch.clientX
    this._lastY = touch.clientY
    if (!this._drag) return
    this.applyView(
      this._scale || 1,
      this._drag.panX + touch.clientX - this._drag.x,
      this._drag.panY + touch.clientY - this._drag.y
    )
  },
  onZoomEnd(event) {
    if (event.touches && event.touches.length) {
      if (event.touches.length === 1 && (this._scale || 1) > 1.05) {
        const touch = event.touches[0]
        this._drag = {
          x: touch.clientX,
          y: touch.clientY,
          panX: this._panX || 0,
          panY: this._panY || 0,
        }
        this._pinch = null
      }
      return
    }
    const swiped = !this._pinching && this._swipe && (this._scale || 1) <= 1.05
    const dx = swiped ? (this._lastX || this._swipe.x) - this._swipe.x : 0
    const dy = swiped ? (this._lastY || this._swipe.y) - this._swipe.y : 0
    this._pinching = false
    this._drag = null
    this._pinch = null
    this._swipe = null
    if (swiped && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      this.stepPhoto(dx < 0 ? 1 : -1)
      return
    }
    if ((this._scale || 1) <= 1.05) this.applyView(1, 0, 0)
    this.stopLive()
    if (typeof this.onCharmEnd === 'function') this.onCharmEnd(event)
  },
  stepPhoto(delta) {
    const next = this.data.index + delta
    if (next < 0 || next >= this.data.photos.length) return
    this.stopLive()
    try { wx.createVideoContext('trip-video', this).stop() } catch (error) {}
    this.stopTimer()
    this.resetZoom()
    this.armAt(next)
    this.patch({ autoplay: false, progressOn: false })
    this.prepareShare(next)
  },
  onPhotoTap(event) {
    const now = Date.now()
    if (this._pinching) return
    if (now - (this._tapAt || 0) < 280) {
      this._tapAt = 0
      this.toggleZoom()
      return
    }
    this._tapAt = now
    if (typeof this.onCharmTap === 'function') this.onCharmTap(event)
  },
  toggleZoom() {
    const next = (this._scale || 1) > 1.05 ? 1 : 2.5
    this.applyView(next, next === 1 ? 0 : (this._panX || 0), next === 1 ? 0 : (this._panY || 0))
  },
  resetZoom() {
    this._pinching = false
    this._drag = null
    this._pinch = null
    this.applyView(1, 0, 0)
  },
  onFrameHold(event) {
    if ((event.touches && event.touches.length >= 2) || this.data.zoomed || this._pinching) return
    const photo = this.data.photos[this.data.index]
    if (photo && photo.liveSrc) {
      this.setData({ liveOn: true, liveSrc: photo.liveSrc })
      return
    }
    if (typeof this.onCharmHold === 'function') this.onCharmHold(event)
  },
  onFrameEnd(event) {
    if (event.touches && event.touches.length) return
    this._pinching = false
    if ((this._scale || 1) <= 1.05 && this.data.zoomed) this.setData({ zoomed: false })
    this.stopLive()
    if (typeof this.onCharmEnd === 'function') this.onCharmEnd(event)
  },
  stopLive() {
    if (!this.data.liveOn && !this.data.liveSrc) return
    try {
      wx.createVideoContext('live-video', this).stop()
    } catch (error) {}
    if (this.data.liveOn) this.setData({ liveOn: false })
  },
  onAutoplay() {
    if (this.data.photos.length < 2) return
    this.patch({ autoplay: true })
    this.armIfReady(this.data.index)
  },
  onPause() {
    this.stopTimer()
    this.patch({ autoplay: false, progressOn: false })
  },
  async onSave() {
    const photo = this.data.photos[this.data.index]
    if (!photo || !photo.fileId) {
      toast('这张还不能保存')
      return
    }
    wx.showLoading({ title: '正在保存', mask: true })
    try {
      await saveToAlbum([photo])
      wx.hideLoading()
      toast('已保存到相册')
    } catch (error) {
      wx.hideLoading()
      toast(errorText(error, '没有保存到相册'))
    }
  },
  onManage() {
    this.setData({ sheet: true })
  },
  onSheetCancel() {
    this.setData({ sheet: false })
  },
  onSheetPick(event) {
    this.setData({ sheet: false })
    const photo = this.data.photos[this.data.index]
    if (!photo) return
    if (event.detail.id === 'caption') {
      wx.navigateTo({ url: '/pages/photo-form/photo-form?photoId=' + photo._id })
      return
    }
    if (event.detail.id === 'delete') this.confirmDelete(photo)
  },
  confirmDelete(photo) {
    wx.showModal({
      title: '删除这张照片？',
      content: '删除后不能恢复。',
      confirmText: '删除',
      confirmColor: '#a33b32',
      success: (res) => {
        if (res.confirm) this.removePhoto(photo)
      },
    })
  },
  async removePhoto(photo) {
    try {
      wx.showLoading({ title: '正在删除', mask: true })
      const result = await store.deletePhoto(photo._id)
      wx.hideLoading()
      const pages = getCurrentPages()
      if (pages.length > 1) wx.navigateBack()
      else wx.redirectTo({ url: '/pages/trip/trip?id=' + result.tripId })
    } catch (error) {
      wx.hideLoading()
      toast(errorText(error, '没有删除成功'))
    }
  },
  retryLoad() {
    this.setData({ failed: false })
    this.load()
  },
})
