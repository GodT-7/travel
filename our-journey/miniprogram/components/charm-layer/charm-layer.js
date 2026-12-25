const { readSplashLocal } = require('../../utils/splash')

function buildSplash() {
  const rises = []
  for (let i = 0; i < 26; i += 1) {
    rises.push({
      id: i,
      left: Math.round(2 + Math.random() * 92),
      delay: (Math.random() * 0.85).toFixed(2),
      duration: (0.9 + Math.random() * 0.45).toFixed(2),
      size: 20 + Math.round(Math.random() * 18),
    })
  }
  const spots = [
    { left: 18, top: 28, delay: 0.15 },
    { left: 50, top: 18, delay: 0.38 },
    { left: 82, top: 28, delay: 0.26 },
    { left: 32, top: 16, delay: 0.72 },
    { left: 68, top: 16, delay: 0.9 },
    { left: 50, top: 32, delay: 1.15 },
    { left: 24, top: 36, delay: 1.32 },
    { left: 76, top: 36, delay: 1.2 },
  ]
  const colors = ['#e23b3b', '#ff5a5a', '#ffd56a', '#ff8fab', '#fff4e8']
  const sparks = []
  let n = 0
  spots.forEach((spot, index) => {
    const count = 10
    for (let s = 0; s < count; s += 1) {
      sparks.push({
        id: n,
        left: spot.left,
        top: spot.top,
        delay: spot.delay.toFixed(2),
        angle: Math.round((360 / count) * s + (index % 2 ? 16 : 0)),
        color: colors[(s + index) % colors.length],
        kind: s === 0 ? 'core' : (s % 2 === 0 ? 'far' : 'near'),
        anim: s === 0 ? 'burst-core' : (s % 2 === 0 ? 'shoot-far' : 'shoot'),
      })
      n += 1
    }
  })
  return { rises, sparks }
}

Component({
  properties: {
    show: {
      type: Boolean,
      value: false,
    },
    hearts: {
      type: Array,
      value: [],
    },
  },
  data: {
    rises: [],
    sparks: [],
    bg: '',
  },
  observers: {
    show(value) {
      if (this._timer) {
        clearTimeout(this._timer)
        this._timer = null
      }
      if (!value) {
        this.setData({ rises: [], sparks: [] })
        return
      }
      const built = buildSplash()
      built.bg = readSplashLocal()
      this.setData(built)
      this._timer = setTimeout(() => {
        this.triggerEvent('done')
      }, 2300)
    },
  },
  detached() {
    if (this._timer) clearTimeout(this._timer)
  },
  methods: {
    onDone() {
      if (this._timer) {
        clearTimeout(this._timer)
        this._timer = null
      }
      this.triggerEvent('done')
    },
    preventMove() {},
    onBgError() {
      this.setData({ bg: '' })
    },
  },
})
