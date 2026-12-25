Component({
  data: {
    selected: 0,
    list: [
      { pagePath: '/pages/catalog/catalog', text: '旅程' },
      { pagePath: '/pages/mine/mine', text: '我的' },
    ],
  },
  methods: {
    switchTab(event) {
      const index = Number(event.currentTarget.dataset.index)
      const item = this.data.list[index]
      wx.switchTab({ url: item.pagePath })
    },
  },
})
