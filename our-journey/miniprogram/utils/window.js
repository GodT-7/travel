function windowLimit(layout) {
  if (layout === 'small') return 12
  if (layout === 'quad') return 16
  if (layout === 'cover') return 12
  return 4
}

function initialLoadCount(layout, windowHeight, windowWidth) {
  if (layout !== 'quad') return windowLimit(layout)
  const width = windowWidth || 375
  const rowPx = (168 * width) / 750
  const rows = Math.max(1, Math.ceil((windowHeight || 700) / Math.max(rowPx, 1)))
  return rows * 4 + windowLimit('quad')
}

function loadEnd(visibleEnd, seenEnd, layout, total) {
  const visible = Number(visibleEnd)
  const seen = Math.max(Number(seenEnd), visible)
  let end = seen
  if (layout === 'quad') end = Math.max(end, visible + windowLimit('quad'))
  const last = total > 0 ? total - 1 : end
  if (end > last) end = last
  return { seen: Math.min(Math.max(seen, -1), last), end }
}

function pickNear(rects, viewHeight, max) {
  const height = viewHeight || 700
  const cap = Math.max(1, max || 1)
  const list = rects || []
  const expandedTop = -height
  const expandedBottom = height * 2
  const center = height / 2
  const inside = list.filter((item) => item && item.bottom > expandedTop && item.top < expandedBottom)
  const pool = inside.length ? inside : list.slice(0, cap)
  const ranked = pool.slice().sort((a, b) => {
    const da = Math.abs(((a.top + a.bottom) / 2) - center)
    const db = Math.abs(((b.top + b.bottom) / 2) - center)
    return da - db
  })
  const ids = []
  ranked.forEach((item) => {
    if (ids.length >= cap || !item || !item.id) return
    if (ids.indexOf(item.id) >= 0) return
    ids.push(item.id)
  })
  return ids
}

module.exports = { windowLimit, initialLoadCount, loadEnd, pickNear }
