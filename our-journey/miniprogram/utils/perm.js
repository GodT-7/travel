const SUPER_OPENID = 'of_cmxnZnDVb6aXZKS91q-stvoOs'

function isSuper(openid) {
  return openid === SUPER_OPENID
}

function isAdminRole(role, openid) {
  return isSuper(openid) || role === 'admin'
}

function isAdmin(user) {
  if (!user) return false
  return isAdminRole(user.role, user.openid)
}

function roleFor(openid, prev) {
  if (isSuper(openid)) return 'admin'
  if (prev && (prev.role === 'admin' || prev.role === 'guest')) return prev.role
  return 'guest'
}

module.exports = {
  SUPER_OPENID,
  isSuper,
  isAdminRole,
  isAdmin,
  roleFor,
}
