const store = require('../../services/store')
const charm = require('../../behaviors/charm')
const { requireSession } = require('../../utils/session')
const { chooseImages, chooseCamera, toast, errorText, chooseFailText } = require('../../utils/media')

Page({
  behaviors: [charm],
  data: {
    batch: true,
    drafts: [],
    selected: 0,
    preview: '',
    caption: '',
    saving: false,
    failed: false,
    live: false,
    kind: 'image',
    poster: '',
    picking: false,
  },
  onLoad(options) {
    if (!requireSession()) return
    this.photoId = options.photoId || ''
    this.tripId = options.tripId || ''
    this.pendingPath = ''
    this.pendingLive = ''
    this.pendingPoster = ''
    this.pendingKind = 'image'
    this.setData({ batch: !this.photoId })
    if (this.photoId) this.load()
  },
  async load() {
    try {
      const result = await store.getPhoto(this.photoId)
      if (!result.found) {
        toast('这张照片已经不在了')
        wx.navigateBack()
        return
      }
      this.tripId = result.found.photo.tripId
      this.setData({
        preview: result.found.photo.fileId,
        caption: result.found.photo.caption || '',
        live: !!result.found.photo.liveFileId,
        kind: result.found.photo.kind === 'video' ? 'video' : 'image',
        poster: result.found.photo.posterFileId || '',
        failed: false,
      })
    } catch (error) {
      this.setData({ failed: true })
      toast(errorText(error, '没有加载出来'))
    }
  },
  async choose() {
    if (this.data.picking) return
    this.setData({ picking: true })
    try {
      if (!this.data.batch) {
        const files = await chooseImages(1)
        if (!files.length) return
        this.pendingPath = files[0].path
        this.pendingLive = files[0].livePath || ''
        this.pendingPoster = files[0].posterPath || ''
        this.pendingExt = files[0].ext || ''
        this.pendingKind = files[0].kind === 'video' ? 'video' : 'image'
        this.setData({
          preview: files[0].posterPath || (this.pendingKind === 'video' ? files[0].path : ''),
          holding: this.pendingKind !== 'video' && !files[0].posterPath,
          failed: false,
          live: !!this.pendingLive,
          kind: this.pendingKind,
          poster: files[0].posterPath || '',
        })
        return
      }
      await chooseImages(0, {
        onBatch: (files) => this.appendDrafts(files),
        onPrepared: (file) => this.markDraft(file),
      })
    } catch (error) {
      const content = chooseFailText(error)
      if (content) wx.showModal({ title: '没有选到照片', content, showCancel: false })
    } finally {
      this.setData({ picking: false })
    }
  },
  appendDrafts(files) {
    if (!files || !files.length) return
    const added = files.map((file, index) => ({
      key: Date.now() + '-' + index + '-' + Math.random().toString(16).slice(2),
      path: file.path,
      livePath: file.livePath || '',
      posterPath: file.posterPath || '',
      ext: file.ext || '',
      kind: file.kind === 'video' ? 'video' : 'image',
      caption: '',
    }))
    const selected = this.data.drafts.length
    this.setData({
      drafts: this.data.drafts.concat(added),
      selected,
      caption: '',
    })
  },
  markDraft(file) {
    if (!file || !file.path) return
    let changed = false
    const drafts = this.data.drafts.map((item) => {
      if (item.path !== file.path) return item
      const posterPath = file.posterPath || item.posterPath || ''
      const ext = file.ext || item.ext || ''
      const livePath = file.livePath || item.livePath || ''
      if (posterPath === (item.posterPath || '') && ext === (item.ext || '') && livePath === (item.livePath || '')) return item
      changed = true
      return Object.assign({}, item, { posterPath, ext, livePath })
    })
    if (changed) this.setData({ drafts })
  },
  selectDraft(event) {
    const index = Number(event.currentTarget.dataset.index)
    const draft = this.data.drafts[index]
    if (!draft) return
    this.setData({ selected: index, caption: draft.caption || '' })
  },
  removeDraft(event) {
    const index = Number(event.currentTarget.dataset.index)
    const drafts = this.data.drafts.filter((_, itemIndex) => itemIndex !== index)
    let selected = this.data.selected
    if (selected >= drafts.length) selected = Math.max(0, drafts.length - 1)
    this.setData({
      drafts,
      selected,
      caption: drafts[selected] ? (drafts[selected].caption || '') : '',
    })
  },
  onCaption(event) {
    const caption = event.detail.value || ''
    if (!this.data.batch) {
      this.setData({ caption })
      return
    }
    const drafts = this.data.drafts.slice()
    if (drafts[this.data.selected]) {
      drafts[this.data.selected] = Object.assign({}, drafts[this.data.selected], { caption })
    }
    this.setData({ caption, drafts })
  },
  async shoot() {
    if (!this.data.batch || this.data.saving || this.data.picking) return
    let file = null
    try {
      file = await chooseCamera()
    } catch (error) {
      const content = chooseFailText(error)
      if (content) wx.showModal({ title: '没有拍到', content, showCancel: false })
      return
    }
    if (!file) return
    this.appendDrafts([{
      path: file.path,
      livePath: '',
      posterPath: file.path,
      ext: file.ext || '',
      kind: 'image',
    }])
  },
  async save() {
    if (this.data.saving) return
    if (this.data.batch) {
      if (!this.data.drafts.length) {
        toast('请先选择照片')
        return
      }
      await this.saveBatch()
      return
    }
    if (!this.photoId && !this.pendingPath) {
      toast('请先选择一张照片')
      return
    }
    this.setData({ saving: true })
    wx.showLoading({ title: '正在保存', mask: true })
    try {
      await store.updatePhoto(this.photoId, {
        filePath: this.pendingPath,
        livePath: this.pendingLive || '',
        posterPath: this.pendingPoster || '',
        ext: this.pendingExt || '',
        kind: this.pendingKind || 'image',
        caption: this.data.caption,
      })
      wx.hideLoading()
      wx.navigateBack()
    } catch (error) {
      wx.hideLoading()
      this.setData({ saving: false })
      toast(errorText(error, '没有保存成功，请再试一次'))
    }
  },
  async saveBatch() {
    this.setData({ saving: true })
    wx.showLoading({ title: '正在保存', mask: true })
    const drafts = this.data.drafts
    try {
      const result = await store.addPhotos(this.tripId, drafts.map((item) => ({
        filePath: item.path,
        livePath: item.livePath || '',
        posterPath: item.posterPath || '',
        ext: item.ext || '',
        kind: item.kind || 'image',
        caption: item.caption,
      })), (done, total) => {
        wx.showLoading({ title: '上传 ' + done + '/' + total, mask: true })
      })
      wx.hideLoading()
      const failed = result.failed || []
      if (failed.length) {
        this.setData({
          saving: false,
          drafts: failed.map((item, index) => ({
            key: 'left-' + index,
            path: item.filePath,
            livePath: item.livePath || '',
            posterPath: item.posterPath || '',
            ext: item.ext || '',
            kind: item.kind || 'image',
            caption: item.caption || '',
          })),
          selected: 0,
          caption: (failed[0] && failed[0].caption) || '',
        })
        toast('有 ' + failed.length + ' 张没有上传')
        return
      }
      wx.navigateBack()
    } catch (error) {
      wx.hideLoading()
      this.setData({ saving: false })
      toast(errorText(error, '有照片没有保存成功，请再试一次'))
    }
  },
})
