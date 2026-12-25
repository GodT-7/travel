const { sortPhotos, assignUploadCover, assignPhotoCover, touchTrip } = require('../utils/cover')
const { validateTrip, validateCaption } = require('../utils/validate')
const { createError } = require('./errors')
const { cleanCategoryId } = require('../utils/categories')

const KEY = 'our_journey_db_v1'

function read() {
  const data = wx.getStorageSync(KEY)
  if (!data || !Array.isArray(data.trips) || !Array.isArray(data.photos)) {
    return { trips: [], photos: [], seq: 1 }
  }
  return data
}

function write(data) {
  wx.setStorageSync(KEY, data)
}

function nextId(data, prefix) {
  const id = prefix + String(data.seq)
  data.seq += 1
  return id
}

function persist(filePath) {
  return new Promise((resolve, reject) => {
    if (!filePath) {
      reject(createError('INVALID', '请先选择一张照片'))
      return
    }
    wx.saveFile({
      tempFilePath: filePath,
      success(res) { resolve(res.savedFilePath) },
      fail() { resolve(filePath) },
    })
  })
}

function removeSaved(filePath) {
  if (!filePath) return
  wx.removeSavedFile({ filePath, fail() {} })
}

function invalid(message) {
  return createError('INVALID', message)
}

function requireTrip(data, id) {
  const index = data.trips.findIndex((item) => item._id === id)
  if (index < 0) throw createError('NOT_FOUND', '这段旅程已经不在了')
  return index
}

async function listTrips() {
  return read().trips.slice()
}

function listUnuploaded() {
  const data = read()
  return data.trips.filter((trip) => !trip.cloudTripId).map((trip) => ({
    trip,
    photos: sortPhotos(data.photos.filter((item) => item.tripId === trip._id)),
  }))
}

function markUploaded(localId, cloudTripId) {
  const data = read()
  const index = data.trips.findIndex((item) => item._id === localId)
  if (index < 0) return
  data.trips[index].cloudTripId = cloudTripId
  data.trips[index].updatedAt = Date.now()
  write(data)
}

async function getTrip(id) {
  const data = read()
  const trip = data.trips.filter((item) => item._id === id)[0]
  if (!trip) return null
  return {
    trip,
    photos: sortPhotos(data.photos.filter((item) => item.tripId === id)),
  }
}

async function getPhoto(id) {
  const data = read()
  const photo = data.photos.filter((item) => item._id === id)[0]
  if (!photo) return null
  const trip = data.trips.filter((item) => item._id === photo.tripId)[0]
  if (!trip) return null
  return { photo, trip }
}

async function createTrip(payload) {
  const checked = validateTrip(payload)
  if (!checked.ok) throw invalid(checked.errors[0])
  const data = read()
  const now = Date.now()
  const id = nextId(data, 't')
  let coverFileId = ''
  if (payload.coverFilePath) coverFileId = await persist(payload.coverFilePath)
  const incoming = payload.photos || []
  const photos = []
  for (let i = 0; i < incoming.length; i += 1) {
    photos.push({
      _id: nextId(data, 'p'),
      tripId: id,
      fileId: await persist(incoming[i].filePath),
      liveFileId: incoming[i].livePath ? await persist(incoming[i].livePath) : '',
      posterFileId: incoming[i].posterPath ? await persist(incoming[i].posterPath) : '',
      kind: incoming[i].kind === 'video' ? 'video' : 'image',
      caption: '',
      access: 'normal',
      sort: i + 1,
      createdAt: now + i,
      uploadedAt: incoming[i].kind === 'video' ? 0 : Date.now(),
    })
  }
  let trip = {
    _id: id,
    title: checked.value.title,
    story: checked.value.story,
    startDate: checked.value.startDate,
    endDate: checked.value.endDate,
    location: checked.value.location,
    coverMode: 'auto',
    coverFileId: '',
    coverPhotoId: '',
    listCoverFileId: '',
    photoCount: 0,
    access: 'normal',
    category: cleanCategoryId(payload.category),
    categoryName: payload.categoryName || '',
    categoryColor: payload.categoryColor || '',
    createdAt: now,
    updatedAt: now,
  }
  if (coverFileId) trip = assignUploadCover(trip, coverFileId)
  trip = touchTrip(trip, photos, now)
  data.trips.push(trip)
  photos.forEach((photo) => data.photos.push(photo))
  write(data)
  return trip
}

async function updateTrip(id, payload) {
  const checked = validateTrip(payload)
  if (!checked.ok) throw invalid(checked.errors[0])
  const data = read()
  const index = requireTrip(data, id)
  let trip = Object.assign({}, data.trips[index], checked.value)
  const pending = payload.pendingCover
  if (pending && pending.type === 'upload' && pending.filePath) {
    const fileId = await persist(pending.filePath)
    const previous = trip.coverMode === 'upload' ? trip.coverFileId : ''
    trip = assignUploadCover(trip, fileId)
    if (previous && previous !== fileId) removeSaved(previous)
  } else if (pending && pending.type === 'photo' && pending._id) {
    const previous = trip.coverMode === 'upload' ? trip.coverFileId : ''
    trip = assignPhotoCover(trip, pending)
    if (previous) removeSaved(previous)
  }
  trip.updatedAt = Date.now()
  data.trips[index] = trip
  write(data)
  return trip
}

async function deleteTrip(id) {
  const data = read()
  const trip = data.trips.filter((item) => item._id === id)[0]
  if (!trip) throw createError('NOT_FOUND', '这段旅程已经不在了')
  const photos = data.photos.filter((item) => item.tripId === id)
  if (trip.coverMode === 'upload') removeSaved(trip.coverFileId)
  photos.forEach((photo) => {
    removeSaved(photo.fileId)
    removeSaved(photo.liveFileId)
    removeSaved(photo.posterFileId)
  })
  data.trips = data.trips.filter((item) => item._id !== id)
  data.photos = data.photos.filter((item) => item.tripId !== id)
  write(data)
  return true
}

async function addPhoto(tripId, payload) {
  const caption = validateCaption(payload && payload.caption)
  if (!caption.ok) throw invalid(caption.errors[0])
  if (!payload || !payload.filePath) throw invalid('请先选择一张照片')
  const data = read()
  const index = requireTrip(data, tripId)
  const existing = data.photos.filter((item) => item.tripId === tripId)
  const maxSort = existing.reduce((max, item) => Math.max(max, item.sort || 0), 0)
  const now = Date.now()
  const photo = {
    _id: nextId(data, 'p'),
    tripId,
    fileId: await persist(payload.filePath),
    liveFileId: payload.livePath ? await persist(payload.livePath) : '',
    posterFileId: payload.posterPath ? await persist(payload.posterPath) : '',
    kind: payload.kind === 'video' ? 'video' : 'image',
    caption: caption.value,
    access: 'normal',
    sort: maxSort + 1,
    createdAt: now,
    uploadedAt: payload.kind === 'video' ? 0 : now,
  }
  data.photos.push(photo)
  data.trips[index] = touchTrip(data.trips[index], data.photos.filter((item) => item.tripId === tripId), now)
  write(data)
  return photo
}

async function updatePhoto(id, payload) {
  const caption = validateCaption(payload && payload.caption)
  if (!caption.ok) throw invalid(caption.errors[0])
  const data = read()
  const index = data.photos.findIndex((item) => item._id === id)
  if (index < 0) throw createError('NOT_FOUND', '这张照片已经不在了')
  const previous = data.photos[index]
  let fileId = previous.fileId
  let liveFileId = previous.liveFileId || ''
  let posterFileId = previous.posterFileId || ''
  let kind = previous.kind === 'video' ? 'video' : 'image'
  if (payload.filePath) {
    kind = payload.kind === 'video' ? 'video' : 'image'
    fileId = await persist(payload.filePath)
    if (fileId !== previous.fileId) removeSaved(previous.fileId)
    if (!payload.keepLive) {
      const nextLive = payload.livePath ? await persist(payload.livePath) : ''
      if (liveFileId && liveFileId !== nextLive) removeSaved(liveFileId)
      liveFileId = nextLive
      const nextPoster = payload.posterPath ? await persist(payload.posterPath) : ''
      if (posterFileId && posterFileId !== nextPoster) removeSaved(posterFileId)
      posterFileId = nextPoster
    }
  } else if (payload.posterPath) {
    const nextPoster = await persist(payload.posterPath)
    if (posterFileId && posterFileId !== nextPoster) removeSaved(posterFileId)
    posterFileId = nextPoster
  }
  const photo = Object.assign({}, previous, {
    fileId,
    liveFileId,
    posterFileId,
    kind,
    caption: caption.value,
  })
  if (payload.filePath) photo.uploadedAt = kind === 'video' ? 0 : Date.now()
  data.photos[index] = photo
  const tripIndex = data.trips.findIndex((item) => item._id === photo.tripId)
  if (tripIndex >= 0) {
    let trip = data.trips[tripIndex]
    if (trip.coverMode === 'photo' && trip.coverPhotoId === photo._id) {
      trip = assignPhotoCover(trip, photo)
    }
    data.trips[tripIndex] = touchTrip(
      trip,
      data.photos.filter((item) => item.tripId === photo.tripId),
      Date.now()
    )
  }
  write(data)
  return photo
}

async function reorderPhotos(tripId, ids) {
  const data = read()
  const tripIndex = requireTrip(data, tripId)
  const mine = data.photos.filter((item) => item.tripId === tripId)
  const byId = {}
  mine.forEach((item) => { byId[item._id] = item })
  const ordered = []
  ;(ids || []).forEach((id) => {
    if (byId[id]) ordered.push(byId[id])
  })
  mine.forEach((item) => {
    if (ordered.indexOf(item) < 0) ordered.push(item)
  })
  ordered.forEach((item, index) => { item.sort = index + 1 })
  data.trips[tripIndex] = touchTrip(data.trips[tripIndex], ordered, Date.now())
  write(data)
  return true
}

function setTripAccess(id, access) {
  const data = read()
  const index = requireTrip(data, id)
  data.trips[index].access = access
  data.trips[index].updatedAt = Date.now()
  write(data)
  return data.trips[index]
}

function setTripCategory(id, category, meta) {
  const data = read()
  const index = requireTrip(data, id)
  const next = cleanCategoryId(category)
  data.trips[index].category = next
  data.trips[index].categoryName = (meta && meta.name) || data.trips[index].categoryName || ''
  data.trips[index].categoryColor = (meta && meta.color) || data.trips[index].categoryColor || ''
  data.trips[index].updatedAt = Date.now()
  write(data)
  return data.trips[index]
}

function listCategories() {
  const data = read()
  return Array.isArray(data.categories) ? data.categories : []
}

function addCategory(name, color, id) {
  const data = read()
  if (!Array.isArray(data.categories)) data.categories = []
  const next = id || nextId(data, 'c')
  const found = data.categories.filter((item) => item.id === next)[0]
  if (found) return found
  const item = {
    id: next,
    name,
    color,
    sort: Date.now(),
  }
  data.categories.push(item)
  write(data)
  return item
}

function setPhotoAccess(id, access) {
  const data = read()
  const index = data.photos.findIndex((item) => item._id === id)
  if (index < 0) throw createError('NOT_FOUND', '这张照片已经不在了')
  data.photos[index].access = access
  write(data)
  return data.photos[index]
}

async function deletePhoto(id) {
  const data = read()
  const photo = data.photos.filter((item) => item._id === id)[0]
  if (!photo) throw createError('NOT_FOUND', '这张照片已经不在了')
  data.photos = data.photos.filter((item) => item._id !== id)
  const tripIndex = data.trips.findIndex((item) => item._id === photo.tripId)
  if (tripIndex >= 0) {
    data.trips[tripIndex] = touchTrip(
      data.trips[tripIndex],
      data.photos.filter((item) => item.tripId === photo.tripId),
      Date.now()
    )
  }
  write(data)
  removeSaved(photo.fileId)
  removeSaved(photo.liveFileId)
  removeSaved(photo.posterFileId)
  return { tripId: photo.tripId }
}

module.exports = {
  listTrips,
  listUnuploaded,
  markUploaded,
  getTrip,
  getPhoto,
  createTrip,
  updateTrip,
  deleteTrip,
  addPhoto,
  updatePhoto,
  reorderPhotos,
  deletePhoto,
  setTripAccess,
  setPhotoAccess,
  setTripCategory,
  listCategories,
  addCategory,
}
