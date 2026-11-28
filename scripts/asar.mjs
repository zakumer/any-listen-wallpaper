// 极简 asar 读取/解包器：只依赖 Node 内置模块。
// 布局：uint32@4 = header 区字节数；uint32@12 = JSON 字节数；JSON 从 16 开始；
// 数据区 dataStart = 16 + jsonSize；文件 entry.offset 是相对 dataStart 的字符串。
import fs from 'node:fs'
import path from 'node:path'

// Electron 会把 .asar 路径当虚拟目录拦截；读原始字节必须关闭该行为（普通 Node 下无副作用）。
process.noAsar = true

export function readAsarHeader(file) {
  const fd = fs.openSync(file, 'r')
  try {
    const head = Buffer.alloc(16)
    fs.readSync(fd, head, 0, 16, 0)
    const headerSize = head.readUInt32LE(4)
    const jsonSize = head.readUInt32LE(12)
    if (!jsonSize || jsonSize > headerSize) throw new Error('bad asar header: jsonSize=' + jsonSize)
    const json = Buffer.alloc(jsonSize)
    fs.readSync(fd, json, 0, jsonSize, 16)
    const dataStart = 16 + jsonSize
    const header = JSON.parse(json.toString('utf8'))
    return { header, dataStart, jsonSize, headerSize }
  } finally {
    fs.closeSync(fd)
  }
}

export function walkAsar(header, visitor) {
  const rootFiles = header.files || header
  const stack = []
  for (const [name, child] of Object.entries(rootFiles)) stack.push({ node: child, rel: name })
  while (stack.length) {
    const { node, rel } = stack.pop()
    if (node && node.files) {
      for (const [name, child] of Object.entries(node.files)) {
        stack.push({ node: child, rel: rel + '/' + name })
      }
      continue
    }
    visitor({ rel, entry: node })
  }
}

export function listAsarEntries(file) {
  const { header } = readAsarHeader(file)
  const out = []
  walkAsar(header, ({ rel, entry }) => out.push({ rel, size: entry.size || 0, unpacked: Boolean(entry.unpacked) }))
  return out
}

/**
 * 解包 asar 到 targetDir。返回 {files, bytes}。
 * 没有 unpacked 条目（any-listen 的资源全在包内），遇到时直接跳过并计数。
 */
export function extractAsar(asarFile, targetDir, { log = console } = {}) {
  const { header, dataStart } = readAsarHeader(asarFile)
  const fd = fs.openSync(asarFile, 'r')
  let files = 0
  let bytes = 0
  let skipped = 0
  try {
    walkAsar(header, ({ rel, entry }) => {
      const target = path.join(targetDir, ...rel.split('/'))
      if (entry.unpacked) {
        skipped++
        return
      }
      if (entry.link) {
        try {
          fs.mkdirSync(path.dirname(target), { recursive: true })
          fs.symlinkSync(entry.link, target)
        } catch {}
        return
      }
      const offset = dataStart + Number(entry.offset || 0)
      const size = Number(entry.size || 0)
      fs.mkdirSync(path.dirname(target), { recursive: true })
      const out = fs.openSync(target, 'w')
      try {
        const chunk = Buffer.alloc(Math.min(4 * 1024 * 1024, Math.max(1, size)))
        let written = 0
        while (written < size) {
          const want = Math.min(chunk.length, size - written)
          const read = fs.readSync(fd, chunk, 0, want, offset + written)
          if (read <= 0) throw new Error('unexpected EOF in ' + rel)
          fs.writeSync(out, chunk, 0, read)
          written += read
        }
      } finally {
        fs.closeSync(out)
      }
      files++
      bytes += size
    })
  } finally {
    fs.closeSync(fd)
  }
  if (skipped) log.warn?.(`跳过 ${skipped} 个 unpacked 条目`)
  return { files, bytes, skipped }
}

export function readAsarFile(asarFile, rel) {
  const { header, dataStart } = readAsarHeader(asarFile)
  const parts = rel.split('/').filter(Boolean)
  let node = header
  for (const part of parts) {
    if (!node.files || !node.files[part]) return null
    node = node.files[part]
  }
  if (node.files) return null
  const fd = fs.openSync(asarFile, 'r')
  try {
    const buf = Buffer.alloc(node.size)
    fs.readSync(fd, buf, 0, node.size, dataStart + Number(node.offset || 0))
    return buf
  } finally {
    fs.closeSync(fd)
  }
}
