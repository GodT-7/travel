const store = require('../../services/store')
const charm = require('../../behaviors/charm')
const { ensureSession, requireSession, currentUser } = require('../../utils/session')
const { isAdmin } = require('../../utils/perm')
const { formatRange } = require('../../utils/date')
const { prepareCoverImage, toast, errorText, normalizeStill, saveToAlbum } = require('../../utils/media')
const { initialLoadCount, loadEnd } = require('../../utils/window')

function placeTitle(trip) {
  if (!trip) return '旅程'
  const location = String(trip.location || '').trim()
  if (location) return location
  return trip.title || '旅程'
}

const LAYOUTS = [
  { id: 'full', name: '大图' },
  { id: 'small', name: '小图' },
  { id: 'quad', name: '四图' },
]

function layoutState(id) {
  const found = LAYOUTS.filter((item) => item.id === id)[0] || LAYOUTS[0]
  return { layout: found.id, layoutName: found.name }
}

function accessText(photo) {
  return photo && photo.access === 'hidden' ? '设为普通' : '设为隐藏'
}

function pointOf(event) {
  const touch = (event.touches && event.touches[0])
    || (event.changedTouches && event.changedTouches[0])
    || {}
  return { x: touch.clientX || 0, y: touch.clientY || 0 }
}

Page({
  behaviors: [charm],
  data: {
    trip: null,
    photos: [],
    dateText: '',
    navTitle: '旅程',
    fromCache: false,
    failed: false,
    failText: '',
    layout: 'full',
    layoutName: '大图',
    dragging: false,
    dragX: 0,
    dragY: 0,
    dragSrc: '',
    dropZone: '',
    dragHasCaption: false,
    dragAccessText: '设为隐藏',
    dragIndex: -1,
    admin: false,
    selecting: false,
    pickedCount: 0,
  },
  onLoad(options) {
    this.id = options.id || ''
    this.from = options.from || ''
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    this._windowWidth = info.windowWidth || 375
    this._windowHeight = info.windowHeight || 700
    this.setData(layoutState(wx.getStorageSync('trip_photo_layout')))
    if (this.from === 'share') ensureSession()
    if (!requireSession()) return
    this.skipShow = true
    this.releaseOtherJourneys()
    this.load()
  },
  releaseOtherJourneys() {
    const pages = getCurrentPages()
    pages.forEach((page) => {
      if (!page || page === this) return
      if (typeof page.dropCovers === 'function') page.dropCovers()
      if (typeof page.dropPhotos === 'function') page.dropPhotos()
      if (typeof page.dropImage === 'function') page.dropImage()
    })
  },
  dropPhotos() {
    clearTimeout(this._winTimer)
    this._windowKey = ''
    this._seenEnd = -1
    if (!this.data.photos || !this.data.photos.length) return
    this.setData({
      photos: this.data.photos.map((photo) => Object.assign({}, photo, { src: '' })),
    })
  },
  cycleLayout() {
    const index = LAYOUTS.findIndex((item) => item.id === this.data.layout)
    const next = LAYOUTS[(index + 1) % LAYOUTS.length]
    wx.setStorageSync('trip_photo_layout', next.id)
    this.setData(layoutState(next.id), () => this.seedWindow())
  },
  seedWindow() {
    const total = (this.data.photos || []).length
    const count = Math.min(
      initialLoadCount(this.data.layout, this._windowHeight, this._windowWidth),
      total
    )
    this._seenEnd = count - 1
    this._windowKey = this._seenEnd + ':' + this._seenEnd
    const photos = (this.data.photos || []).map((photo, index) => Object.assign({}, photo, {
      src: index <= this._seenEnd ? (photo.displaySrc || '') : '',
    }))
    this.setData({ photos }, () => this.scheduleWindow())
  },
  scheduleWindow() {
    if (this.data.dragging) return
    clearTimeout(this._winTimer)
    this._winTimer = setTimeout(() => this.measureWindow(), 80)
  },
  onPageScroll() {
    this.scheduleWindow()
  },
  measureWindow() {
    if (this.data.dragging) return
    const height = this._windowHeight || 700
    wx.createSelectorQuery().in(this).selectAll('.cell').fields({ rect: true, dataset: true }).exec((res) => {
      const rects = ((res && res[0]) || []).map((item) => {
        const data = item.dataset || {}
        const index = Number(data.index)
        const id = data.id || (this.data.photos[index] && this.data.photos[index]._id)
        return { id, index, top: item.top, bottom: item.bottom }
      }).filter((item) => item.id && item.index >= 0)
      let visibleEnd = -1
      rects.forEach((item) => {
        if (item.top < height) visibleEnd = Math.max(visibleEnd, item.index)
      })
      if (visibleEnd < 0) return
      const range = loadEnd(visibleEnd, this._seenEnd == null ? -1 : this._seenEnd, this.data.layout, this.data.photos.length)
      this._seenEnd = range.seen
      const key = range.seen + ':' + range.end
      if (key === this._windowKey) return
      this._windowKey = key
      let changed = false
      const photos = this.data.photos.map((photo, index) => {
        const src = index <= range.end ? (photo.displaySrc || '') : ''
        if (src === (photo.src || '')) return photo
        changed = true
        return Object.assign({}, photo, { src })
      })
      if (changed) this.setData({ photos })
    })
  },
  onHide() {
    clearTimeout(this._winTimer)
  },
  onShow() {
    wx.showShareMenu({ menus: ['shareAppMessage'] })
    if (this.skipShow) {
      this.skipShow = false
      return
    }
    if (this.id) this.load()
  },
  async load() {
    try {
      await store.refreshRole()
      const result = await store.getTrip(this.id)
      if (!result.detail) {
        wx.redirectTo({ url: '/pages/missing/missing?type=trip' })
        return
      }
      const trip = result.detail.trip
      const previous = {}
      ;(this.data.photos || []).forEach((photo) => {
        if (photo && photo._id && photo.src) previous[photo._id] = photo
      })
      const photos = result.detail.photos.map((photo) => {
        const video = photo.kind === 'video'
        const displaySrc = photo.posterFileId || (video ? '' : photo.fileId)
        const prev = previous[photo._id]
        const keepSrc = prev && prev.displaySrc === displaySrc && prev.src
        return {
          _id: photo._id,
          fileId: photo.fileId,
          caption: photo.caption || '',
          access: photo.access === 'hidden' ? 'hidden' : 'normal',
          liveFileId: photo.liveFileId || '',
          kind: video ? 'video' : 'image',
          displaySrc,
          src: keepSrc ? prev.src : '',
          videoSrc: video ? photo.fileId : '',
          failed: keepSrc ? !!prev.failed : false,
        }
      })
      const prevList = this.data.photos || []
      const kept = Object.keys(previous).length > 0
      const same = kept && prevList.length === photos.length && photos.every((photo, index) => {
        const prev = prevList[index]
        return prev
          && prev._id === photo._id
          && prev.displaySrc === photo.displaySrc
          && (prev.src || '') === (photo.src || '')
          && (prev.caption || '') === (photo.caption || '')
          && prev.access === photo.access
          && prev.kind === photo.kind
      })
      const patch = {
        trip,
        dateText: formatRange(trip.startDate, trip.endDate),
        navTitle: placeTitle(trip),
        fromCache: !!result.fromCache,
        failed: false,
        admin: isAdmin(currentUser()),
        selecting: false,
        pickedCount: 0,
      }
      if (!same) patch.photos = photos
      this.setData(patch)
      if (!kept) this.seedWindow()
      else if (!same) this.scheduleWindow()
      this.prepareShare()
    } catch (error) {
      if (!this.data.trip) {
        this.setData({ failed: true, failText: errorText(error, '没有加载出来') })
      } else {
        this.setData({ fromCache: true })
      }
    }
  },
  async prepareShare() {
    try {
      this.shareImage = await prepareCoverImage(this, this.data.trip)
    } catch (error) {
      this.shareImage = ''
    }
  },
  onShareAppMessage() {
    const trip = this.data.trip
    if (!trip) return { title: '我们的旅途', path: '/pages/catalog/catalog' }
    const path = trip.listCoverFileId
      ? '/pages/cover/cover?id=' + trip._id + '&from=share'
      : '/pages/trip/trip?id=' + trip._id + '&from=share'
    return {
      title: trip.title,
      path,
      imageUrl: this.shareImage || '',
    }
  },
  edit() {
    wx.navigateTo({ url: '/pages/trip-form/trip-form?id=' + this.id })
  },
  upload() {
    wx.navigateTo({ url: '/pages/photo-form/photo-form?tripId=' + this.id })
  },
  browse() {
    if (!this.data.photos.length) {
      toast('还没有照片')
      return
    }
    wx.navigateTo({ url: '/pages/viewer/viewer?tripId=' + this.id + '&index=0' })
  },
  autoplay() {
    if (!this.data.photos.length) {
      toast('还没有照片')
      return
    }
    if (this.data.photos.length < 2) {
      toast('至少两张照片才能自动播放')
      return
    }
    wx.navigateTo({ url: '/pages/viewer/viewer?tripId=' + this.id + '&index=0&autoplay=1' })
  },
  openPhoto(event) {
    if (this._suppressTap || this._dragging) return
    if (this.data.selecting) {
      this.togglePick(event)
      return
    }
    const index = event.currentTarget.dataset.index
    wx.navigateTo({ url: '/pages/viewer/viewer?tripId=' + this.id + '&index=' + index })
  },
  toggleSelect() {
    if (!this.data.photos.length) {
      toast('还没有照片')
      return
    }
    if (!this.data.selecting) {
      this.setData({ selecting: true, pickedCount: 0 })
      return
    }
    const photos = this.data.photos.map((item) => Object.assign({}, item, { picked: false }))
    this.setData({ selecting: false, photos, pickedCount: 0 })
  },
  togglePick(event) {
    const index = Number(event.currentTarget.dataset.index)
    const photos = this.data.photos.slice()
    const photo = photos[index]
    if (!photo) return
    photos[index] = Object.assign({}, photo, { picked: !photo.picked })
    const pickedCount = photos.filter((item) => item.picked).length
    this.setData({ photos, pickedCount })
  },
  pickedPhotos() {
    return this.data.photos.filter((item) => item.picked)
  },
  async runBatch(title, worker) {
    const picked = this.pickedPhotos()
    if (!picked.length) {
      toast('先点选要处理的照片')
      return
    }
    wx.showLoading({ title, mask: true })
    let lastError = null
    let failed = 0
    for (let i = 0; i < picked.length; i += 1) {
      try {
        await worker(picked[i])
      } catch (error) {
        failed += 1
        lastError = error
      }
    }
    wx.hideLoading()
    this.setData({ selecting: false, pickedCount: 0 })
    if (failed) toast(errorText(lastError, '有几张没有完成'))
    this.load()
  },
  batchDelete() {
    const picked = this.pickedPhotos()
    if (!picked.length) {
      toast('先点选要处理的照片')
      return
    }
    wx.showModal({
      title: '删除选中的 ' + picked.length + ' 张？',
      content: '删除后不能恢复。',
      confirmText: '删除',
      confirmColor: '#a33b32',
      success: (res) => {
        if (!res.confirm) return
        this.runBatch('正在删除', (photo) => store.deletePhoto(photo._id))
      },
    })
  },
  batchCaption() {
    const picked = this.pickedPhotos()
    if (!picked.length) {
      toast('先点选要处理的照片')
      return
    }
    wx.showModal({
      title: '同一条简介',
      editable: true,
      placeholderText: '写给这些照片。留空就是去掉简介',
      confirmText: '保存',
      success: (res) => {
        if (!res.confirm) return
        const caption = res.content || ''
        this.runBatch('正在保存', (photo) => store.updatePhoto(photo._id, { caption }))
      },
    })
  },
  async batchDownload() {
    const picked = this.pickedPhotos()
    if (!picked.length) {
      toast('先点选要保存的照片')
      return
    }
    wx.showLoading({ title: '正在保存', mask: true })
    try {
      await saveToAlbum(picked)
      wx.hideLoading()
      toast(picked.length > 1 ? '已保存 ' + picked.length + ' 张到相册' : '已保存到相册')
    } catch (error) {
      wx.hideLoading()
      toast(errorText(error, '没有保存到相册'))
    }
  },
  batchAccess() {
    if (!this.data.admin) return
    const picked = this.pickedPhotos()
    if (!picked.length) {
      toast('先点选要处理的照片')
      return
    }
    wx.showActionSheet({
      itemList: ['设为隐藏', '设为普通'],
      success: (res) => {
        const access = res.tapIndex === 0 ? 'hidden' : 'normal'
        this.runBatch('正在设置', (photo) => store.setPhotoAccess(photo._id, access))
      },
    })
  },
  onPhotoStart(event) {
    const point = pointOf(event)
    this._press = {
      x: point.x,
      y: point.y,
      index: Number(event.currentTarget.dataset.index),
    }
  },
  onPhotoHold(event) {
    if (this.data.selecting) return
    const index = Number(event.currentTarget.dataset.index)
    const photo = this.data.photos[index]
    if (!photo || photo.failed) return
    if (!photo.displaySrc && photo.kind !== 'video') return
    const point = pointOf(event)
    this._dragging = true
    this._suppressTap = true
    this._dragIndex = index
    this._orderDirty = false
    this._snapshot = this.data.photos.slice()
    this.setData({
      dragging: true,
      dragIndex: index,
      dragX: (this._press && this._press.x) || point.x || 0,
      dragY: (this._press && this._press.y) || point.y || 0,
      dragSrc: photo.displaySrc || photo.src,
      dropZone: '',
      dragHasCaption: !!photo.caption,
      dragAccessText: accessText(photo),
    })
    this.measureCells()
  },
  measureCells() {
    return new Promise((resolve) => {
      wx.createSelectorQuery().in(this).selectAll('.cell').boundingClientRect((rects) => {
        this._rects = rects || []
        resolve(this._rects)
      }).exec()
    })
  },
  hitIndex(x, y) {
    const rects = this._rects || []
    let best = -1
    let bestDist = Infinity
    for (let i = 0; i < rects.length; i += 1) {
      const rect = rects[i]
      if (!rect || !rect.width) continue
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return i
      const dx = x - (rect.left + rect.width / 2)
      const dy = y - (rect.top + rect.height / 2)
      const dist = Math.abs(dy) + Math.abs(dx) * 0.35
      if (dist < bestDist) {
        bestDist = dist
        best = i
      }
    }
    return best
  },
  onPhotoMove(event) {
    if (!this._dragging) return
    const point = pointOf(event)
    if (!point.x && !point.y) return
    const dropZone = this.zoneAt(point.x, point.y)
    if (dropZone || this._measuring) {
      const patch = { dragX: point.x, dragY: point.y }
      if (dropZone !== this.data.dropZone) patch.dropZone = dropZone
      this.setData(patch)
      return
    }
    const index = this.hitIndex(point.x, point.y)
    if (index < 0 || index === this._dragIndex) {
      const patch = { dragX: point.x, dragY: point.y }
      if (this.data.dropZone) patch.dropZone = ''
      this.setData(patch)
      return
    }
    const photos = this.data.photos.slice()
    const moved = photos.splice(this._dragIndex, 1)[0]
    photos.splice(index, 0, moved)
    this._dragIndex = index
    this._orderDirty = true
    this._measuring = true
    this.setData({
      photos,
      dragIndex: index,
      dragX: point.x,
      dragY: point.y,
      dropZone: '',
      dragHasCaption: !!(moved && moved.caption),
      dragAccessText: accessText(moved),
    }, () => {
      this.measureCells().then(() => { this._measuring = false })
    })
  },
  sameOrder(left, right) {
    if (!left || !right || left.length !== right.length) return false
    for (let i = 0; i < left.length; i += 1) {
      if (left[i]._id !== right[i]._id) return false
    }
    return true
  },
  onPhotoEnd() {
    if (!this._dragging) return
    const zone = this.data.dropZone
    const photo = this.data.photos[this._dragIndex]
    const dirty = this._orderDirty && !this.sameOrder(this.data.photos, this._snapshot)
    this._dragging = false
    this._measuring = false
    this.setData({ dragging: false, dropZone: '', dragSrc: '', dragIndex: -1 })
    setTimeout(() => {
      this._suppressTap = false
    }, 350)
    if (zone === 'delete' || zone === 'caption' || zone === 'access') {
      if (dirty && this._snapshot) this.setData({ photos: this._snapshot })
      if (!photo) return
      if (zone === 'delete') this.confirmDelete(photo)
      if (zone === 'caption') {
        wx.navigateTo({ url: '/pages/photo-form/photo-form?photoId=' + photo._id })
      }
      if (zone === 'access') this.toggleAccess(photo)
      return
    }
    if (dirty) this.saveOrder()
  },
  async saveOrder() {
    const ids = this.data.photos.map((item) => item._id)
    try {
      await store.reorderPhotos(this.id, ids)
    } catch (error) {
      toast(errorText(error, '没有调整成功，请再试一次'))
      this.load()
    }
  },
  zoneAt(x, y) {
    const height = this._windowHeight || 700
    const width = this._windowWidth || 375
    if (y < height - 150) return ''
    if (!this.data.admin) return x < width / 2 ? 'delete' : 'caption'
    const third = width / 3
    if (x < third) return 'delete'
    if (x < third * 2) return 'caption'
    return 'access'
  },
  async toggleAccess(photo) {
    if (!photo || !this.data.admin) return
    const access = photo.access === 'hidden' ? 'normal' : 'hidden'
    try {
      await store.setPhotoAccess(photo._id, access)
      this.load()
    } catch (error) {
      toast(errorText(error, '没有改成'))
    }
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
      await store.deletePhoto(photo._id)
      wx.hideLoading()
      this.load()
    } catch (error) {
      wx.hideLoading()
      toast(errorText(error, '没有删除成功'))
    }
  },
  async onPhotoError(event) {
    const index = Number(event.currentTarget.dataset.index)
    const photo = this.data.photos[index]
    if (!photo || photo.repairing || photo.repaired || photo.kind === 'video') {
      this.setData({ ['photos[' + index + '].failed']: true })
      return
    }
    this.setData({ ['photos[' + index + '].repairing']: true, ['photos[' + index + '].failed']: false })
    try {
      const next = await normalizeStill(photo.fileId)
      if (!next || next === photo.fileId) {
        this.setData({ ['photos[' + index + '].failed']: true, ['photos[' + index + '].repaired']: true })
        return
      }
      const saved = await store.updatePhoto(photo._id, {
        caption: photo.caption || '',
        posterPath: next,
      })
      this.setData({
        ['photos[' + index + '].src']: saved.posterFileId || photo.displaySrc || '',
        ['photos[' + index + '].displaySrc']: saved.posterFileId || photo.displaySrc || '',
        ['photos[' + index + '].failed']: false,
        ['photos[' + index + '].repairing']: false,
        ['photos[' + index + '].repaired']: true,
      })
    } catch (error) {
      this.setData({ ['photos[' + index + '].failed']: true, ['photos[' + index + '].repaired']: true })
    }
  },
  retryPhoto(event) {
    const index = Number(event.currentTarget.dataset.index)
    const fileId = this.data.photos[index].fileId
    this.setData({
      ['photos[' + index + '].failed']: false,
      ['photos[' + index + '].src']: '',
    })
    setTimeout(() => {
      this.setData({ ['photos[' + index + '].src']: fileId })
    }, 40)
  },
  retry() {
    this.load()
  },
})
