export const PERFILES_OPERATIVOS = [
  'Caseta / Guardia',
  'Jefe de Grupo / Supervisor',
  'Recursos Humanos',
  'Nóminas y Cumplimiento STPS',
  'Solo Lectura',
  'Administrador',
] as const

export type PerfilOperativo = (typeof PERFILES_OPERATIVOS)[number]

export interface AuthUser {
  id: number
  usuario: string
  nombre_completo: string
  perfil: PerfilOperativo
}

const TOKEN_KEY = 'ceps_suite_token'
let onUnauthorizedCb: (() => void) | null = null

export function setOnUnauthorized(cb: () => void) {
  onUnauthorizedCb = cb
}

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setAuthToken(token: string | null) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token)
    } else {
      localStorage.removeItem(TOKEN_KEY)
    }
  } catch {
    // ignore storage errors
  }
}

export function withTokenUrl(url: string): string {
  const token = getAuthToken()
  if (!token) return url
  const sep = url.includes('?') ? '&' : '?'
  return `${url}${sep}token=${encodeURIComponent(token)}`
}

export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = getAuthToken()
  const headers = new Headers(init.headers || {})
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  let res: Response
  try {
    res = await fetch(input, { ...init, headers })
  } catch {
    throw new Error('No se pudo conectar con el servidor en este momento. Verifica tu conexión e intenta nuevamente.')
  }
  if (res.status === 401 && !input.includes('/auth/login')) {
    setAuthToken(null)
    if (onUnauthorizedCb) onUnauthorizedCb()
  }
  return res
}


const RANGO_PUESTO_MAP: Record<string, number> = {
  '': 1,
  'OFICIAL': 1,
  'A': 2,
  'ASISTENTE': 2,
  'M': 3,
  'MONITORISTA': 3,
  'JG': 4,
  'JEFE DE GRUPO': 4,
  'S': 5,
  'SUPERVISOR': 5,
}

export function sugerirAjustePuesto(baseSufijo?: string | null, cubiertoSufijo?: string | null): '' | 'VPA' | 'VDA' {
  const b = (baseSufijo || '').trim().toUpperCase()
  const c = (cubiertoSufijo || '').trim().toUpperCase()
  if (b === c || b === 'K9' || c === 'K9') return ''
  const rb = RANGO_PUESTO_MAP[b]
  const rc = RANGO_PUESTO_MAP[c]
  if (!rb || !rc) return ''
  if (rc > rb) return 'VPA'
  if (rc < rb) return 'VDA'
  return ''
}
