const DEFAULTS = [
  { id: 'together', name: '唐鸿坤和黄静的旅程', color: '#c23b32', sort: 0 },
  { id: 'solo', name: '唐鸿坤的旅程', color: '#e2b43a', sort: 1 },
]

const PALETTE = ['#c23b32', '#e2b43a', '#3d6a56', '#3a6ea5', '#8a4b8c', '#c46b3a', '#5c6b7a', '#7a4e3a']

function cleanCategoryId(value) {
  const text = String(value || '')
  if (text === 'together' || text === 'solo') return text
  if (/^[A-Za-z0-9_-]{1,64}$/.test(text)) return text
  return 'together'
}

function checkCategory(name, color) {
  const title = String(name || '').trim()
  const length = Array.from(title).length
  if (!length) return { ok: false, error: '请写分类名字' }
  if (length > 20) return { ok: false, error: '分类名字太长' }
  const hex = String(color || '').toLowerCase()
  if (!/^#[0-9a-f]{6}$/.test(hex)) return { ok: false, error: '请选一个颜色' }
  return { ok: true, name: title, color: hex }
}

function mergeCategories(saved) {
  const byId = {}
  DEFAULTS.forEach((item) => {
    byId[item.id] = Object.assign({}, item)
  })
  ;(saved || []).forEach((item) => {
    if (!item) return
    const id = cleanCategoryId(item.id || item._id)
    if (id === 'together') return
    const checked = checkCategory(item.name, item.color)
    if (!checked.ok) return
    byId[id] = {
      id,
      name: checked.name,
      color: checked.color,
      sort: Number(item.sort) || Date.now(),
    }
  })
  return Object.keys(byId).map((id) => byId[id]).sort((a, b) => {
    if (a.sort !== b.sort) return a.sort - b.sort
    return a.name < b.name ? -1 : 1
  })
}

module.exports = {
  DEFAULTS,
  PALETTE,
  cleanCategoryId,
  checkCategory,
  mergeCategories,
}
