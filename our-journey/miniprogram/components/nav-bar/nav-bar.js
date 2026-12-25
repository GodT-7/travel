Component({
  properties: {
    title: { type: String, value: '' },
    back: { type: Boolean, value: true },
    light: { type: Boolean, value: false },
    background: { type: String, value: 'transparent' },
  },
  data: {
    statusBarHeight: 20,
  },
  lifetimes: {
    attached() {
      try {
        const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
        this.setData({ statusBarHeight: info.statusBarHeight || 20 })
      } catch (error) {}
    },
  },
  methods: {
    onBack() {
      const pages = getCurrentPages()
      if (pages.length > 1) wx.navigateBack()
      else wx.switchTab({ url: '/pages/catalog/catalog' })
    },
  },
})
