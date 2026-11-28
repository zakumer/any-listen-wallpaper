'use strict'

const crypto = require('node:crypto')
const path = require('node:path')

const MIME = {
  '.json': 'application/json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.pkg': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.glsl': 'text/plain; charset=utf-8',
  '.vert': 'text/plain; charset=utf-8',
  '.frag': 'text/plain; charset=utf-8',
  '.pkg.bin': 'application/octet-stream'
}

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.avif'])
const VIDEO_EXT = new Set(['.mp4', '.webm', '.mkv', '.avi', '.mov'])
const WEB_EXT = new Set(['.html', '.htm', '.js'])

function sha1(input) {
  return crypto.createHash('sha1').update(String(input)).digest('hex')
}

function shortId(input, len = 16) {
  return sha1(input).slice(0, len)
}

function contentType(file) {
  return MIME[path.extname(String(file)).toLowerCase()] || 'application/octet-stream'
}

function isImage(file) {
  return IMAGE_EXT.has(path.extname(String(file)).toLowerCase())
}

function isVideo(file) {
  return VIDEO_EXT.has(path.extname(String(file)).toLowerCase())
}

function isWeb(file) {
  return WEB_EXT.has(path.extname(String(file)).toLowerCase())
}

// 判断 abs 是否落在 dir 内部（不含 dir 本身）。外部输入（project.json / preset）必须过这一层。
function isInside(dir, abs) {
  const rel = path.relative(path.resolve(dir), path.resolve(abs))
  if (!rel) return false
  if (path.isAbsolute(rel)) return false
  return rel !== '..' && !rel.startsWith('..' + path.sep) && !rel.split(/[\\/]/).includes('..')
}

function contains(dir, abs) {
  const rel = path.relative(path.resolve(dir), path.resolve(abs))
  return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep))
}

/** 自然序比较：wallpaper 2 排在 wallpaper 10 前面 */
function naturalCompare(a, b) {
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
}

function extKind(file) {
  if (isImage(file)) return 'image'
  if (isVideo(file)) return 'video'
  if (isWeb(file)) return 'web'
  return 'scene'
}

function readJsonSafe(file) {
  try {
    return JSON.parse(require('node:fs').readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** 路径去重键：Windows 大小写不敏感，忽略尾部斜杠 */
function pathKey(p) {
  try {
    return path.resolve(String(p)).replace(/[\\/]+$/, '').toLowerCase()
  } catch {
    return String(p).toLowerCase()
  }
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

module.exports = {
  MIME,
  sha1,
  shortId,
  contentType,
  isImage,
  isVideo,
  isWeb,
  isInside,
  contains,
  naturalCompare,
  pathKey,
  extKind,
  readJsonSafe,
  clamp
}
