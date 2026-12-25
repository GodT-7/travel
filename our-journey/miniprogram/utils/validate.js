const { charCount, stripNewlines, trimEdges } = require('./text')

function validateTrip(input) {
  const source = input || {}
  const title = trimEdges(stripNewlines(source.title))
  const location = trimEdges(source.location)
  const story = trimEdges(source.story)
  const errors = []

  const titleLength = charCount(title)
  if (!titleLength) errors.push('请填写标题')
  else if (titleLength > 30) errors.push('标题最多 30 个字')

  if (!source.startDate || !source.endDate) errors.push('请选择开始和结束日期')
  else if (source.endDate < source.startDate) errors.push('结束日期不能早于开始日期')

  if (charCount(location) > 40) errors.push('地点最多 40 个字')

  return {
    ok: errors.length === 0,
    errors,
    value: {
      title,
      location,
      story,
      startDate: source.startDate || '',
      endDate: source.endDate || '',
    },
  }
}

function validateCaption(input) {
  const caption = trimEdges(input)
  if (charCount(caption) > 200) {
    return { ok: false, errors: ['简介最多 200 个字'], value: caption }
  }
  return { ok: true, errors: [], value: caption }
}

module.exports = {
  validateTrip,
  validateCaption,
}
