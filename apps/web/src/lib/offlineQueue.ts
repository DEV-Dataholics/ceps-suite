import { apiFetch } from './api'

export interface OfflineQueueItem {
  id: string
  kind: 'CHECADA' | 'RONDIN_ESCANEAR'
  payload: Record<string, any>
  captured_at: string
  created_ms: number
}

const QUEUE_KEY = 'ceps_offline_queue_v1'
const USER_CACHE_KEY = 'ceps_auth_user_cache_v1'
const CATALOGOS_CACHE_KEY = 'ceps_catalogos_cache_v1'
const CIRCUITOS_CACHE_KEY = 'ceps_circuitos_cache_v1'

let syncInProgress = false

function notifyChange() {
  window.dispatchEvent(new CustomEvent('ceps-offline-queue-changed'))
}

export function localJuarezDateTime(): string {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Ciudad_Juarez',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(new Date())
  const g = (t: string) => parts.find((p) => p.type === t)?.value || '00'
  return `${g('year')}-${g('month')}-${g('day')} ${g('hour')}:${g('minute')}:${g('second')}`
}

export function getOfflineQueue(): OfflineQueueItem[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY)
    const arr = raw ? JSON.parse(raw) : []
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

function saveOfflineQueue(items: OfflineQueueItem[]) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(items))
  } catch {
    // ignore quota errors
  }
  notifyChange()
}

export function enqueueOffline(kind: OfflineQueueItem['kind'], payload: Record<string, any>): OfflineQueueItem {
  const id = (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : `off_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
  const captured_at = localJuarezDateTime()
  const item: OfflineQueueItem = {
    id,
    kind,
    payload: {
      ...payload,
      client_uuid: id,
      offline_captured_at: captured_at,
      sincronizado_offline: 1,
    },
    captured_at,
    created_ms: Date.now(),
  }
  const cur = getOfflineQueue()
  cur.push(item)
  cur.sort((a, b) => a.created_ms - b.created_ms)
  saveOfflineQueue(cur)
  return item
}

export async function syncOfflineQueue(): Promise<{ synced: number; remaining: number }> {
  if (syncInProgress || !navigator.onLine) {
    return { synced: 0, remaining: getOfflineQueue().length }
  }
  const queue = getOfflineQueue()
  if (queue.length === 0) return { synced: 0, remaining: 0 }

  syncInProgress = true
  let synced = 0
  const remaining: OfflineQueueItem[] = []
  try {
    for (let i = 0; i < queue.length; i++) {
      const item = queue[i]
      const url = item.kind === 'CHECADA' ? '/api/v1/checadas' : '/api/v1/rondines/recorridos/escanear'
      try {
        const res = await apiFetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item.payload),
        })
        if (res.ok || res.status === 409 || res.status === 422) {
          synced++
        } else {
          remaining.push(...queue.slice(i))
          break
        }
      } catch {
        remaining.push(...queue.slice(i))
        break
      }
    }
    saveOfflineQueue(remaining)
  } finally {
    syncInProgress = false
  }
  return { synced, remaining: remaining.length }
}

export function cacheUser(u: any) {
  try {
    if (u) localStorage.setItem(USER_CACHE_KEY, JSON.stringify(u))
    else localStorage.removeItem(USER_CACHE_KEY)
  } catch {}
}
export function getCachedUser(): any | null {
  try {
    const r = localStorage.getItem(USER_CACHE_KEY)
    return r ? JSON.parse(r) : null
  } catch { return null }
}
export function cacheCatalogos(c: any) {
  try { localStorage.setItem(CATALOGOS_CACHE_KEY, JSON.stringify(c)) } catch {}
}
export function getCachedCatalogos(): any | null {
  try {
    const r = localStorage.getItem(CATALOGOS_CACHE_KEY)
    return r ? JSON.parse(r) : null
  } catch { return null }
}
export function cacheCircuitos(c: any) {
  try { localStorage.setItem(CIRCUITOS_CACHE_KEY, JSON.stringify(c)) } catch {}
}
export function getCachedCircuitos(): any[] | null {
  try {
    const r = localStorage.getItem(CIRCUITOS_CACHE_KEY)
    return r ? JSON.parse(r) : null
  } catch { return null }
}
