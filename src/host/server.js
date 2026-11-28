'use strict'

const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { URL } = require('node:url')
const { contentType, isImage, isVideo } = require('./util')

const PORT_START = 43180
const PORT_END = 43189

function end(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    ...headers
  })
  res.end(body)
}

function json(res, status, value, headers = {}) {
  end(res, status, JSON.stringify(value), {
    'Content-Type': 'application/json; charset=utf-8',
    ...headers
  })
}

function readBody(req, limit = 64 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim())
  if (!m) return null
  let start = m[1] === '' ? null : Number(m[1])
  let end = m[2] === '' ? null : Number(m[2])
  if (start === null && end === null) return null
  if (start === null) {
    start = Math.max(0, size - end)
    end = size - 1
  } else {
    if (start >= size) return { invalid: true }
    if (end === null || end >= size) end = size - 1
  }
  if (end < start) return { invalid: true }
  return { start, end }
}

function serveFile(req, res, abs, log) {
  let stat
  try {
    stat = fs.statSync(abs)
  } catch {
    end(res, 404, 'not found')
    return
  }
  if (!stat.isFile()) {
    end(res, 404, 'not found')
    return
  }
  const etag = `"${stat.size.toString(16)}-${Math.round(stat.mtimeMs).toString(16)}"`
  if (req.headers['if-none-match'] === etag) {
    end(res, 304, '')
    return
  }
  const headers = {
    'Content-Type': contentType(abs),
    'Accept-Ranges': 'bytes',
    ETag: etag,
    'Last-Modified': new Date(stat.mtimeMs).toUTCString(),
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Access-Control-Allow-Origin': '*'
  }
  const range = req.headers.range ? parseRange(req.headers.range, stat.size) : null
  if (range && range.invalid) {
    end(res, 416, '', { 'Content-Range': `bytes */${stat.size}` })
    return
  }
  if (range) {
    headers['Content-Range'] = `bytes ${range.start}-${range.end}/${stat.size}`
    headers['Content-Length'] = range.end - range.start + 1
    res.writeHead(206, headers)
    fs.createReadStream(abs, { start: range.start, end: range.end }).pipe(res)
    return
  }
  headers['Content-Length'] = stat.size
  res.writeHead(200, headers)
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  const stream = fs.createReadStream(abs)
  stream.on('error', (error) => {
    log?.warn?.('stream error:', error && error.message)
    res.destroy()
  })
  stream.pipe(res)
}

function dataUrlToBuffer(dataUrl, maxBytes = 12 * 1024 * 1024) {
  const m = /^data:([^;,]+);base64,(.+)$/s.exec(String(dataUrl || ''))
  if (!m) return null
  const buf = Buffer.from(m[2], 'base64')
  if (buf.length > maxBytes) return null
  return { mime: m[1], buffer: buf }
}

class WallpaperServer {
  constructor({ scan, config, token, dataDir, log, hooks, version }) {
    this.scan = scan
    this.config = config
    this.token = token
    this.dataDir = dataDir
    this.log = log
    this.hooks = hooks || {}
    this.version = version || '0.0.0'
    this.server = null
    this.port = null
  }

  auth(req, url) {
    if (url.pathname === '/api/health') return true
    const header = req.headers['x-we-token']
    const queryToken = url.searchParams.get('token') || url.searchParams.get('we_token')
    return Boolean(this.token) && (header === this.token || queryToken === this.token)
  }

  async handle(req, res) {
    const url = new URL(req.url, 'http://127.0.0.1')
    const pathname = decodeURIComponent(url.pathname)
    if (this.log && pathname !== '/api/health') this.log.info(`http ${req.method} ${pathname}`)
    if (req.method === 'OPTIONS') {
      end(res, 204, '', {
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS,HEAD',
        'Access-Control-Allow-Headers': 'Content-Type, X-WE-Token, Range',
        'Access-Control-Max-Age': '86400'
      })
      return
    }
    if (!this.auth(req, url)) {
      json(res, 403, { error: 'forbidden' })
      return
    }

    if (pathname === '/api/health') {
      json(res, 200, { ok: true, version: this.version, pid: process.pid, port: this.port })
      return
    }

    if (pathname === '/api/eval' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req, 256 * 1024)).toString('utf8') || '{}')
      const result = await this.hooks.evalInPage?.(String(body.code || ''))
      json(res, 200, { result })
      return
    }

    if (pathname === '/api/log' && req.method === 'POST') {
      try {
        const body = JSON.parse((await readBody(req, 256 * 1024)).toString('utf8') || '{}')
        const level = body.level === 'error' ? 'error' : body.level === 'warn' ? 'warn' : 'info'
        this.log[level](`[renderer] ${String(body.message || '')}`)
      } catch (error) {
        this.log.warn('[renderer] bad log payload:', error && error.message)
      }
      json(res, 200, { ok: true })
      return
    }

    if (pathname === '/api/state') {
      const detection = this.scan.detection()
      json(res, 200, {
        version: this.version,
        config: this.config.get(),
        detection,
        roots: this.scan.roots.map((r) => ({ kind: r.kind, dir: r.dir })),
        dataDir: this.dataDir,
        entries: this.scan.entries.length
      })
      return
    }

    if (pathname === '/api/library') {
      this.scan.refresh(Boolean(url.searchParams.get('force')))
      const detection = this.scan.detection()
      json(res, 200, { entries: this.scan.list(), detection, dataDir: this.dataDir })
      return
    }

    if (pathname === '/api/refresh' && req.method === 'POST') {
      this.scan.refresh(true)
      json(res, 200, { entries: this.scan.list() })
      return
    }

    if (pathname === '/api/config' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req, 2 * 1024 * 1024)).toString('utf8') || '{}')
      const next = this.config.update(body.config || body)
      if (body.config && body.config.activeId !== undefined) this.config.get().activeId = body.config.activeId
      json(res, 200, { config: next })
      return
    }

    if (pathname === '/api/hide' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req, 1024 * 1024)).toString('utf8') || '{}')
      const id = String(body.id || '')
      const hidden = Boolean(body.hidden)
      const set = new Set(this.config.get().library.hiddenIds || [])
      if (hidden) set.add(id)
      else set.delete(id)
      this.config.get().library.hiddenIds = [...set]
      this.config.saveNow()
      json(res, 200, { hiddenIds: [...set] })
      return
    }

    if (pathname === '/api/extra-dir' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req, 1024 * 1024)).toString('utf8') || '{}')
      if (body.remove) this.scan.removeExtraDir(body.dir)
      else this.scan.addExtraDir(body.dir)
      this.config.saveNow()
      this.scan.refresh(true)
      json(res, 200, { extraDirs: this.config.get().library.extraDirs })
      return
    }

    if (pathname === '/api/media/remove' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req, 1024 * 1024)).toString('utf8') || '{}')
      json(res, 200, { removed: this.scan.removeImported(String(body.id || '')) })
      return
    }

    if (pathname === '/api/pick' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req, 1024 * 1024)).toString('utf8') || '{}')
      const kind = body.kind
      if (kind === 'wallpaperFolder') {
        const dirs = await this.hooks.pickDirectory?.()
        if (dirs && dirs.length) {
          for (const dir of dirs) this.scan.addExtraDir(dir)
          this.config.saveNow()
          this.scan.refresh(true)
        }
        json(res, 200, { dirs: dirs || [], extraDirs: this.config.get().library.extraDirs })
        return
      }
      if (kind === 'mediaFiles') {
        const files = await this.hooks.pickMediaFiles?.()
        const added = []
        for (const file of files || []) {
          const entry = this.scan.importMediaFile(file)
          if (entry) added.push(entry)
        }
        json(res, 200, { added })
        return
      }
      json(res, 400, { error: 'unknown kind' })
      return
    }

    if (pathname === '/api/upload' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}')
      const decoded = dataUrlToBuffer(body.dataUrl, 512 * 1024 * 1024)
      if (!decoded) {
        json(res, 400, { error: 'invalid data url' })
        return
      }
      const tmpDir = path.join(this.dataDir, 'uploads')
      fs.mkdirSync(tmpDir, { recursive: true })
      const ext = isVideo(body.name || '') ? path.extname(body.name) : isImage(body.name || '') ? path.extname(body.name) : ''
      const tmp = path.join(tmpDir, 'upload-' + Date.now() + (ext || '.bin'))
      fs.writeFileSync(tmp, decoded.buffer)
      const entry = this.scan.importMediaFile(tmp, String(body.name || '').replace(/\.[^.]+$/, ''))
      try {
        fs.rmSync(tmp, { force: true })
      } catch {}
      json(res, entry ? 200 : 400, entry ? { entry } : { error: 'unsupported file' })
      return
    }

    if (pathname.startsWith('/api/thumb/') && req.method === 'POST') {
      const id = pathname.slice('/api/thumb/'.length)
      const body = JSON.parse((await readBody(req, 20 * 1024 * 1024)).toString('utf8') || '{}')
      const decoded = dataUrlToBuffer(body.dataUrl, 16 * 1024 * 1024)
      if (!decoded) {
        json(res, 400, { error: 'invalid image' })
        return
      }
      this.scan.saveThumb(id, decoded.buffer)
      json(res, 200, { ok: true })
      return
    }

    if (pathname === '/api/preset/export' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req, 2 * 1024 * 1024)).toString('utf8') || '{}')
      const presetsDir = path.join(this.dataDir, 'presets')
      fs.mkdirSync(presetsDir, { recursive: true })
      const target = await this.hooks.saveJson?.(JSON.stringify(body.config || this.config.get(), null, 2), presetsDir)
      json(res, 200, { saved: target || null })
      return
    }

    if (pathname === '/api/preset/import' && req.method === 'POST') {
      const text = await this.hooks.openJson?.()
      if (!text) {
        json(res, 200, { cancelled: true })
        return
      }
      let parsed
      try {
        parsed = JSON.parse(text)
      } catch {
        json(res, 400, { error: 'invalid json' })
        return
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        json(res, 400, { error: 'invalid preset' })
        return
      }
      const next = this.config.replace(parsed)
      json(res, 200, { config: next })
      return
    }

    if (pathname === '/api/proxy') {
      await this.proxy(url, res)
      return
    }

    if (pathname.startsWith('/f/')) {
      const rest = pathname.slice(3)
      const slash = rest.indexOf('/')
      const id = slash === -1 ? rest : rest.slice(0, slash)
      const rel = slash === -1 ? '' : rest.slice(slash + 1)
      const hit = this.scan.resolveFile(id, rel)
      if (!hit) {
        end(res, 404, 'not found')
        return
      }
      serveFile(req, res, hit.abs, this.log)
      return
    }

    if (pathname.startsWith('/thumb/')) {
      const id = pathname.slice('/thumb/'.length)
      const file = this.scan.thumb(id)
      if (!file) {
        end(res, 404, 'no preview')
        return
      }
      serveFile(req, res, file, this.log)
      return
    }

    end(res, 404, 'not found')
  }

  async proxy(url, res) {
    const target = url.searchParams.get('url')
    if (!target || !/^https?:\/\//i.test(target)) {
      end(res, 400, 'invalid url')
      return
    }
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 10000)
      const upstream = await fetch(target, { signal: controller.signal, redirect: 'follow' })
      clearTimeout(timer)
      if (!upstream.ok) {
        end(res, 502, 'upstream error')
        return
      }
      const type = upstream.headers.get('content-type') || 'application/octet-stream'
      if (!/^image\//i.test(type) && !/^application\/octet-stream/i.test(type)) {
        end(res, 415, 'not an image')
        return
      }
      const buffer = Buffer.from(await upstream.arrayBuffer())
      if (buffer.length > 8 * 1024 * 1024) {
        end(res, 413, 'image too large')
        return
      }
      end(res, 200, buffer, {
        'Content-Type': type,
        'Cache-Control': 'public, max-age=86400',
        'Access-Control-Allow-Origin': '*'
      })
    } catch {
      end(res, 502, 'proxy failed')
    }
  }

  listen() {
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => {
        this.handle(req, res).catch((error) => {
          this.log?.error?.('request failed:', error)
          try {
            json(res, 500, { error: String((error && error.message) || error) })
          } catch {}
        })
      })
      const tryPort = (port) => {
        if (port > PORT_END) {
          reject(new Error('no free port in ' + PORT_START + '-' + PORT_END))
          return
        }
        const onError = (error) => {
          if (error && error.code === 'EADDRINUSE') {
            this.server.removeListener('error', onError)
            this.server.removeListener('listening', onListening)
            tryPort(port + 1)
            return
          }
          reject(error)
        }
        const onListening = () => {
          this.server.removeListener('error', onError)
          this.port = port
          this.log?.info?.('host listening on 127.0.0.1:' + port)
          resolve(port)
        }
        this.server.once('error', onError)
        this.server.once('listening', onListening)
        this.server.listen(port, '127.0.0.1')
      }
      tryPort(PORT_START)
    })
  }

  close() {
    return new Promise((resolve) => {
      if (!this.server) return resolve()
      this.server.close(() => resolve())
      this.server = null
    })
  }
}

module.exports = { WallpaperServer, PORT_START, PORT_END }
