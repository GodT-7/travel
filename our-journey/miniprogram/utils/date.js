function pad(value) {
  return String(value).padStart(2, '0')
}

function formatDot(iso) {
  if (!iso) return ''
  const parts = String(iso).split('-')
  if (parts.length !== 3) return String(iso)
  return parts[0] + '.' + parts[1] + '.' + parts[2]
}

function formatRange(start, end) {
  if (!start) return ''
  if (!end || start === end) return formatDot(start)
  const startParts = String(start).split('-')
  const endParts = String(end).split('-')
  if (startParts.length !== 3 || endParts.length !== 3) {
    return formatDot(start) + ' – ' + formatDot(end)
  }
  const startText = formatDot(start)
  if (startParts[0] === endParts[0]) {
    return startText + ' – ' + endParts[1] + '.' + endParts[2]
  }
  return startText + ' – ' + formatDot(end)
}

function formatMeta(trip) {
  const dateText = formatRange(trip.startDate, trip.endDate)
  if (trip.location) return dateText + ' · ' + trip.location
  return dateText
}

function formatUploaded(value) {
  if (value instanceof Date) value = value.getTime()
  const time = Number(value)
  if (!time) return ''
  const date = new Date(time)
  if (Number.isNaN(date.getTime())) return ''
  return date.getFullYear()
    + '.' + pad(date.getMonth() + 1)
    + '.' + pad(date.getDate())
    + ' ' + pad(date.getHours())
    + ':' + pad(date.getMinutes())
    + ':' + pad(date.getSeconds())
}

function uploadStamp(photo) {
  if (!photo || photo.kind === 'video') return ''
  return formatUploaded(photo.uploadedAt) || formatUploaded(photo.createdAt)
}

function todayString(date) {
  const current = date || new Date()
  return current.getFullYear() + '-' + pad(current.getMonth() + 1) + '-' + pad(current.getDate())
}

module.exports = {
  formatDot,
  formatRange,
  formatMeta,
  todayString,
  formatUploaded,
  uploadStamp,
}
