function stillFile(photo) {
  if (!photo) return ''
  if (photo.posterFileId) return photo.posterFileId
  return photo.fileId || ''
}

function sortPhotos(photos) {
  return (photos || []).slice().sort((a, b) => {
    if (a.sort !== b.sort) return a.sort - b.sort
    return (a.createdAt || 0) - (b.createdAt || 0)
  })
}

function withListCover(trip, photos) {
  const next = Object.assign({}, trip)
  const sorted = sortPhotos(photos)

  if (next.coverMode === 'upload') {
    next.listCoverFileId = next.coverFileId || ''
    return next
  }

  if (next.coverMode === 'photo') {
    const picked = sorted.filter((item) => item._id === next.coverPhotoId)[0]
    if (picked) {
      next.coverFileId = stillFile(picked)
      next.listCoverFileId = stillFile(picked)
      return next
    }
    if (sorted.length) {
      next.coverPhotoId = sorted[0]._id
      next.coverFileId = stillFile(sorted[0])
      next.listCoverFileId = stillFile(sorted[0])
      return next
    }
    next.coverMode = 'auto'
    next.coverPhotoId = ''
    next.coverFileId = ''
    next.listCoverFileId = ''
    return next
  }

  next.coverMode = 'auto'
  next.coverPhotoId = ''
  next.coverFileId = ''
  next.listCoverFileId = sorted.length ? stillFile(sorted[0]) : ''
  return next
}

function assignUploadCover(trip, fileId) {
  return Object.assign({}, trip, {
    coverMode: 'upload',
    coverPhotoId: '',
    coverFileId: fileId,
    listCoverFileId: fileId,
  })
}

function assignPhotoCover(trip, photo) {
  const still = stillFile(photo)
  return Object.assign({}, trip, {
    coverMode: 'photo',
    coverPhotoId: photo._id,
    coverFileId: still,
    listCoverFileId: still,
  })
}

function touchTrip(trip, photos, now) {
  const next = withListCover(trip, photos)
  next.photoCount = photos.length
  next.updatedAt = now || Date.now()
  return next
}

function hasCover(trip) {
  return !!(trip && trip.listCoverFileId)
}

module.exports = {
  sortPhotos,
  stillFile,
  withListCover,
  assignUploadCover,
  assignPhotoCover,
  touchTrip,
  hasCover,
}
