const store = require('../../services/store')
const charm = require('../../behaviors/charm')
const { requireSession, currentUser } = require('../../utils/session')
const { isAdmin } = require('../../utils/perm')
const { sectionTrips } = require('../../utils/catalog')
const { formatMeta } = require('../../utils/date')
const { errorText, toast } = require('../../utils/media')
const { pickNear, windowLimit } = require('../../utils/window')

const LAYOUTS = [
  { id: 'poster', name: '大图' },
  { id: 'grid', name: '方块' },
  { id: 'timeline', name: '按年' },
]

function layoutState(id) {
  const found = LAYOUTS.filter((item) => item.id === id)[0] || LAYOUTS[0]
  return { layout: found.id, layoutName: found.name }
}

function placeAnchor(id) {
  return 'place-' + String(id || '').replace(/[^A-Za-z0-9_-]/g, '')
}

function placeOptions(groups) {
  const places = []
  ;(groups || []).forEach((group) => {
    ;(group.trips || []).forEach((trip) => {
      const location = String(trip.location || '').trim()
      if (!location) return
      places.push({
        id: trip._id,
        anchor: placeAnchor(trip._id),
        location,
        title: trip.title || '',
        label: location,
        listCoverFileId: trip.listCoverFileId || '',
      })
    })
  })
  const counts = {}
  places.forEach((item) => {
    counts[item.location] = (counts[item.location] || 0) + 1
  })
  places.forEach((item) => {
    if (counts[item.location] > 1 && item.title) item.label = item.location + ' · ' + item.title
  })
  return places
}

function selectTab() {
  const pages = getCurrentPages()
  const page = pages[pages.length - 1]
  if (page && typeof page.getTabBar === 'function' && page.getTabBar()) {
    page.getTabBar().setData({ selected: 0 })
  }
}

Page({
  behaviors: [charm],
  data: Object.assign({
    loading: true,
    failed: false,
    failText: '',
    fromCache: false,
    groups: [],
    sections: [],
    coverFailed: {},
    places: [],
    placeOpen: false,
    admin: false,
    coverOn: {},
  }, layoutState('poster')),
  onShow() {
    this._holdCovers = false
    selectTab()
    const saved = wx.getStorageSync('catalog_layout')
    if (saved && saved !== this.data.layout) this.setData(layoutState(saved))
    if (!requireSession()) return
    const seen = this.data.sections && this.data.sections.length
    if (seen && this._stamp === store.getCatalogStamp()) return
    this.load(!seen)
  },
  cycleLayout() {
    const index = LAYOUTS.findIndex((item) => item.id === this.data.layout)
    const next = LAYOUTS[(index + 1) % LAYOUTS.length]
    wx.setStorageSync('catalog_layout', next.id)
    this.setData(layoutState(next.id))
  },
  async load(fresh) {
    if (fresh) this.setData({ loading: true, failed: false })
    try {
      await store.refreshRole()
      const result = await store.listCatalog()
      const categories = await store.listCategories()
      const sections = sectionTrips(result.trips, categories).map((section) => ({
        id: section.id,
        name: section.name,
        color: section.color,
        groups: section.groups.map((group) => ({
          key: section.id + '-' + group.year + '-' + ((group.trips[0] && group.trips[0]._id) || group.year),
          year: group.year,
          trips: group.trips.map((trip) => Object.assign({}, trip, {
            meta: formatMeta(trip),
            uploading: false,
            anchor: placeAnchor(trip._id),
            category: section.id,
            color: section.color,
          })),
        })),
      }))
      const groups = []
      sections.forEach((section) => {
        section.groups.forEach((group) => groups.push(group))
      })
      this.setData({
        sections,
        groups,
        places: placeOptions(groups),
        placeOpen: false,
        fromCache: !!result.fromCache,
        loading: false,
        coverFailed: {},
        admin: isAdmin(currentUser()),
      })
      this._stamp = store.getCatalogStamp()
      this.seedCovers()
    } catch (error) {
      if (this.data.sections && this.data.sections.length) {
        this.setData({ loading: false })
        return
      }
      this.setData({
        loading: false,
        failed: true,
        failText: errorText(error, '没有加载出来'),
      })
    }
  },
  seedCovers() {
    const ids = []
    ;(this.data.sections || []).forEach((section) => {
      ;(section.groups || []).forEach((group) => {
        ;(group.trips || []).forEach((trip) => {
          if (trip.listCoverFileId) ids.push(trip._id)
        })
      })
    })
    const coverOn = {}
    ids.slice(0, windowLimit('cover')).forEach((id) => { coverOn[id] = true })
    this._coverKey = ids.slice(0, windowLimit('cover')).join(',')
    this.setData({ coverOn })
    this.scheduleCovers()
  },
  scheduleCovers() {
    clearTimeout(this._coverTimer)
    this._coverTimer = setTimeout(() => this.measureCovers(), 80)
  },
  onPageScroll() {
    this.scheduleCovers()
  },
  measureCovers() {
    if (this._holdCovers) return
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    const height = info.windowHeight || 700
    wx.createSelectorQuery().in(this).selectAll('.poster').fields({ rect: true, dataset: true, id: true }).exec((res) => {
      const rects = ((res && res[0]) || []).map((item) => {
        const fromData = item.dataset && item.dataset.id
        const fromId = String(item.id || '')
        const id = fromData || (fromId.indexOf('place-') === 0 ? fromId.slice(6) : '')
        return { id, top: item.top, bottom: item.bottom }
      }).filter((item) => item.id)
      const ids = pickNear(rects, height, windowLimit('cover'))
      const key = ids.join(',')
      if (!ids.length || key === this._coverKey) return
      this._coverKey = key
      const coverOn = {}
      ids.forEach((id) => { coverOn[id] = true })
      this.setData({ coverOn })
    })
  },
  dropCovers() {},
  onHide() {
    clearTimeout(this._coverTimer)
  },
  goTrip(trip) {
    if (!trip) return
    const id = trip._id || trip.id
    if (!id) return
    this.setData({ placeOpen: false })
    if (trip.listCoverFileId) wx.navigateTo({ url: '/pages/cover/cover?id=' + id })
    else wx.navigateTo({ url: '/pages/trip/trip?id=' + id })
  },
  openTrip(event) {
    const id = event.currentTarget.dataset.id
    let trip = null
    this.data.sections.forEach((section) => {
      section.groups.forEach((group) => {
        group.trips.forEach((item) => {
          if (item._id === id) trip = item
        })
      })
    })
    this.goTrip(trip)
  },
  togglePlaces() {
    this.setData({ placeOpen: !this.data.placeOpen })
  },
  closePlaces() {
    if (this.data.placeOpen) this.setData({ placeOpen: false })
  },
  openPlace(event) {
    const id = event.currentTarget.dataset.id
    const trip = this.data.places.filter((item) => item.id === id)[0]
    if (!trip || !trip.anchor) {
      this.setData({ placeOpen: false })
      return
    }
    this.setData({ placeOpen: false }, () => this.scrollToPlace(trip.anchor))
  },
  scrollToPlace(anchor) {
    let statusBar = 20
    try {
      const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
      statusBar = info.statusBarHeight || 20
    } catch (error) {}
    const nav = statusBar + 44
    wx.createSelectorQuery().in(this)
      .select('#' + anchor).boundingClientRect()
      .selectViewport().scrollOffset()
      .exec((res) => {
        const rect = res && res[0]
        const view = res && res[1]
        if (!rect || !view) return
        wx.pageScrollTo({
          scrollTop: Math.max(0, view.scrollTop + rect.top - nav - 8),
          duration: 280,
        })
      })
  },
  onCoverError(event) {
    const id = event.currentTarget.dataset.id
    const coverFailed = Object.assign({}, this.data.coverFailed)
    coverFailed[id] = true
    this.setData({ coverFailed })
  },
  retryCover(event) {
    const id = event.currentTarget.dataset.id
    const coverFailed = Object.assign({}, this.data.coverFailed)
    delete coverFailed[id]
    this.setData({ coverFailed })
  },
  create() {
    wx.navigateTo({ url: '/pages/trip-form/trip-form' })
  },
  markTrip(id, patch) {
    const sections = this.data.sections.map((section) => Object.assign({}, section, {
      groups: section.groups.map((group) => Object.assign({}, group, {
        trips: group.trips.map((trip) => (
          trip._id === id ? Object.assign({}, trip, patch) : trip
        )),
      })),
    }))
    this.setData({ sections })
  },
  async uploadOne(event) {
    const id = event.currentTarget.dataset.id
    if (!id || this.uploading) return
    this.uploading = true
    this.markTrip(id, { uploading: true })
    try {
      const result = await store.uploadTrip(id)
      this.uploading = false
      await this.load()
      if (result.tripCount && result.userUploaded) toast('这段旅程和用户资料已上传到云')
      else if (result.tripCount) toast('已上传到云')
      else if (result.userUploaded) toast('用户资料已上传到云')
      else toast('这段已经在云上')
    } catch (error) {
      this.uploading = false
      toast(errorText(error, '没有上传成功，请再试一次'))
      this.load()
    }
  },
  async setTripAccess(event) {
    const id = event.currentTarget.dataset.id
    if (!id || !this.data.admin) return
    wx.showActionSheet({
      itemList: ['设为普通', '设为隐藏'],
      success: async (res) => {
        const access = res.tapIndex === 1 ? 'hidden' : 'normal'
        try {
          await store.setTripAccess(id, access)
          this.load()
        } catch (error) {
          toast(errorText(error, '没有改成'))
        }
      },
    })
  },
  retry() {
    this.load(true)
  },
})
