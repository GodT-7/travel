function createError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function isMissingDoc(error) {
  const msg = String((error && (error.errMsg || error.message)) || '').toLowerCase()
  return msg.indexOf('not exist') >= 0
    || msg.indexOf('does not exist') >= 0
    || msg.indexOf('cannot find') >= 0
    || msg.indexOf('找不到') >= 0
}

function isMissingCollection(error) {
  const msg = String((error && (error.errMsg || error.message)) || '').toLowerCase()
  return msg.indexOf('collection') >= 0 && msg.indexOf('not exist') >= 0
}

module.exports = {
  createError,
  isMissingDoc,
  isMissingCollection,
}
