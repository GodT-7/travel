function mapPool(items, limit, worker) {
  const list = items || []
  const size = Math.max(1, Math.min(limit || 1, list.length || 1))
  let cursor = 0
  async function run() {
    while (cursor < list.length) {
      const index = cursor
      cursor += 1
      await worker(list[index], index)
    }
  }
  if (!list.length) return Promise.resolve()
  const tasks = []
  for (let i = 0; i < size; i += 1) tasks.push(run())
  return Promise.all(tasks)
}

module.exports = { mapPool }
