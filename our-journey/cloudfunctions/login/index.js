const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const SUPER_OPENID = 'of_cmxnZnDVb6aXZKS91q-stvoOs'

function roleFor(openid, prev) {
  if (openid === SUPER_OPENID) return 'admin'
  if (prev && (prev.role === 'admin' || prev.role === 'guest')) return prev.role
  return 'guest'
}

async function callerRole(users, openid) {
  if (openid === SUPER_OPENID) return 'admin'
  const found = await users.where({ openid }).limit(1).get()
  const row = found.data && found.data[0]
  return row && row.role === 'admin' ? 'admin' : 'guest'
}

async function findUsers(users, openid) {
  const db = cloud.database()
  const command = db.command
  const found = await users.where(command.or([
    { _openid: openid },
    { openid },
    { wechatId: openid },
  ])).limit(100).get()
  return (found.data || []).slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
}

exports.main = async (event) => {
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID
  if (!openid) return { user: null, error: '没有拿到微信身份' }
  const db = cloud.database()
  const users = db.collection('users')
  const action = event && event.action

  if (action === 'me') {
    const rows = await findUsers(users, openid)
    return { openid, role: roleFor(openid, rows[0]) }
  }

  if (action === 'listUsers') {
    if (openid !== SUPER_OPENID) return { error: '没有权限' }
    const found = await users.limit(100).get()
    const list = (found.data || []).map((item) => ({
      id: item._id,
      openid: item.openid || item.wechatId || item._openid || '',
      nickName: item.nickName || '',
      role: item.openid === SUPER_OPENID || item._openid === SUPER_OPENID ? 'admin' : (item.role === 'admin' ? 'admin' : 'guest'),
      super: (item.openid || item._openid) === SUPER_OPENID,
    })).filter((item) => item.openid)
    return { users: list }
  }

  if (action === 'setRole') {
    if (openid !== SUPER_OPENID) return { error: '没有权限' }
    const target = event.openid ? String(event.openid) : ''
    const role = event.role === 'admin' ? 'admin' : 'guest'
    if (!target) return { error: '没有这个用户' }
    if (target === SUPER_OPENID) return { error: '超级用户保持管理员' }
    const rows = await findUsers(users, target)
    if (!rows.length) return { error: '没有这个用户' }
    await users.doc(rows[0]._id).update({ data: { role, openid: target, wechatId: target, updatedAt: Date.now() } })
    return { ok: true, openid: target, role }
  }

  if (action === 'getSplash') {
    try {
      const found = await db.collection('config').where({ key: 'splash' }).limit(1).get()
      const row = found.data && found.data[0]
      return { splashFileId: (row && row.fileId) || '' }
    } catch (error) {
      return { splashFileId: '' }
    }
  }

  if (action === 'setSplash') {
    const fileId = event.fileId ? String(event.fileId) : ''
    if (fileId && fileId.indexOf('cloud://') !== 0) return { error: '没有这张图' }
    try {
      await db.createCollection('config')
    } catch (error) {}
    const found = await db.collection('config').where({ key: 'splash' }).limit(1).get()
    const row = found.data && found.data[0]
    const data = { key: 'splash', fileId, updatedAt: Date.now(), openid }
    if (row) await db.collection('config').doc(row._id).update({ data })
    else await db.collection('config').add({ data })
    return { ok: true, splashFileId: fileId }
  }

  if (action === 'listCategories') {
    try {
      const found = await db.collection('categories').limit(100).get()
      const categories = (found.data || []).map((item) => ({
        id: item._id,
        name: item.name,
        color: item.color,
        sort: item.sort || item.createdAt || 0,
      }))
      return { categories }
    } catch (error) {
      return { categories: [] }
    }
  }

  if (action === 'addCategory') {
    if (openid !== SUPER_OPENID) return { error: '没有权限' }
    const name = event.name ? String(event.name).trim().slice(0, 20) : ''
    const color = event.color ? String(event.color).toLowerCase() : ''
    if (!name) return { error: '请写分类名字' }
    if (!/^#[0-9a-f]{6}$/.test(color)) return { error: '请选一个颜色' }
    const sort = Date.now()
    try {
      await db.createCollection('categories')
    } catch (error) {}
    const added = await db.collection('categories').add({
      data: { name, color, sort, createdAt: sort },
    })
    if (!added || !added._id) return { error: '没有加上' }
    return { ok: true, category: { id: added._id, name, color, sort } }
  }

  if (action === 'setCategory') {
    if (openid !== SUPER_OPENID) return { error: '没有权限' }
    const id = event.id ? String(event.id) : ''
    if (!id) return { error: '没有这段旅程' }
    const raw = event.category ? String(event.category) : ''
    const category = raw === 'together' || raw === 'solo' || /^[A-Za-z0-9_-]{1,64}$/.test(raw) ? raw : ''
    if (!category) return { error: '没有这个分类' }
    const categoryName = event.categoryName ? String(event.categoryName).slice(0, 20) : ''
    const categoryColor = event.categoryColor && /^#[0-9a-fA-F]{6}$/.test(event.categoryColor) ? String(event.categoryColor).toLowerCase() : ''
    await db.collection('trips').doc(id).update({ data: { category, categoryName, categoryColor } })
    return { ok: true, id, category }
  }

  if (action === 'setAccess') {
    const role = await callerRole(users, openid)
    if (role !== 'admin') return { error: '没有权限' }
    const access = event.access === 'hidden' ? 'hidden' : 'normal'
    const id = event.id ? String(event.id) : ''
    if (!id) return { error: '没有这条内容' }
    const collection = event.kind === 'photo' ? 'photos' : 'trips'
    await db.collection(collection).doc(id).update({ data: { access } })
    return { ok: true, id, access }
  }

  const now = Date.now()
  const rows = await findUsers(users, openid)
  const incomingNick = event && event.nickName ? String(event.nickName).slice(0, 32) : ''
  const incomingAvatar = event && event.avatarUrl ? String(event.avatarUrl) : ''
  const anonNick = !incomingNick || incomingNick === '微信用户'
  const anonAvatar = !incomingAvatar || incomingAvatar.indexOf('POgEwh4mIHO4nibH0KlMECN') >= 0
  const prev = rows[0]
  const nickName = anonNick ? ((prev && prev.nickName) || '微信用户') : incomingNick
  const avatarUrl = anonAvatar ? ((prev && prev.avatarUrl) || '') : incomingAvatar
  const role = roleFor(openid, prev)
  const profile = { nickName, avatarUrl, openid, wechatId: openid, role, updatedAt: now }
  let id = ''
  if (prev) {
    id = prev._id
    await users.doc(id).update({ data: profile })
    const extras = rows.slice(1)
    for (let i = 0; i < extras.length; i += 1) {
      await users.doc(extras[i]._id).remove()
    }
  } else {
    const added = await users.add({
      data: Object.assign({ createdAt: now }, profile),
    })
    id = added._id
  }
  return {
    user: {
      openid,
      wechatId: openid,
      nickName,
      avatarUrl,
      role,
      loggedIn: true,
      guest: false,
      id,
    },
  }
}
