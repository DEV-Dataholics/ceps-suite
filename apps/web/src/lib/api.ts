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
  const res = await fetch(input, { ...init, headers })
  if (res.status === 401 && !input.includes('/auth/login')) {
    setAuthToken(null)
    if (onUnauthorizedCb) onUnauthorizedCb()
  }
  return res
}
