const store = require('../../services/store')
const charm = require('../../behaviors/charm')
const { requireSession } = require('../../utils/session')
const { formatDot, todayString } = require('../../utils/date')
const { chooseImages, toast, errorText, chooseFailText } = require('../../utils/media')

Page({
  behaviors: [charm],
  data: {
    mode: 'create',
    title: '',
    story: '',
    location: '',
    startDate: '',
    endDate: '',
    startText: '',
    endText: '',
    today: '',
    coverPreview: '',
    drafts: [],
    picking: false,
    categories: [],
    categoryNames: [],
    categoryIndex: 0,
    categoryId: 'together',
    categoryName: '唐鸿坤和黄静的旅程',
    categoryColor: '#c23b32',
    saving: false,
    sheet: false,
    actions: [
      { id: 'album', text: '从相册另选一张做封面' },
      { id: 'photos', text: '从这段旅程的照片里选' },
    ],
  },
  onLoad(options) {
    if (!requireSession()) return
    this.id = options.id || ''
    this.pendingCoverPath = ''
    this.pendingCover = null
    this.setData({
      mode: this.id ? 'edit' : 'create',
      today: todayString(),
    })
    if (this.id) this.load()
    else this.loadCategoryChoices()
  },
  async loadCategoryChoices() {
    try {
      const categories = await store.listCategories()
      const list = categories && categories.length ? categories : [{
        id: 'together',
        name: '唐鸿坤和黄静的旅程',
        color: '#c23b32',
      }]
      const index = Math.max(0, list.findIndex((item) => item.id === 'together'))
      const cat = list[index] || list[0]
      this.setData({
        categories: list,
        categoryNames: list.map((item) => item.name),
        categoryIndex: index,
        categoryId: cat.id,
        categoryName: cat.name,
        categoryColor: cat.color,
      })
    } catch (error) {
      toast('没有列出分类')
    }
  },
  onPickCategory(event) {
    const index = Number(event.detail.value)
    const cat = this.data.categories[index]
    if (!cat) return
    this.setData({
      categoryIndex: index,
      categoryId: cat.id,
      categoryName: cat.name,
      categoryColor: cat.color,
    })
  },
  async load() {
    try {
      const result = await store.getTrip(this.id)
      if (!result.detail) {
        toast('这段旅程已经不在了')
        wx.navigateBack()
        return
      }
      const trip = result.detail.trip
      this.setData({
        title: trip.title || '',
        story: trip.story || '',
        location: trip.location || '',
        startDate: trip.startDate || '',
        endDate: trip.endDate || '',
        startText: formatDot(trip.startDate),
        endText: formatDot(trip.endDate),
        coverPreview: trip.listCoverFileId || '',
      })
    } catch (error) {
      toast(errorText(error, '没有加载出来'))
    }
  },
  onTitle(event) {
    const raw = event.detail.value || ''
    const title = raw.replace(/[\r\n]/g, '')
    this.setData({ title })
  },
  onStory(event) {
    this.setData({ story: event.detail.value || '' })
  },
  onLocation(event) {
    this.setData({ location: event.detail.value || '' })
  },
  onStart(event) {
    const startDate = event.detail.value
    this.setData({ startDate, startText: formatDot(startDate) })
  },
  onEnd(event) {
    const endDate = event.detail.value
    this.setData({ endDate, endText: formatDot(endDate) })
  },
  async onCoverTap() {
    if (this.data.mode === 'create') {
      const files = await chooseImages(1)
      if (!files.length) return
      this.pendingCoverPath = files[0].path
      this.setData({ coverPreview: files[0].path })
      return
    }
    this.setData({ sheet: true })
  },
  onSheetCancel() {
    this.setData({ sheet: false })
  },
  async onSheetPick(event) {
    this.setData({ sheet: false })
    if (event.detail.id === 'album') {
      const files = await chooseImages(1)
      if (!files.length) return
      this.pendingCover = { type: 'upload', filePath: files[0].path }
      this.setData({ coverPreview: files[0].path })
      return
    }
    wx.navigateTo({
      url: '/pages/cover-pick/cover-pick?tripId=' + this.id,
      events: {
        picked: (photo) => {
          this.pendingCover = { type: 'photo', _id: photo._id, fileId: photo.fileId }
          this.setData({ coverPreview: photo.fileId })
        },
      },
    })
  },
  async addDrafts() {
    if (this.data.picking) return
    this.setData({ picking: true })
    try {
      await chooseImages(0, {
        onBatch: (files) => {
          if (!files.length) return
          const drafts = this.data.drafts.concat(files.map((file) => ({
            path: file.path,
            livePath: file.livePath || '',
            posterPath: file.posterPath || '',
            kind: file.kind === 'video' ? 'video' : 'image',
            ext: file.ext || '',
          })))
          this.setData({ drafts })
        },
        onPrepared: (file) => {
          if (!file || !file.path || !file.posterPath) return
          const drafts = this.data.drafts.map((item) => (
            item.path === file.path
              ? Object.assign({}, item, { posterPath: file.posterPath })
              : item
          ))
          this.setData({ drafts })
        },
      })
    } catch (error) {
      const content = chooseFailText(error)
      if (content) wx.showModal({ title: '没有选到照片', content, showCancel: false })
    } finally {
      this.setData({ picking: false })
    }
  },
  removeDraft(event) {
    const index = Number(event.currentTarget.dataset.index)
    const drafts = this.data.drafts.slice()
    drafts.splice(index, 1)
    this.setData({ drafts })
  },
  async save() {
    if (this.data.saving) return
    const payload = {
      title: this.data.title,
      story: this.data.story,
      location: this.data.location,
      startDate: this.data.startDate,
      endDate: this.data.endDate,
    }
    this.setData({ saving: true })
    wx.showLoading({ title: '正在保存', mask: true })
    try {
      if (this.data.mode === 'create') {
      const created = await store.createTrip(Object.assign({
          coverFilePath: this.pendingCoverPath,
          onProgress: (done, total) => wx.showLoading({ title: '上传 ' + done + '/' + total, mask: true }),
          photos: this.data.drafts.map((item) => ({
            filePath: item.path,
            livePath: item.livePath || '',
            posterPath: item.posterPath || '',
            kind: item.kind || 'image',
            ext: item.ext || '',
          })),
          category: this.data.categoryId || 'together',
          categoryName: this.data.categoryName || '',
          categoryColor: this.data.categoryColor || '',
        }, payload))
        if (created && created.failedCount) toast('有 ' + created.failedCount + ' 张没有上传')
      } else {
        await store.updateTrip(this.id, Object.assign({
          pendingCover: this.pendingCover,
        }, payload))
      }
      wx.hideLoading()
      wx.navigateBack()
    } catch (error) {
      wx.hideLoading()
      this.setData({ saving: false })
      toast(errorText(error, '没有保存成功，请再试一次'))
    }
  },
  removeTrip() {
    wx.showModal({
      title: '删除这段旅程？',
      content: '其中的照片也会一起删除，而且不能恢复。',
      confirmText: '删除',
      confirmColor: '#a33b32',
      success: (res) => {
        if (res.confirm) this.doRemove()
      },
    })
  },
  async doRemove() {
    wx.showLoading({ title: '正在删除', mask: true })
    try {
      await store.deleteTrip(this.id)
      wx.hideLoading()
      wx.switchTab({ url: '/pages/catalog/catalog' })
    } catch (error) {
      wx.hideLoading()
      toast(errorText(error, '没有删除成功'))
    }
  },
})
