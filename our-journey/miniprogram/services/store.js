const localStore = require('./local-store')
const cloudStore = require('./cloud-store')
const { createError } = require('./errors')
const { isAdmin, isSuper } = require('../utils/perm')
const { cleanCategoryId, checkCategory, mergeCategories } = require('../utils/categories')
const { currentUser } = require('../utils/session')
const { preferProfile, isAnonNick, isAnonAvatar } = require('../utils/profile')

const cache = {
  trips: null,
  details: {},
  photos: {},
}

function isCloud() {
  try {
    const app = getApp()
    return !!(app && app.globalData && app.globalData.cloudReady)
  } catch (error) {
    return false
  }
}

function api() {
  return isCloud() ? cloudStore : localStore
}

function networkType() {
  return new Promise((resolve) => {
    wx.getNetworkType({
      success(res) { resolve(res.networkType || 'unknown') },
      fail() { resolve('unknown') },
    })
  })
}

async function ensureWritable() {
  if (!isCloud()) return
  const type = await networkType()
  if (type === 'none') throw createError('OFFLINE', '没有网络，无法保存')
}

function invalidate() {
  cache.trips = null
  cache.details = {}
  cache.photos = {}
  catalogStamp += 1
}

let catalogStamp = 0

function getCatalogStamp() {
  return catalogStamp
}

async function readOrCache(key, loader, pick) {
  if (isCloud()) {
    const type = await networkType()
    if (type === 'none') {
      const saved = pick()
      if (saved) return Object.assign({ fromCache: true }, saved)
      throw createError('OFFLINE', '没有网络')
    }
  }
  try {
    const value = await loader()
    return value
  } catch (error) {
    const saved = pick()
    if (saved) return Object.assign({ fromCache: true }, saved)
    if (error && error.code) throw error
    throw createError('UNKNOWN', '没有加载出来')
  }
}

async function login(profile) {
  const sent = {
    nickName: (profile && profile.nickName) || '微信用户',
    avatarUrl: (profile && profile.avatarUrl) || '',
  }
  const user = Object.assign({ loggedIn: true, guest: false }, sent)
  if (!isCloud()) return Object.assign({ openid: 'local-user', wechatId: 'local-user' }, user)
  try {
    const res = await wx.cloud.callFunction({
      name: 'login',
      data: {
        nickName: isAnonNick(sent.nickName) ? '' : sent.nickName,
        avatarUrl: isAnonAvatar(sent.avatarUrl) ? '' : sent.avatarUrl,
      },
    })
    if (res && res.result && res.result.user) {
      return Object.assign({}, res.result.user, preferProfile(sent, res.result.user), {
        loggedIn: true,
        guest: false,
      })
    }
  } catch (error) {}
  return Object.assign({ openid: '' }, user)
}

async function listTrips() {
  const result = await readOrCache('trips', async () => {
    const trips = await api().listTrips()
    cache.trips = trips
    return { trips, fromCache: false }
  }, () => (cache.trips ? { trips: cache.trips } : null))
  return {
    trips: visibleTrips(result.trips),
    fromCache: !!result.fromCache,
  }
}

function visibleTrips(trips) {
  if (isAdmin(currentUser())) return trips || []
  return (trips || []).filter((trip) => trip.access !== 'hidden')
}

function visibleDetail(detail) {
  if (!detail || !detail.trip) return null
  if (detail.trip.access === 'hidden' && !isAdmin(currentUser())) return null
  if (isAdmin(currentUser())) return detail
  return Object.assign({}, detail, {
    photos: (detail.photos || []).filter((photo) => photo.access !== 'hidden'),
  })
}

function visibleFound(found) {
  if (!found || !found.photo) return null
  if (!visibleDetail({ trip: found.trip, photos: [found.photo] })) return null
  if (!isAdmin(currentUser()) && found.photo.access === 'hidden') return null
  return found
}

async function localOnlyTrip(id) {
  if (!isCloud() || !id) return null
  const detail = await localStore.getTrip(id)
  if (detail && !detail.trip.cloudTripId) return detail
  return null
}

async function localOnlyPhoto(id) {
  if (!isCloud() || !id) return null
  const found = await localStore.getPhoto(id)
  if (found && !found.trip.cloudTripId) return found
  return null
}

async function listCatalog() {
  if (!isCloud()) {
    const result = await listTrips()
    return {
      trips: (result.trips || []).map((trip) => Object.assign({}, trip, {
        pendingUpload: !trip.cloudTripId,
      })),
      fromCache: !!result.fromCache,
    }
  }
  let cloudTrips = []
  let fromCache = false
  let cloudError = null
  try {
    const result = await listTrips()
    cloudTrips = result.trips || []
    fromCache = !!result.fromCache
  } catch (error) {
    cloudError = error
  }
  const pending = visibleTrips(localStore.listUnuploaded().map((item) => Object.assign({}, item.trip, {
    pendingUpload: true,
  })))
  if (cloudError && !cloudTrips.length && !pending.length) throw cloudError
  return { trips: cloudTrips.concat(pending), fromCache }
}

async function ensureUserOnCloud() {
  const current = wx.getStorageSync('user') || {}
  if (current.cloudUploaded && current.openid) return false
  const saved = await login({
    nickName: current.nickName || '微信用户',
    avatarUrl: current.avatarUrl || '',
  })
  const next = Object.assign({}, current, saved, {
    loggedIn: true,
    cloudUploaded: !!(saved && saved.openid),
  })
  wx.setStorageSync('user', next)
  try {
    const app = getApp()
    if (app) app.globalData.user = next
  } catch (error) {}
  return !!next.cloudUploaded && !(current.cloudUploaded && current.openid)
}

async function copyTripToCloud(detail) {
  const trip = detail.trip
  const photos = detail.photos || []
  const created = await cloudStore.createTrip({
    title: trip.title,
    story: trip.story,
    location: trip.location,
    startDate: trip.startDate,
    endDate: trip.endDate,
    coverFilePath: trip.coverMode === 'upload' ? (trip.coverFileId || '') : '',
    category: trip.category,
    categoryName: trip.categoryName || '',
    categoryColor: trip.categoryColor || '',
    photos: photos.map((photo) => ({
      filePath: photo.fileId,
      livePath: photo.liveFileId || '',
      posterPath: photo.posterFileId || '',
      kind: photo.kind || 'image',
    })),
  })
  const loaded = await cloudStore.getTrip(created._id)
  const savedPhotos = (loaded && loaded.photos) || []
  for (let i = 0; i < photos.length; i += 1) {
    if (!photos[i].caption || !savedPhotos[i]) continue
    await cloudStore.updatePhoto(savedPhotos[i]._id, { caption: photos[i].caption })
  }
  if (trip.coverMode === 'photo') {
    const index = photos.findIndex((photo) => photo._id === trip.coverPhotoId)
    const cloudPhoto = savedPhotos[index]
    if (cloudPhoto) {
      await cloudStore.updateTrip(created._id, {
        title: trip.title,
        story: trip.story,
        location: trip.location,
        startDate: trip.startDate,
        endDate: trip.endDate,
        pendingCover: { type: 'photo', _id: cloudPhoto._id, fileId: cloudPhoto.fileId },
      })
    }
  }
  return created._id
}

async function uploadTrip(localId) {
  if (!isCloud()) throw createError('NO_CLOUD', '还没有连接云开发')
  await ensureWritable()
  const userUploaded = await ensureUserOnCloud()
  const batches = localStore.listUnuploaded().filter((item) => item.trip._id === localId)
  if (!batches.length) return { tripCount: 0, userUploaded }
  const cloudId = await copyTripToCloud(batches[0])
  localStore.markUploaded(localId, cloudId)
  invalidate()
  return { tripCount: 1, userUploaded }
}

async function uploadYear(year) {
  if (!isCloud()) throw createError('NO_CLOUD', '还没有连接云开发')
  await ensureWritable()
  const userUploaded = await ensureUserOnCloud()
  const yearText = String(year)
  const batches = localStore.listUnuploaded().filter((item) => String(item.trip.startDate || '').slice(0, 4) === yearText)
  let tripCount = 0
  for (let i = 0; i < batches.length; i += 1) {
    const cloudId = await copyTripToCloud(batches[i])
    localStore.markUploaded(batches[i].trip._id, cloudId)
    tripCount += 1
  }
  invalidate()
  return { tripCount, userUploaded }
}

async function getTrip(id) {
  const local = await localOnlyTrip(id)
  if (local) return { detail: visibleDetail(local), fromCache: false }
  return readOrCache('trip:' + id, async () => {
    const detail = await api().getTrip(id)
    if (detail) cache.details[id] = detail
    return { detail, fromCache: false }
  }, () => (cache.details[id] ? { detail: cache.details[id] } : null)).then((result) => ({
    detail: visibleDetail(result.detail),
    fromCache: !!result.fromCache,
  }))
}

async function getPhoto(id) {
  const local = await localOnlyPhoto(id)
  if (local) return { found: visibleFound(local), fromCache: false }
  return readOrCache('photo:' + id, async () => {
    const found = await api().getPhoto(id)
    if (found) cache.photos[id] = found
    return { found, fromCache: false }
  }, () => (cache.photos[id] ? { found: cache.photos[id] } : null)).then((result) => ({
    found: visibleFound(result.found),
    fromCache: !!result.fromCache,
  }))
}

async function createTrip(payload) {
  await ensureWritable()
  const trip = await api().createTrip(payload)
  invalidate()
  return trip
}

async function updateTrip(id, payload) {
  if (await localOnlyTrip(id)) return localStore.updateTrip(id, payload)
  await ensureWritable()
  const trip = await api().updateTrip(id, payload)
  invalidate()
  return trip
}

async function deleteTrip(id) {
  if (await localOnlyTrip(id)) return localStore.deleteTrip(id)
  await ensureWritable()
  await api().deleteTrip(id)
  invalidate()
}

async function addPhotos(tripId, payloads, onProgress) {
  const list = payloads || []
  if (!list.length) return { photos: [], failedCount: 0, failed: [] }
  if (await localOnlyTrip(tripId) || !isCloud()) {
    const photos = []
    for (let i = 0; i < list.length; i += 1) {
      photos.push(await localStore.addPhoto(tripId, list[i]))
      if (onProgress) onProgress(i + 1, list.length)
    }
    invalidate()
    return { photos, failedCount: 0, failed: [] }
  }
  await ensureWritable()
  const result = await cloudStore.addPhotos(tripId, list, onProgress)
  invalidate()
  return result
}

async function addPhoto(tripId, payload) {
  if (await localOnlyTrip(tripId)) return localStore.addPhoto(tripId, payload)
  await ensureWritable()
  const photo = await api().addPhoto(tripId, payload)
  invalidate()
  return photo
}

async function updatePhoto(id, payload) {
  if (await localOnlyPhoto(id)) return localStore.updatePhoto(id, payload)
  await ensureWritable()
  const photo = await api().updatePhoto(id, payload)
  invalidate()
  return photo
}

async function reorderPhotos(tripId, ids) {
  if (await localOnlyTrip(tripId)) return localStore.reorderPhotos(tripId, ids)
  await ensureWritable()
  const result = await api().reorderPhotos(tripId, ids)
  invalidate()
  return result
}

async function deletePhoto(id) {
  if (await localOnlyPhoto(id)) return localStore.deletePhoto(id)
  await ensureWritable()
  const result = await api().deletePhoto(id)
  invalidate()
  return result
}

async function stats() {
  const result = await listCatalog()
  const trips = result.trips || []
  const photoCount = trips.reduce((sum, trip) => sum + (trip.photoCount || 0), 0)
  return {
    tripCount: trips.length,
    photoCount,
    fromCache: !!result.fromCache,
  }
}

async function callPerm(data) {
  const res = await wx.cloud.callFunction({ name: 'login', data })
  const result = res && res.result
  if (!result || result.error) throw createError('FORBIDDEN', (result && result.error) || '没有权限')
  return result
}

async function refreshRole() {
  const user = currentUser()
  if (!user || !isCloud()) return user
  try {
    const result = await callPerm({ action: 'me' })
    const next = Object.assign({}, user, {
      role: result.role || user.role || 'guest',
      openid: result.openid || user.openid,
    })
    wx.setStorageSync('user', next)
    const app = getApp()
    if (app) app.globalData.user = next
    return next
  } catch (error) {
    return user
  }
}

async function setTripCategory(id, category, meta) {
  const user = currentUser()
  if (!isSuper(user && user.openid)) throw createError('FORBIDDEN', '没有权限')
  const next = cleanCategoryId(typeof category === 'object' ? category.id : category)
  const info = {
    name: (meta && meta.name) || (typeof category === 'object' ? category.name : '') || '',
    color: (meta && meta.color) || (typeof category === 'object' ? category.color : '') || '',
  }
  const local = await localOnlyTrip(id)
  if (local || !isCloud()) {
    const trip = localStore.setTripCategory(id, next, info)
    invalidate()
    return trip
  }
  await ensureWritable()
  try {
    await cloudStore.setTripCategory(id, next, info)
  } catch (error) {
    const result = await callPerm({
      action: 'setCategory',
      id,
      category: next,
      categoryName: info.name,
      categoryColor: info.color,
    })
    if (!result || result.category !== next) throw createError('FORBIDDEN', '没有改成')
  }
  invalidate()
  return { _id: id, category: next }
}

function savedCategory(raw) {
  if (!raw) return null
  const id = raw.id || raw._id
  if (!id) return null
  return {
    id,
    name: raw.name,
    color: raw.color,
    sort: raw.sort || Date.now(),
  }
}

async function listCategories() {
  const local = localStore.listCategories()
  if (!isCloud()) return mergeCategories(local)
  let saved = []
  try {
    const result = await callPerm({ action: 'listCategories' })
    if (result && Array.isArray(result.categories)) saved = result.categories
  } catch (error) {}
  if (!saved.length) {
    try {
      saved = await cloudStore.listCategories()
    } catch (error) {
      saved = []
    }
  }
  return mergeCategories(saved.concat(local))
}

async function addCategory(name, color) {
  const user = currentUser()
  if (!isSuper(user && user.openid)) throw createError('FORBIDDEN', '没有权限')
  const checked = checkCategory(name, color)
  if (!checked.ok) throw createError('INVALID', checked.error)
  const existing = await listCategories()
  if (existing.some((item) => item.name === checked.name)) throw createError('INVALID', '已经有这个分类')
  if (!isCloud()) return localStore.addCategory(checked.name, checked.color)
  await ensureWritable()
  let created = null
  try {
    created = savedCategory(await cloudStore.addCategory(checked.name, checked.color))
  } catch (error) {}
  if (!created) {
    try {
      const result = await callPerm({
        action: 'addCategory',
        name: checked.name,
        color: checked.color,
      })
      created = savedCategory(result && result.category)
    } catch (error) {}
  }
  if (created) return localStore.addCategory(created.name, created.color, created.id)
  return localStore.addCategory(checked.name, checked.color)
}

async function setTripAccess(id, access) {
  if (!isAdmin(currentUser())) throw createError('FORBIDDEN', '没有权限')
  if (access !== 'normal' && access !== 'hidden') throw createError('INVALID', '权限不对')
  const local = await localOnlyTrip(id)
  if (local || !isCloud()) {
    const trip = localStore.setTripAccess(id, access)
    invalidate()
    return trip
  }
  const result = await callPerm({ action: 'setAccess', kind: 'trip', id, access })
  invalidate()
  return result
}

async function setPhotoAccess(id, access) {
  if (!isAdmin(currentUser())) throw createError('FORBIDDEN', '没有权限')
  if (access !== 'normal' && access !== 'hidden') throw createError('INVALID', '权限不对')
  const local = await localOnlyPhoto(id)
  if (local || !isCloud()) {
    const photo = localStore.setPhotoAccess(id, access)
    invalidate()
    return photo
  }
  const result = await callPerm({ action: 'setAccess', kind: 'photo', id, access })
  invalidate()
  return result
}

async function listUsers() {
  const user = currentUser()
  if (!isSuper(user && user.openid)) throw createError('FORBIDDEN', '没有权限')
  return callPerm({ action: 'listUsers' })
}

async function setUserRole(openid, role) {
  const user = currentUser()
  if (!isSuper(user && user.openid)) throw createError('FORBIDDEN', '没有权限')
  return callPerm({ action: 'setRole', openid, role: role === 'admin' ? 'admin' : 'guest' })
}

module.exports = {
  isCloud,
  login,
  listTrips,
  listCatalog,
  uploadTrip,
  uploadYear,
  getTrip,
  getPhoto,
  createTrip,
  updateTrip,
  deleteTrip,
  addPhoto,
  addPhotos,
  updatePhoto,
  reorderPhotos,
  deletePhoto,
  stats,
  refreshRole,
  setTripAccess,
  setPhotoAccess,
  setTripCategory,
  listCategories,
  addCategory,
  listUsers,
  setUserRole,
  getCatalogStamp,
}
