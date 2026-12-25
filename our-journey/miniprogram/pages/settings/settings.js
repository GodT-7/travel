const charm = require('../../behaviors/charm')
const store = require('../../services/store')
const { requireSession, currentUser } = require('../../utils/session')
const { isSuper } = require('../../utils/perm')
const { PALETTE } = require('../../utils/categories')
const { chooseImages, toast, errorText, queueDisplayPoster } = require('../../utils/media')
const { exportAlbum, deliverZip } = require('../../services/export-album')
const { readSplash, pullSplash, uploadSplashFile, saveSplash, pinSplash } = require('../../utils/splash')

function splashFail(error, fallback) {
  const message = (error && error.message) || fallback
  if (message.indexOf('云函数') >= 0) {
    wx.showModal({
      title: '还没同步',
      content: '请在开发者工具里重新上传并部署 login 云函数，入场背景才能给所有人看到。',
      showCancel: false,
    })
    return
  }
  toast(message)
}
const {
  readLook,
  writeLook,
  syncLook,
  persistFile,
  uploadBackground,
  clampScale,
  pullLookOnce,
} = require('../../utils/look')

Page({
  behaviors: [charm],
  data: {
    fontPercent: 100,
    bgPath: '',
    splashPath: '',
    splashSaving: false,
    packing: false,
    superUser: false,
    users: [],
    categoryTrips: [],
    categories: [],
    categoryNames: [],
    palette: PALETTE,
    newCategoryName: '',
    newColor: PALETTE[2],
  },
  onLoad() {
    if (!requireSession()) return
    this.applyLook(readLook())
  },
  onShow() {
    pullLookOnce().then((look) => this.applyLook(look))
    this.setData({ splashPath: readSplash() })
    pullSplash().then(() => this.setData({ splashPath: readSplash() }))
    this.loadUsers()
    this.loadCategories()
  },
  applyLook(look) {
    const current = look || readLook()
    this.setData({
      fontPercent: Math.round(current.fontScale * 100),
      bgPath: current.bgPath,
    })
  },
  onSlide(event) {
    const fontPercent = Number(event.detail.value) || 100
    const look = writeLook({ fontScale: clampScale(fontPercent / 100) })
    this.setData({ fontPercent: Math.round(look.fontScale * 100) })
    this.refreshLook()
  },
  onSlideEnd() {
    syncLook(readLook())
  },
  async loadUsers() {
    const user = currentUser()
    const superUser = isSuper(user && user.openid)
    this.setData({ superUser, users: superUser ? this.data.users : [] })
    if (!superUser) return
    try {
      const result = await store.listUsers()
      this.setData({ users: result.users || [] })
    } catch (error) {
      toast('没有列出用户')
    }
  },
  async toggleRole(event) {
    if (event.currentTarget.dataset.locked === 'yes') return
    const openid = event.currentTarget.dataset.openid
    const next = event.currentTarget.dataset.role === 'admin' ? 'guest' : 'admin'
    try {
      await store.setUserRole(openid, next)
      this.loadUsers()
    } catch (error) {
      toast('没有改成')
    }
  },
  async loadCategories() {
    const user = currentUser()
    if (!isSuper(user && user.openid)) {
      this.setData({ categoryTrips: [], categories: [] })
      return
    }
    try {
      const categories = await store.listCategories()
      const result = await store.listCatalog()
      const categoryTrips = (result.trips || []).map((trip) => {
        const found = categories.filter((item) => item.id === trip.category)[0] || categories[0]
        return {
          _id: trip._id,
          title: trip.title || '未命名',
          category: found.id,
          categoryName: found.name,
          color: found.color,
          categoryIndex: Math.max(0, categories.findIndex((item) => item.id === found.id)),
        }
      })
      this.setData({
        categories,
        categoryNames: categories.map((item) => item.name),
        categoryTrips,
      })
    } catch (error) {
      toast((error && error.message) || '没有列出旅程')
    }
  },
  onCategoryName(event) {
    this.setData({ newCategoryName: event.detail.value || '' })
  },
  pickColor(event) {
    this.setData({ newColor: event.currentTarget.dataset.color })
  },
  async addCategory() {
    try {
      await store.addCategory(this.data.newCategoryName, this.data.newColor)
      this.setData({ newCategoryName: '' })
      await this.loadCategories()
      toast('已加上')
    } catch (error) {
      toast((error && (error.message || error.errMsg)) || '没有加上')
    }
  },
  async onPickCategory(event) {
    const id = event.currentTarget.dataset.id
    const index = Number(event.detail.value)
    const cat = this.data.categories[index]
    if (!id || !cat) return
    try {
      await store.setTripCategory(id, cat)
      const categoryTrips = this.data.categoryTrips.map((trip) => (
        trip._id === id ? Object.assign({}, trip, {
          category: cat.id,
          categoryName: cat.name,
          color: cat.color,
          categoryIndex: index,
        }) : trip
      ))
      this.setData({ categoryTrips })
    } catch (error) {
      toast((error && error.message) || '没有改成')
    }
  },
  async chooseBg() {
    try {
      const files = await chooseImages(1)
      if (!files.length) return
      const saved = await persistFile(files[0].path)
      let look = writeLook({ bgPath: saved, bgFileId: '' })
      this.setData({ bgPath: look.bgPath })
      this.refreshLook()
      const fileId = await uploadBackground(saved)
      if (!fileId) return
      look = writeLook({ bgPath: fileId, bgFileId: fileId })
      this.setData({ bgPath: look.bgPath })
      this.refreshLook()
      syncLook(look)
    } catch (error) {
      toast('没有选到图片')
    }
  },
  clearBg() {
    const look = writeLook({ bgPath: '', bgFileId: '' })
    this.setData({ bgPath: '' })
    this.refreshLook()
    syncLook(look)
  },
  async chooseSplash() {
    if (this.data.splashSaving) return
    try {
      const files = await chooseImages(1)
      if (!files.length) return
      this.setData({ splashSaving: true })
      const poster = await queueDisplayPoster(files[0].path)
      const fileId = await uploadSplashFile(poster || files[0].path)
      if (!fileId) {
        toast('没有传到云上')
        return
      }
      await saveSplash(fileId)
      const shown = await pinSplash(fileId, poster || files[0].path)
      this.setData({ splashPath: shown || fileId })
      toast('已换上')
    } catch (error) {
      splashFail(error, '没有换上')
    } finally {
      this.setData({ splashSaving: false })
    }
  },
  async download() {
    if (this.data.packing) return
    this.setData({ packing: true })
    try {
      wx.showLoading({ title: '正在打包', mask: true })
      const filePath = await exportAlbum((done, total) => {
        wx.showLoading({ title: '下载 ' + done + '/' + total, mask: true })
      })
      wx.hideLoading()
      this.setData({ packing: false })
      deliverZip(filePath)
    } catch (error) {
      wx.hideLoading()
      this.setData({ packing: false })
      toast(error.code === 'EMPTY' ? '还没有旅程' : errorText(error, '打包失败，请再试一次'))
    }
  },
  async clearSplash() {
    if (this.data.splashSaving) return
    this.setData({ splashSaving: true })
    try {
      await saveSplash('')
      this.setData({ splashPath: '' })
    } catch (error) {
      splashFail(error, '没有恢复')
    } finally {
      this.setData({ splashSaving: false })
    }
  },
})
