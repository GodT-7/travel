const { formatRange } = require('./date')

function buildTripText(trip, photos) {
  const lines = []
  lines.push('标题：' + (trip.title || ''))
  lines.push('时间：' + formatRange(trip.startDate, trip.endDate))
  if (trip.location) lines.push('地点：' + trip.location)
  if (trip.story) {
    lines.push('')
    lines.push('想说的话：')
    lines.push(trip.story)
  }
  if (photos && photos.length) {
    lines.push('')
    lines.push('照片：')
    photos.forEach((photo, index) => {
      lines.push((index + 1) + '. ' + photo.exportName)
      if (photo.caption) lines.push('   简介：' + photo.caption)
    })
  }
  return lines.join('\r\n')
}

module.exports = {
  buildTripText,
}
