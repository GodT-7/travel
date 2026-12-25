const { sortPhotos, assignUploadCover, assignPhotoCover, touchTrip } = require('../utils/cover')
const { validateTrip, validateCaption } = require('../utils/validate')
const { createError, isMissingDoc, isMissingCollection } = require('./errors')
const { cleanCategoryId } = require('../utils/categories')
const { mapPool } = require('../utils/pool')
const { queueDisplayPoster, discardLocal } = require('../utils/media')

function database() {
  return wx.cloud.database()
}

function invalid(message) {
  return createError('INVALID', message)
}

function extFrom(path) {
  const match = String(path || '').toLowerCase().match(/\.([a-z0-9]+)$/)
  if (!match) return 'jpg'
  return match[1] === 'jpeg' ? 'jpg' : match[1]
}

function uploadLocal(filePath, folder, ext) {
  const cloudPath = folder + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + (ext || extFrom(filePath))
  return wx.cloud.uploadFile({ cloudPath, filePath }).then((res) => res.fileID)
}

async function uploadIncomingItem(item) {
  let posterPath = item.posterPath || ''
  if (item.kind !== 'video') {
    const made = await queueDisplayPoster(item.filePath)
    if (made) posterPath = made
  }
  const fileId = await uploadLocal(item.filePath, item.kind === 'video' ? 'videos' : 'photos', item.ext)
  let liveFileId = ''
  let posterFileId = ''
  try {
    if (item.livePath) liveFileId = await uploadLocal(item.livePath, 'live')
    if (posterPath) posterFileId = await uploadLocal(posterPath, 'posters', 'jpg')
  } catch (error) {
    await deleteCloudFile(fileId)
    await deleteCloudFile(liveFileId)
    throw error
  }
  return {
    fileId,
    liveFileId,
    posterFileId,
    kind: item.kind === 'video' ? 'video' : 'image',
    caption: item.caption || '',
    localPaths: [item.filePath, item.livePath, posterPath].filter(Boolean),
  }
}

async function uploadIncoming(items, onProgress) {
  const list = items || []
  const results = new Array(list.length)
  let done = 0
  async function one(index) {
    try {
      results[index] = { ok: true, value: await uploadIncomingItem(list[index]) }
    } catch (error) {
      results[index] = { ok: false, error }
    }
    done += 1
    if (onProgress) onProgress(done, list.length)
  }
  const videos = []
  const images = []
  list.forEach((item, index) => {
    if (item && item.kind === 'video') videos.push(index)
    else images.push(index)
  })
  for (let i = 0; i < videos.length; i += 1) await one(videos[i])
  await mapPool(images, 3, (index) => one(index))
  return results
}

function deleteCloudFile(fileId) {
  if (!fileId || String(fileId).indexOf('cloud://') !== 0) return Promise.resolve()
  return wx.cloud.deleteFile({ fileList: [fileId] }).catch(() => {})
}

function tripData(trip) {
  return {
    title: trip.title,
    story: trip.story || '',
    startDate: trip.startDate,
    endDate: trip.endDate,
    location: trip.location || '',
    coverMode: trip.coverMode || 'auto',
    coverFileId: trip.coverFileId || '',
    coverPhotoId: trip.coverPhotoId || '',
    listCoverFileId: trip.listCoverFileId || '',
    photoCount: trip.photoCount || 0,
    access: trip.access === 'hidden' ? 'hidden' : 'normal',
    category: cleanCategoryId(trip.category),
    categoryName: trip.categoryName || '',
    categoryColor: trip.categoryColor || '',
    createdAt: trip.createdAt || Date.now(),
    updatedAt: trip.updatedAt || Date.now(),
  }
}

async function fetchAll(name, where) {
  const collection = database().collection(name)
  const scoped = where ? collection.where(where) : collection
  try {
    const countRes = await scoped.count()
    const total = countRes.total || 0
    const batch = 20
    const tasks = []
    for (let skip = 0; skip < total; skip += batch) {
      const page = where ? collection.where(where) : collection
      tasks.push(page.skip(skip).limit(batch).get())
    }
    if (!tasks.length) return []
    const pages = await Promise.all(tasks)
    return pages.reduce((all, page) => all.concat(page.data || []), [])
  } catch (error) {
    if (isMissingCollection(error)) return []
    throw error
  }
}

async function listTrips() {
  const trips = await fetchAll('trips')
  return trips.map((trip) => Object.assign({}, trip, { _id: trip._id }))
}

async function getTrip(id) {
  try {
    const res = await database().collection('trips').doc(id).get()
    if (!res.data) return null
    const trip = Object.assign({}, res.data, { _id: res.data._id || id })
    const photos = sortPhotos(await fetchAll('photos', { tripId: id }))
    return { trip, photos }
  } catch (error) {
    if (isMissingDoc(error)) return null
    throw error
  }
}

async function getPhoto(id) {
  try {
    const res = await database().collection('photos').doc(id).get()
    if (!res.data) return null
    const photo = Object.assign({}, res.data, { _id: res.data._id || id })
    const detail = await getTrip(photo.tripId)
    if (!detail) return null
    return { photo, trip: detail.trip }
  } catch (error) {
    if (isMissingDoc(error)) return null
    throw error
  }
}

async function createTrip(payload) {
  const checked = validateTrip(payload)
  if (!checked.ok) throw invalid(checked.errors[0])
  const uploaded = []
  let tripId = ''
  try {
    let coverFileId = ''
    if (payload.coverFilePath) {
      coverFileId = await uploadLocal(payload.coverFilePath, 'covers')
      uploaded.push(coverFileId)
    }
    const incoming = payload.photos || []
    const prepared = await uploadIncoming(incoming, payload.onProgress)
    const photoFiles = []
    const liveFiles = []
    const posterFiles = []
    const kinds = []
    const captions = []
    prepared.forEach((result) => {
      if (!result || !result.ok) return
      photoFiles.push(result.value.fileId)
      liveFiles.push(result.value.liveFileId || '')
      posterFiles.push(result.value.posterFileId || '')
      kinds.push(result.value.kind)
      captions.push(result.value.caption || '')
      uploaded.push(result.value.fileId)
      if (result.value.liveFileId) uploaded.push(result.value.liveFileId)
      if (result.value.posterFileId) uploaded.push(result.value.posterFileId)
    })
    if (incoming.length && !photoFiles.length) {
      const error = prepared.filter((item) => item && !item.ok)[0]
      throw (error && error.error) || new Error('没有上传成功')
    }
    const failedCount = incoming.length - photoFiles.length
    const now = Date.now()
    let trip = {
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
      category: cleanCategoryId(payload.category),
      categoryName: payload.categoryName || '',
      categoryColor: payload.categoryColor || '',
      createdAt: now,
      updatedAt: now,
    }
    if (coverFileId) trip = assignUploadCover(trip, coverFileId)
    const added = await database().collection('trips').add({ data: tripData(trip) })
    tripId = added._id
    const photos = []
    for (let i = 0; i < photoFiles.length; i += 1) {
      const photo = {
        tripId,
        fileId: photoFiles[i],
        liveFileId: liveFiles[i] || '',
        posterFileId: posterFiles[i] || '',
        kind: kinds[i],
        caption: captions[i] || '',
        sort: i + 1,
        createdAt: now + i,
        uploadedAt: kinds[i] === 'video' ? 0 : Date.now(),
      }
      const photoAdded = await database().collection('photos').add({ data: photo })
      photos.push(Object.assign({ _id: photoAdded._id }, photo))
    }
    const finalTrip = touchTrip(Object.assign({ _id: tripId }, trip), photos, now)
    await database().collection('trips').doc(tripId).update({ data: tripData(finalTrip) })
    prepared.forEach((result) => {
      if (!result || !result.ok || !result.value) return
      ;(result.value.localPaths || []).forEach(discardLocal)
    })
    return Object.assign({ _id: tripId, failedCount }, finalTrip)
  } catch (error) {
    if (tripId) {
      await database().collection('trips').doc(tripId).remove().catch(() => {})
      const leftover = await fetchAll('photos', { tripId }).catch(() => [])
      for (let i = 0; i < leftover.length; i += 1) {
        await database().collection('photos').doc(leftover[i]._id).remove().catch(() => {})
      }
    }
    await Promise.all(uploaded.map((fileId) => deleteCloudFile(fileId)))
    throw error
  }
}

async function updateTrip(id, payload) {
  const checked = validateTrip(payload)
  if (!checked.ok) throw invalid(checked.errors[0])
  const detail = await getTrip(id)
  if (!detail) throw createError('NOT_FOUND', '这段旅程已经不在了')
  let trip = Object.assign({}, detail.trip, checked.value)
  const pending = payload.pendingCover
  let previousUpload = ''
  if (pending && pending.type === 'upload' && pending.filePath) {
    const fileId = await uploadLocal(pending.filePath, 'covers')
    previousUpload = trip.coverMode === 'upload' ? trip.coverFileId : ''
    trip = assignUploadCover(trip, fileId)
  } else if (pending && pending.type === 'photo' && pending._id) {
    previousUpload = trip.coverMode === 'upload' ? trip.coverFileId : ''
    trip = assignPhotoCover(trip, pending)
  }
  trip.updatedAt = Date.now()
  await database().collection('trips').doc(id).update({ data: tripData(trip) })
  if (previousUpload && previousUpload !== trip.coverFileId) await deleteCloudFile(previousUpload)
  return Object.assign({ _id: id }, trip)
}

async function deleteTrip(id) {
  const detail = await getTrip(id)
  if (!detail) throw createError('NOT_FOUND', '这段旅程已经不在了')
  for (let i = 0; i < detail.photos.length; i += 1) {
    await deleteCloudFile(detail.photos[i].fileId)
    await deleteCloudFile(detail.photos[i].liveFileId)
    await deleteCloudFile(detail.photos[i].posterFileId)
    await database().collection('photos').doc(detail.photos[i]._id).remove().catch(() => {})
  }
  if (detail.trip.coverMode === 'upload') await deleteCloudFile(detail.trip.coverFileId)
  await database().collection('trips').doc(id).remove()
  return true
}

async function addPhotos(tripId, payloads, onProgress) {
  const incoming = payloads || []
  const detail = await getTrip(tripId)
  if (!detail) throw createError('NOT_FOUND', '这段旅程已经不在了')
  for (let i = 0; i < incoming.length; i += 1) {
    const caption = validateCaption(incoming[i] && incoming[i].caption)
    if (!caption.ok) throw invalid(caption.errors[0])
    incoming[i].caption = caption.value
    if (!incoming[i].filePath) throw invalid('请先选择一张照片')
  }
  const prepared = await uploadIncoming(incoming, onProgress)
  const maxSort = detail.photos.reduce((max, item) => Math.max(max, item.sort || 0), 0)
  const now = Date.now()
  const made = []
  const failed = []
  prepared.forEach((result, index) => {
    if (!result || !result.ok) {
      failed.push(incoming[index])
      return
    }
    made.push(Object.assign({
      source: incoming[index],
      sort: maxSort + made.length + 1,
      createdAt: now + made.length,
    }, result.value))
  })
  const saved = []
  await mapPool(made, 4, async (item) => {
    const photo = {
      tripId,
      fileId: item.fileId,
      liveFileId: item.liveFileId || '',
      posterFileId: item.posterFileId || '',
      kind: item.kind,
      caption: item.caption || '',
      sort: item.sort,
      access: 'normal',
      createdAt: item.createdAt,
      uploadedAt: item.kind === 'video' ? 0 : Date.now(),
    }
    try {
      const added = await database().collection('photos').add({ data: photo })
      saved.push(Object.assign({ _id: added._id }, photo))
      ;(item.localPaths || []).forEach(discardLocal)
    } catch (error) {
      await deleteCloudFile(photo.fileId)
      await deleteCloudFile(photo.liveFileId)
      await deleteCloudFile(photo.posterFileId)
      failed.push(item.source || item)
    }
  })
  const photos = detail.photos.concat(saved)
  const trip = touchTrip(detail.trip, photos, Date.now())
  await database().collection('trips').doc(tripId).update({ data: tripData(trip) })
  return { photos: saved, failedCount: incoming.length - saved.length, failed }
}

async function addPhoto(tripId, payload) {
  const result = await addPhotos(tripId, [payload])
  if (!result.photos.length) throw createError('UNKNOWN', '没有上传成功')
  return result.photos[0]
}

async function updatePhoto(id, payload) {
  const caption = validateCaption(payload && payload.caption)
  if (!caption.ok) throw invalid(caption.errors[0])
  const found = await getPhoto(id)
  if (!found) throw createError('NOT_FOUND', '这张照片已经不在了')
  let fileId = found.photo.fileId
  let liveFileId = found.photo.liveFileId || ''
  let posterFileId = found.photo.posterFileId || ''
  let kind = found.photo.kind === 'video' ? 'video' : 'image'
  let uploaded = ''
  let uploadedLive = ''
  let uploadedPoster = ''
  const previousLive = liveFileId
  const previousPoster = posterFileId
  if (payload.filePath) {
    kind = payload.kind === 'video' ? 'video' : 'image'
    uploaded = await uploadLocal(payload.filePath, kind === 'video' ? 'videos' : 'photos', payload.ext)
    fileId = uploaded
    if (!payload.keepLive) {
      liveFileId = ''
      posterFileId = ''
      if (payload.livePath) {
        uploadedLive = await uploadLocal(payload.livePath, 'live')
        liveFileId = uploadedLive
      }
      if (payload.posterPath) {
        uploadedPoster = await uploadLocal(payload.posterPath, 'posters', 'jpg')
        posterFileId = uploadedPoster
      }
    }
  } else if (payload.posterPath) {
    uploadedPoster = await uploadLocal(payload.posterPath, 'posters', 'jpg')
    posterFileId = uploadedPoster
  }
  const photo = Object.assign({}, found.photo, {
    fileId,
    liveFileId,
    posterFileId,
    kind,
    caption: caption.value,
  })
  if (payload.filePath) photo.uploadedAt = kind === 'video' ? 0 : Date.now()
  const nextData = {
    fileId: photo.fileId,
    liveFileId: photo.liveFileId || '',
    posterFileId: photo.posterFileId || '',
    kind: photo.kind || 'image',
    caption: photo.caption,
    access: photo.access === 'hidden' ? 'hidden' : 'normal',
  }
  if (payload.filePath) nextData.uploadedAt = photo.uploadedAt || 0
  try {
    await database().collection('photos').doc(id).update({
      data: nextData,
    })
    const detail = await getTrip(photo.tripId)
    const photos = detail.photos.map((item) => (item._id === id ? photo : item))
    let trip = detail.trip
    if (trip.coverMode === 'photo' && trip.coverPhotoId === id) trip = assignPhotoCover(trip, photo)
    trip = touchTrip(trip, photos, Date.now())
    await database().collection('trips').doc(photo.tripId).update({ data: tripData(trip) })
    if (uploaded && uploaded !== found.photo.fileId) await deleteCloudFile(found.photo.fileId)
    if (payload.filePath && previousLive && previousLive !== liveFileId) await deleteCloudFile(previousLive)
    if (previousPoster && previousPoster !== posterFileId && (payload.posterPath || (payload.filePath && !payload.keepLive))) await deleteCloudFile(previousPoster)
    return photo
  } catch (error) {
    if (uploaded) await deleteCloudFile(uploaded)
    if (uploadedLive) await deleteCloudFile(uploadedLive)
    if (uploadedPoster) await deleteCloudFile(uploadedPoster)
    throw error
  }
}

async function reorderPhotos(tripId, ids) {
  const detail = await getTrip(tripId)
  if (!detail) throw createError('NOT_FOUND', '这段旅程已经不在了')
  const byId = {}
  detail.photos.forEach((item) => { byId[item._id] = item })
  const ordered = []
  ;(ids || []).forEach((id) => {
    if (byId[id]) ordered.push(Object.assign({}, byId[id]))
  })
  detail.photos.forEach((item) => {
    if (!ordered.some((photo) => photo._id === item._id)) ordered.push(Object.assign({}, item))
  })
  for (let i = 0; i < ordered.length; i += 1) {
    ordered[i].sort = i + 1
    await database().collection('photos').doc(ordered[i]._id).update({ data: { sort: i + 1 } })
  }
  const trip = touchTrip(detail.trip, ordered, Date.now())
  await database().collection('trips').doc(tripId).update({ data: tripData(trip) })
  return true
}

async function deletePhoto(id) {
  const found = await getPhoto(id)
  if (!found) throw createError('NOT_FOUND', '这张照片已经不在了')
  await database().collection('photos').doc(id).remove()
  const detail = await getTrip(found.photo.tripId)
  const photos = detail.photos.filter((item) => item._id !== id)
  const trip = touchTrip(detail.trip, photos, Date.now())
  await database().collection('trips').doc(found.photo.tripId).update({ data: tripData(trip) })
  await deleteCloudFile(found.photo.fileId)
  await deleteCloudFile(found.photo.liveFileId)
  await deleteCloudFile(found.photo.posterFileId)
  return { tripId: found.photo.tripId }
}

async function setTripCategory(id, category, meta) {
  const next = cleanCategoryId(category)
  const res = await database().collection('trips').doc(id).update({
    data: {
      category: next,
      categoryName: (meta && meta.name) || '',
      categoryColor: (meta && meta.color) || '',
      updatedAt: Date.now(),
    },
  })
  if (res && res.stats && res.stats.updated === 0) throw createError('NOT_FOUND', '没有改成')
  return { _id: id, category: next }
}

async function listCategories() {
  const rows = await fetchAll('categories')
  return rows.map((item) => ({
    id: item._id,
    name: item.name,
    color: item.color,
    sort: item.sort || item.createdAt || 0,
  }))
}

async function addCategory(name, color) {
  const sort = Date.now()
  const added = await database().collection('categories').add({
    data: { name, color, sort, createdAt: sort },
  })
  return { id: added._id, name, color, sort }
}

module.exports = {
  listTrips,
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
  setTripCategory,
  listCategories,
  addCategory,
}
