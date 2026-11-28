'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { scanRoots } = require('./we-paths')
const {
  shortId,
  isInside,
  contains,
  naturalCompare,
  pathKey,
  extKind,
  isImage,
  isVideo,
  isWeb,
  readJsonSafe
} = require('./util')

const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.avif']
const VIDEO_EXT = ['.mp4', '.webm', '.mkv', '.avi', '.mov']
const MAX_SLIDE_FILES = 2000
const MAX_SLIDE_DEPTH = 3

/** 读取图片尺寸（只支持常见头，失败返回 null） */
function imageSize(file) {
  try {
    const fd = fs.openSync(file, 'r')
    const buf = Buffer.alloc(64 * 1024)
    const n = fs.readSync(fd, buf, 0, buf.length, 0)
    fs.closeSync(fd)
    const b = buf.subarray(0, n)
    if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) {
      return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
    }
    if (b.length > 10 && b.toString('ascii', 0, 3) === 'GIF') {
      return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) }
    }
    if (b.length > 30 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
      const kind = b.toString('ascii', 12, 16)
      if (kind === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) }
      if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff }
      if (kind === 'VP8L') {
        const bits = b.readUInt32LE(21)
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
      }
    }
    if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
      let i = 2
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) {
          i++
          continue
        }
        const marker = b[i + 1]
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) }
        }
        i += 2 + b.readUInt16BE(i + 2)
      }
    }
    return null
  } catch {
    return null
  }
}

function listImages(dir, depth = 0, out = []) {
  if (depth > MAX_SLIDE_DEPTH || out.length >= MAX_SLIDE_FILES) return out
  let entries = []
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  entries.sort((a, b) => naturalCompare(a.name, b.name))
  for (const ent of entries) {
    if (out.length >= MAX_SLIDE_FILES) break
    if (ent.name.startsWith('.')) continue
    const abs = path.join(dir, ent.name)
    if (ent.isDirectory()) listImages(abs, depth + 1, out)
    else if (isImage(ent.name)) out.push(abs)
  }
  return out
}

function firstExisting(dir, names) {
  for (const name of names) {
    const abs = path.join(dir, name)
    try {
      if (fs.statSync(abs).isFile()) return abs
    } catch {}
  }
  return null
}

function listFiles(dir, kinds) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && kinds.includes(path.extname(e.name).toLowerCase()))
      .map((e) => path.join(dir, e.name))
      .sort((a, b) => naturalCompare(path.basename(a), path.basename(b)))
  } catch {
    return []
  }
}

const VALID_TYPES = new Set(['scene', 'web', 'video', 'image'])

/**
 * 解析一个壁纸工程目录。返回 entry 或 null。
 * project.json 中的 file/preview/customdirectory 全部视为外部输入，越界即拒。
 */
function readProject(dir, source) {
  let stat
  try {
    stat = fs.statSync(dir)
  } catch {
    return null
  }
  if (!stat.isDirectory()) return null

  const project = readJsonSafe(path.join(dir, 'project.json')) || {}
  const general = project.general && typeof project.general === 'object' ? project.general : {}
  const preset = project.preset && typeof project.preset === 'object' ? project.preset : {}
  const base = path.basename(dir)
  const title = typeof project.title === 'string' && project.title.trim() ? project.title.trim() : base

  let declared = typeof project.file === 'string' ? project.file : ''
  let declaredAbs = null
  if (declared) {
    if (path.isAbsolute(declared)) return null
    declaredAbs = path.join(dir, declared)
    if (!isInside(dir, declaredAbs)) return null
    try {
      if (!fs.statSync(declaredAbs).isFile()) declaredAbs = null
    } catch {
      declaredAbs = null
    }
  }

  const declaredType = VALID_TYPES.has(project.type) ? project.type : null
  let type = declaredType
  if (!type) {
    if (declaredAbs) type = extKind(declaredAbs)
    else if (fs.existsSync(path.join(dir, 'scene.pkg'))) type = 'scene'
    else if (firstExisting(dir, ['index.html', 'index.htm'])) type = 'web'
    else if (listFiles(dir, VIDEO_EXT).length) type = 'video'
    else if (listFiles(dir, IMAGE_EXT).length) type = 'image'
    else return null
  }

  if (type === 'scene') {
    const entryAbs =
      declaredAbs ||
      firstExisting(dir, ['scene.pkg', 'scene.json']) ||
      listFiles(dir, ['.pkg'])[0] ||
      null
    if (!entryAbs) return null
    if (!isInside(dir, entryAbs)) return null
    declared = path.relative(dir, entryAbs)
  } else if (type === 'web') {
    const entryAbs = declaredAbs || firstExisting(dir, ['index.html', 'index.htm'])
    if (!entryAbs) return null
    if (!isInside(dir, entryAbs)) return null
    declared = path.relative(dir, entryAbs)
  } else {
    const kinds = type === 'video' ? VIDEO_EXT : IMAGE_EXT
    const entryAbs = declaredAbs || listFiles(dir, kinds)[0] || null
    if (!entryAbs) return null
    if (!isInside(dir, entryAbs)) return null
    declared = path.relative(dir, entryAbs)
  }

  let preview = null
  if (typeof project.preview === 'string' && project.preview) {
    const abs = path.join(dir, project.preview)
    if (!path.isAbsolute(project.preview) && isInside(dir, abs)) {
      try {
        if (fs.statSync(abs).isFile()) preview = path.relative(dir, abs)
      } catch {}
    }
  }
  if (!preview && isImage(declared)) preview = declared
  if (!preview) {
    const guess = firstExisting(dir, ['preview.jpg', 'preview.png', 'preview.gif', 'preview.webp'])
    if (guess && isInside(dir, guess)) preview = path.relative(dir, guess)
  }

  let slides = []
  let slideIntervalMs = 0
  if (type === 'image') {
    if (Number(preset.wallpapermode) === 2) {
      let custom = typeof preset.customdirectory === 'string' ? preset.customdirectory : ''
      if (custom) {
        const abs = path.isAbsolute(custom) ? custom : path.join(dir, custom)
        if (contains(dir, abs)) {
          slides = listImages(abs).filter((abs2) => contains(dir, abs2)).map((abs2) => path.relative(dir, abs2))
        }
      }
      const speed = Number(preset.imageswitchtimes)
      slideIntervalMs = { 1: 60000, 2: 300000, 3: 600000, 4: 1800000, 5: 3600000 }[speed] || 300000
    }
    if (!slides.length) slides = [declared]
  }

  const size = imageSize(preview ? path.join(dir, preview) : path.join(dir, declared))
  const contentRating =
    typeof project.contentrating === 'string'
      ? project.contentrating
      : typeof general.contentrating === 'string'
        ? general.contentrating
        : 'Everyone'

  let fileSize = 0
  try {
    fileSize = fs.statSync(path.join(dir, declared)).size
  } catch {}

  const id = shortId('project:' + path.resolve(dir))
  return {
    id,
    path: path.resolve(dir),
    title,
    type,
    source,
    entry: declared.split(path.sep).join('/'),
    preview: preview ? preview.split(path.sep).join('/') : null,
    slides: slides.map((s) => s.split(path.sep).join('/')),
    slideIntervalMs,
    contentRating,
    schemeColor: typeof project.schemeColor === 'string' ? project.schemeColor : null,
    fileSize,
    mtime: Math.round(stat.mtimeMs),
    width: size ? size.width : null,
    height: size ? size.height : null,
    orientation: size ? (size.width >= size.height ? 'landscape' : 'portrait') : null,
    props: general.properties && typeof general.properties === 'object' ? general.properties : null
  }
}

function scanProjectChildren(rootDir, source, out) {
  let entries = []
  try {
    entries = fs.readdirSync(rootDir, { withFileTypes: true })
  } catch {
    return
  }
  for (const ent of entries) {
    if (!ent.isDirectory()) continue
    if (ent.name.startsWith('.')) continue
    const entry = readProject(path.join(rootDir, ent.name), source)
    if (entry) out.push(entry)
  }
}

class ScanService {
  constructor({ dataDir, config, log }) {
    this.dataDir = dataDir
    this.config = config
    this.log = log
    this.libraryFile = path.join(dataDir, 'library.json')
    this.mediaDir = path.join(dataDir, 'media')
    this.thumbsDir = path.join(dataDir, 'thumbs')
    this.entries = []
    this.byId = new Map()
    this.lastScan = 0
    this.lastError = null
    this.roots = []
    this.imported = this.loadImported()
    fs.mkdirSync(this.mediaDir, { recursive: true })
    fs.mkdirSync(this.thumbsDir, { recursive: true })
  }

  loadImported() {
    const data = readJsonSafe(this.libraryFile)
    if (data && Array.isArray(data.imported)) return data.imported
    return []
  }

  saveImported() {
    try {
      fs.writeFileSync(this.libraryFile, JSON.stringify({ imported: this.imported }, null, 2))
    } catch (error) {
      this.log.warn?.('library save failed:', error && error.message)
    }
  }

  detection() {
    const { installations, libraries, appId } = require('./we-paths').findWallpaperEngine()
    this.roots = scanRoots(installations, libraries)
    return { installations, libraries, appId }
  }

  /** 全量扫描；强制时忽略 3 秒缓存 */
  refresh(force = false) {
    const now = Date.now()
    if (!force && now - this.lastScan < 3000) return this.entries
    this.lastScan = now
    const entries = []
    const seen = new Set()
    const detection = this.detection()

    for (const root of this.roots) {
      const source = root.kind === 'workshop' ? 'workshop' : 'projects'
      scanProjectChildren(root.dir, source, entries)
    }

    for (const extra of this.config.library.extraDirs || []) {
      try {
        if (!fs.statSync(extra).isDirectory()) continue
      } catch {
        continue
      }
      if (fs.existsSync(path.join(extra, 'project.json'))) {
        const entry = readProject(extra, 'custom')
        if (entry) entries.push(entry)
      } else if (fs.existsSync(path.join(extra, 'scene.pkg')) || firstExisting(extra, ['index.html'])) {
        const entry = readProject(extra, 'custom')
        if (entry) entries.push(entry)
      } else {
        const before = entries.length
        scanProjectChildren(extra, 'custom', entries)
        // 纯图片/视频文件夹：目录下每个媒体文件一条（子目录已作为工程处理则不重复）
        const mediaFiles = listFiles(extra, [...IMAGE_EXT, ...VIDEO_EXT])
        if (mediaFiles.length && entries.length === before) {
          for (const file of mediaFiles) {
            entries.push({
              id: shortId('file:' + path.resolve(file)),
              path: path.resolve(file),
              title: path.basename(file, path.extname(file)),
              type: isVideo(file) ? 'video' : 'image',
              source: 'custom',
              entry: '',
              preview: isImage(file) ? null : null,
              slides: isImage(file) ? [path.basename(file)] : [],
              slideIntervalMs: 0,
              contentRating: 'Everyone',
              schemeColor: null,
              fileSize: (() => {
                try {
                  return fs.statSync(file).size
                } catch {
                  return 0
                }
              })(),
              mtime: Math.round((() => {
                try {
                  return fs.statSync(file).mtimeMs
                } catch {
                  return 0
                }
              })()),
              width: null,
              height: null,
              orientation: null,
              props: null,
              singleFile: true
            })
          }
        }
      }
    }

    for (const item of this.imported) {
      let stat
      try {
        stat = fs.statSync(item.file)
      } catch {
        continue
      }
      if (!stat.isFile()) continue
      entries.push({
        id: item.id,
        path: item.file,
        title: item.title,
        type: item.type,
        source: 'media',
        entry: '',
        preview: null,
        slides: item.type === 'image' ? [path.basename(item.file)] : [],
        slideIntervalMs: 0,
        contentRating: 'Everyone',
        schemeColor: null,
        fileSize: stat.size,
        mtime: Math.round(stat.mtimeMs),
        width: null,
        height: null,
        orientation: null,
        props: null,
        singleFile: true
      })
    }

    // 同一工程可能来自大小写不同的重复扫描根（D:\Steam / d:\steam），按路径去重
    const deduped = []
    for (const entry of entries) {
      const key = pathKey(entry.path)
      if (seen.has(key)) continue
      seen.add(key)
      deduped.push(entry)
    }
    deduped.sort((a, b) => naturalCompare(a.title, b.title))
    this.entries = deduped
    this.byId = new Map(deduped.map((e) => [e.id, e]))
    return this.entries
  }

  hiddenSet() {
    return new Set(this.config.library.hiddenIds || [])
  }

  list() {
    const hidden = this.hiddenSet()
    return this.entries.map((entry) => ({ ...entry, hidden: hidden.has(entry.id) }))
  }

  get(id) {
    if (!this.byId.size) this.refresh(true)
    return this.byId.get(id) || null
  }

  /** 解析 /f/<id>/<rel>；返回绝对路径或 null */
  resolveFile(id, rel) {
    const entry = this.get(id)
    if (!entry) return null
    const decoded = decodeURIComponent(String(rel || ''))
    if (decoded.includes('\0')) return null
    if (entry.path && entry.singleFile && !entry.entry) {
      return { entry, abs: entry.path, name: path.basename(entry.path) }
    }
    const base = entry.path
    const abs = path.resolve(base, decoded)
    if (!contains(base, abs)) return null
    try {
      if (!fs.statSync(abs).isFile()) return null
    } catch {
      return null
    }
    return { entry, abs, name: path.relative(base, abs).split(path.sep).join('/') }
  }

  thumb(id) {
    const file = path.join(this.thumbsDir, id + '.jpg')
    try {
      if (fs.statSync(file).size > 0) return file
    } catch {}
    const entry = this.get(id)
    if (entry && entry.preview) {
      const abs = path.join(entry.path, entry.preview)
      if (contains(entry.path, abs)) return abs
    }
    return null
  }

  saveThumb(id, buffer) {
    const file = path.join(this.thumbsDir, id + '.jpg')
    fs.writeFileSync(file, buffer)
    return file
  }

  addExtraDir(dir) {
    const key = pathKey(dir)
    const list = this.config.library.extraDirs || []
    if (!list.some((d) => pathKey(d) === key)) list.push(path.resolve(dir))
    this.config.library.extraDirs = list
    return this.config.library.extraDirs
  }

  removeExtraDir(dir) {
    const key = pathKey(dir)
    this.config.library.extraDirs = (this.config.library.extraDirs || []).filter((d) => pathKey(d) !== key)
    return this.config.library.extraDirs
  }

  /** 导入外部媒体文件（复制进 dataUrl/media，保证用户后来移动原文件也不丢） */
  importMediaFile(src, title) {
    let stat
    try {
      stat = fs.statSync(src)
    } catch {
      return null
    }
    if (!stat.isFile() || stat.size > 4 * 1024 * 1024 * 1024) return null
    const ext = path.extname(src).toLowerCase()
    if (!isImage(src) && !isVideo(src)) return null
    const id = shortId('media:' + path.resolve(src) + ':' + stat.size + ':' + Math.round(stat.mtimeMs))
    const name = shortId(src, 10) + ext
    const dest = path.join(this.mediaDir, name)
    try {
      if (!fs.existsSync(dest)) fs.copyFileSync(src, dest)
    } catch (error) {
      this.log.warn?.('media copy failed:', error && error.message)
      return null
    }
    const item = {
      id,
      title: title || path.basename(src, ext),
      file: dest,
      type: isVideo(src) ? 'video' : 'image',
      addedAt: Date.now()
    }
    if (!this.imported.some((m) => m.id === id)) {
      this.imported.push(item)
      this.saveImported()
    }
    this.refresh(true)
    return this.byId.get(id) || null
  }

  removeImported(id) {
    const item = this.imported.find((m) => m.id === id)
    if (!item) return false
    this.imported = this.imported.filter((m) => m.id !== id)
    this.saveImported()
    try {
      fs.rmSync(item.file, { force: true })
    } catch {}
    this.refresh(true)
    return true
  }

  signature() {
    return this.entries
      .map((e) => e.id + ':' + e.mtime)
      .sort()
      .join('|')
  }
}

module.exports = { ScanService, readProject, imageSize }
