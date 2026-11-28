'use strict'

const fs = require('node:fs')
const path = require('node:path')

class Logger {
  constructor(dir) {
    this.dir = dir
    this.file = path.join(dir, 'wallpaper.log')
    try {
      fs.mkdirSync(dir, { recursive: true })
      if (fs.existsSync(this.file) && fs.statSync(this.file).size > 2 * 1024 * 1024) {
        fs.renameSync(this.file, this.file + '.1')
      }
    } catch {}
  }

  _write(level, args) {
    const line =
      `[${new Date().toISOString()}] [${level}] ` +
      args
        .map((a) => {
          if (a instanceof Error) return a.stack || a.message
          if (typeof a === 'object') {
            try {
              return JSON.stringify(a)
            } catch {
              return String(a)
            }
          }
          return String(a)
        })
        .join(' ') +
      '\n'
    try {
      fs.appendFileSync(this.file, line)
    } catch {}
    if (level === 'ERROR' || process.env.WE_DEBUG) {
      try {
        process.stderr.write('[wallpaper-engine] ' + line)
      } catch {}
    }
  }

  info(...args) {
    this._write('INFO', args)
  }
  warn(...args) {
    this._write('WARN', args)
  }
  error(...args) {
    this._write('ERROR', args)
  }
}

module.exports = { Logger }
