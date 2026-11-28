import { deepMerge } from './util.js'

// 配置中心：本地立即生效，写盘走 300ms 防抖，避免拖动滑块时刷爆 IPC/磁盘。
export function createStore(initial, { onSave, onChange } = {}) {
  let state = deepMerge({}, initial || {})
  const listeners = new Set()
  let timer = 0
  let version = 0

  function emit() {
    version++
    for (const fn of listeners) {
      try {
        fn(state, version)
      } catch (error) {
        console.error('[wallpaper] store listener failed', error)
      }
    }
    onChange && onChange(state)
  }

  function scheduleSave() {
    clearTimeout(timer)
    timer = setTimeout(() => {
      Promise.resolve(onSave && onSave(state)).catch((error) => console.warn('[wallpaper] save failed', error))
    }, 300)
  }

  return {
    get: () => state,
    getIn(path, fallback) {
      let node = state
      for (const part of path.split('.')) {
        if (!node || typeof node !== 'object') return fallback
        node = node[part]
      }
      return node === undefined ? fallback : node
    },
    set(patch, { save = true } = {}) {
      state = deepMerge(state, patch)
      emit()
      if (save) scheduleSave()
      return state
    },
    replace(next, { save = true } = {}) {
      state = deepMerge({}, next)
      emit()
      if (save) scheduleSave()
      return state
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    saveNow() {
      clearTimeout(timer)
      return onSave && onSave(state)
    },
    setOnSave(fn) {
      onSave = fn
    }
  }
}
