const { cleanCategoryId, mergeCategories } = require('./categories')

function groupTrips(trips) {
  const sorted = (trips || []).slice().sort((a, b) => {
    if (a.startDate !== b.startDate) return a.startDate < b.startDate ? 1 : -1
    return (b.createdAt || 0) - (a.createdAt || 0)
  })
  const groups = []
  sorted.forEach((trip) => {
    const year = String(trip.startDate || '0000').slice(0, 4)
    const last = groups[groups.length - 1]
    if (!last || last.year !== year) {
      groups.push({ year, trips: [trip] })
      return
    }
    last.trips.push(trip)
  })
  return groups
}

function sectionTrips(trips, categories) {
  const list = mergeCategories(categories)
  const known = {}
  list.forEach((item) => { known[item.id] = item })
  ;(trips || []).forEach((trip) => {
    const id = cleanCategoryId(trip && trip.category)
    if (known[id]) return
    known[id] = {
      id,
      name: (trip && trip.categoryName) || '未命名分类',
      color: (trip && trip.categoryColor) || '#5c6b7a',
      sort: Number.MAX_SAFE_INTEGER,
    }
    list.push(known[id])
  })
  const ordered = list.slice().sort((a, b) => a.sort - b.sort)
  return ordered.map((item) => ({
    id: item.id,
    name: item.name,
    color: item.color,
    groups: groupTrips((trips || []).filter((trip) => cleanCategoryId(trip && trip.category) === item.id)),
  })).filter((section) => section.groups.length)
}

module.exports = {
  groupTrips,
  sectionTrips,
}
