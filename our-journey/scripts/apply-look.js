const fs = require('fs')
const path = require('path')

function walk(dir, out) {
  fs.readdirSync(dir).forEach((name) => {
    const full = path.join(dir, name)
    if (fs.statSync(full).isDirectory()) walk(full, out)
    else out.push(full)
  })
}

const root = path.join(__dirname, '..', 'miniprogram')
const files = []
walk(root, files)
files.filter((file) => file.endsWith('.wxss')).forEach((file) => {
  const text = fs.readFileSync(file, 'utf8')
  const next = text.replace(/font-size:\s*([0-9.]+)rpx/g, 'font-size: calc($1rpx * var(--fs, 1))')
  if (next !== text) fs.writeFileSync(file, next)
})
files.filter((file) => file.endsWith('.wxml')).forEach((file) => {
  let text = fs.readFileSync(file, 'utf8')
  if (text.includes('has-bg')) return
  if (!text.includes('class="charm-root"')) return
  text = text.replace('class="charm-root"', "class=\"charm-root {{hasBg ? 'has-bg' : ''}}\"")
  if (file.endsWith(path.join('trip', 'trip.wxml'))) {
    text = text.replace(
      "page-style=\"{{dragging ? 'overflow: hidden;' : ''}}\"",
      "page-style=\"{{pageStyle}}{{dragging ? 'overflow: hidden;' : ''}}\""
    )
  } else if (!text.includes('<page-meta')) {
    text = '<page-meta page-style="{{pageStyle}}" />\n' + text
  }
  fs.writeFileSync(file, text)
  console.log('wxml', path.relative(root, file))
})
console.log('done')
