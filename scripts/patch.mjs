// 精确补丁：只改两处，且都做锚点断言，避免版本漂移时改坏应用。
export const MAIN_MARKER = '/*any-listen-wallpaper*/'
export const REQUIRE_LINE = `${MAIN_MARKER}require("./wallpaper-host");\n`

const WEBGL_OLD = 'webgl: false'
const WEBGL_NEW = 'webgl: true '

export function countOccurrences(haystack, needle) {
  let count = 0
  let index = 0
  for (;;) {
    index = haystack.indexOf(needle, index)
    if (index === -1) return count
    count++
    index += needle.length
  }
}

/** patch main.js：开启主窗口 WebGL，并在文件顶部 require 宿主模块。 */
export function patchMainJs(source) {
  // 幂等：已经注入过且只剩歌词窗的 webgl: false，就原样返回。
  if (source.includes(REQUIRE_LINE.trim()) && countOccurrences(source, WEBGL_OLD) === 1) return source

  const occurrences = []
  let index = -1
  while ((index = source.indexOf(WEBGL_OLD, index + 1)) !== -1) occurrences.push(index)
  if (occurrences.length !== 2) {
    throw new Error(`main.js 锚点异常：期望 2 处 "webgl: false"，实际 ${occurrences.length}`)
  }
  const mainWindowAt = occurrences[0]
  const context = source.slice(Math.max(0, mainWindowAt - 3000), mainWindowAt)
  if (!context.includes('view-main.preload.js')) {
    throw new Error('main.js 第一处 webgl 不在主窗口上下文，拒绝修改')
  }

  // 先做等长替换（此时索引仍有效），再插入 require，避免插入导致偏移。
  let out = source.slice(0, mainWindowAt) + WEBGL_NEW + source.slice(mainWindowAt + WEBGL_OLD.length)
  if (!out.includes(REQUIRE_LINE.trim())) {
    const firstNewline = out.indexOf('\n')
    if (firstNewline === -1) throw new Error('main.js 结构异常：没有换行')
    out = out.slice(0, firstNewline + 1) + REQUIRE_LINE + out.slice(firstNewline + 1)
  }
  return out
}

export function verifyMainJs(source) {
  const errors = []
  if (!source.includes(REQUIRE_LINE.trim())) errors.push('缺少 wallpaper-host require')
  if (!source.includes(WEBGL_NEW)) errors.push('主窗口 webgl 未开启')
  if (countOccurrences(source, WEBGL_OLD) !== 1) errors.push('主窗口 webgl 锚点数量异常')
  return errors
}

/** patch index.html：注入 token、early.js、样式与入口模块。 */
export function patchIndexHtml(html, { token, version = '1.0.0' }) {
  if (!token) throw new Error('缺少 token')
  if (html.includes('we-wallpaper-boot')) return html
  if (!html.includes('<head>')) throw new Error('index.html 缺少 <head>')
  if (!html.includes('</body>')) throw new Error('index.html 缺少 </body>')

  const headInjection =
    `<!--we-wallpaper-boot--><script>window.__WE_TOKEN__=${JSON.stringify(token)};` +
    `window.__WE_VERSION__=${JSON.stringify(version)};</script>` +
    `<script src="./wallpaper/early.js"></script>` +
    `<link rel="stylesheet" href="./wallpaper/style.css">`

  const bodyInjection = `<script type="module" src="./wallpaper/main.js"></script>`

  let out = html.replace('<head>', '<head>' + headInjection)
  out = out.replace('</body>', bodyInjection + '</body>')
  return out
}

export function verifyIndexHtml(html) {
  const errors = []
  if (!html.includes('we-wallpaper-boot')) errors.push('缺少注入标记')
  if (!html.includes('./wallpaper/early.js')) errors.push('缺少 early.js')
  if (!html.includes('./wallpaper/main.js')) errors.push('缺少 main.js')
  if (!html.includes('__WE_TOKEN__')) errors.push('缺少 token')
  return errors
}
