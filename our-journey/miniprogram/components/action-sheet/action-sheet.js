Component({
  properties: {
    show: { type: Boolean, value: false },
    actions: { type: Array, value: [] },
  },
  methods: {
    onPick(event) {
      this.triggerEvent('pick', { id: event.currentTarget.dataset.id })
    },
    onCancel() {
      this.triggerEvent('cancel')
    },
    noop() {},
  },
})
