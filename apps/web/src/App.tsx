import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { ShieldCheck, Clock, Route, Users, LogOut, IdCard, Smartphone, CalendarRange } from 'lucide-react'
import { apiFetch, getAuthToken, setAuthToken, setOnUnauthorized, type AuthUser, type PerfilOperativo } from './lib/api'
import { LoginView } from './components/LoginView'

const ChecadorPanel = lazy(() => import('./components/ChecadorPanel').then((m) => ({ default: m.ChecadorPanel })))
const RondinesPanel = lazy(() => import('./components/RondinesPanel').then((m) => ({ default: m.RondinesPanel })))
const PersonalPanel = lazy(() => import('./components/PersonalPanel').then((m) => ({ default: m.PersonalPanel })))
const EquiposConsignaPanel = lazy(() => import('./components/EquiposConsignaPanel').then((m) => ({ default: m.EquiposConsignaPanel })))
const SabanaPanel = lazy(() => import('./components/SabanaPanel').then((m) => ({ default: m.SabanaPanel })))
const ReportesStpsPanel = lazy(() => import('./components/ReportesStpsPanel'))
const UsuariosPanel = lazy(() => import('./components/UsuariosPanel').then((m) => ({ default: m.UsuariosPanel })))

export type PerfilCeps =
  | 'CASETA_GUARDIA'
  | 'SUPERVISOR'
  | 'RECURSOS_HUMANOS'
  | 'NOMINAS_STPS'
  | 'ADMIN'

function mapPerfilToCeps(perfil: PerfilOperativo): PerfilCeps {
  switch (perfil) {
    case 'Caseta / Guardia':
      return 'CASETA_GUARDIA'
    case 'Jefe de Grupo / Supervisor':
      return 'SUPERVISOR'
    case 'Recursos Humanos':
      return 'RECURSOS_HUMANOS'
    case 'Nóminas y Cumplimiento STPS':
      return 'NOMINAS_STPS'
    case 'Administrador':
      return 'ADMIN'
  }
}

export interface CatalogosState {
  plantas: Array<{
    id: number
    codigo_planta: string
    nombre: string
    zona_nombre: string
    cruza_medianoche: number
    codigo_matutino?: string | null
    codigo_nocturno?: string | null
    requiere_selfie?: number
    requiere_evidencia_foto?: number
  }>
  puestos: Array<{ id: number; codigo_sufijo: string; nombre: string }>
  zonas?: Array<{ id: number; codigo: string; nombre: string }>
  empleados: Array<{
    id: number
    numero_empleado: string
    folio_rh?: string | null
    nombre_completo: string
    qr_token: string
    planta_base_id: number | null
    codigo_sufijo?: string | null
  }>
  incidencias: Array<{ codigo: string; nombre: string }>
}

type TabId = 'checador' | 'sabana' | 'rondines' | 'personal' | 'consigna' | 'reportes_stps' | 'usuarios'

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [checkingAuth, setCheckingAuth] = useState<boolean>(Boolean(getAuthToken()))
  const [tab, setTab] = useState<TabId>('checador')
  const [modoCaseta, setModoCaseta] = useState(false)
  const [catalogos, setCatalogos] = useState<CatalogosState>({ plantas: [], puestos: [], zonas: [], empleados: [], incidencias: [] })
  const [serverTime, setServerTime] = useState<string>('')

  const cargarCatalogos = useCallback(() => {
    apiFetch('/api/v1/catalogos')
      .then((r) => r.json())
      .then((d) => {
        if (d.status === 'ok') {
          setCatalogos({
            plantas: d.plantas || [],
            puestos: d.puestos || [],
            zonas: d.zonas || [],
            empleados: d.empleados || [],
            incidencias: d.incidencias || [],
          })
        }
      })
      .catch(() => undefined)
  }, [])

  const handleLogout = async () => {
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' })
    } catch {
      // ignore network error on logout
    }
    setAuthToken(null)
    setUser(null)
    setCatalogos({ plantas: [], puestos: [], zonas: [], empleados: [], incidencias: [] })
    setTab('checador')
  }

  useEffect(() => {
    setOnUnauthorized(() => {
      setUser(null)
      setCatalogos({ plantas: [], puestos: [], zonas: [], empleados: [], incidencias: [] })
    })
    const tok = getAuthToken()
    if (!tok) {
      setCheckingAuth(false)
      return
    }
    apiFetch('/api/v1/auth/me')
      .then((r) => r.json())
      .then((d) => {
        if (d.status === 'ok' && d.user) {
          setUser(d.user as AuthUser)
          setServerTime(d.server_time || '')
        } else {
          setAuthToken(null)
        }
      })
      .catch(() => setAuthToken(null))
      .finally(() => setCheckingAuth(false))
  }, [])

  useEffect(() => {
    if (!user) return
    cargarCatalogos()
  }, [user, cargarCatalogos])

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#070B14] text-slate-400 text-sm">
        Verificando sesión...
      </div>
    )
  }

  if (!user) {
    return (
      <LoginView
        onLogin={(loggedUser, srvTime) => {
          setUser(loggedUser)
          if (srvTime) setServerTime(srvTime)
          setTab('checador')
        }}
      />
    )
  }

  const perfilCeps = mapPerfilToCeps(user.perfil)
  const isKioskOnly = perfilCeps === 'CASETA_GUARDIA' || modoCaseta
  const canSabana = perfilCeps !== 'CASETA_GUARDIA'
  const canPersonal = perfilCeps === 'RECURSOS_HUMANOS' || perfilCeps === 'NOMINAS_STPS' || perfilCeps === 'ADMIN'
  const canConsigna = perfilCeps === 'NOMINAS_STPS' || perfilCeps === 'ADMIN'
  const canStps = canPersonal

  const tabs: Array<{ id: TabId; label: string; desktopLabel: string; icon: typeof Clock }> = [
    { id: 'checador', label: 'Checador', desktopLabel: 'Checador Móvil', icon: Clock },
    ...(canSabana
      ? [{ id: 'sabana' as const, label: 'Sábana', desktopLabel: 'Sábana y Excepciones', icon: CalendarRange }]
      : []),
    { id: 'rondines', label: 'Rondines', desktopLabel: 'Rondines y Patrullaje', icon: Route },
    ...(canPersonal
      ? [{ id: 'personal' as const, label: 'Personal', desktopLabel: 'Padrón de Personal', icon: IdCard }]
      : []),
    ...(canConsigna
      ? [{ id: 'consigna' as const, label: 'Consigna', desktopLabel: 'Equipos en Consigna', icon: Smartphone }]
      : []),
    ...(canStps
      ? [{ id: 'reportes_stps' as const, label: 'STPS', desktopLabel: 'Reportes STPS', icon: ShieldCheck }]
      : []),
    ...(perfilCeps === 'ADMIN'
      ? [{ id: 'usuarios' as const, label: 'Usuarios', desktopLabel: 'Gestión de Usuarios', icon: Users }]
      : []),
  ]

  return (
    <div className="min-h-screen flex flex-col bg-[#070B14] text-slate-100 pb-24 md:pb-10">
      {/* Glassmorphic Top Header */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0B1120]/85 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center shadow-lg shadow-sky-500/10">
              <ShieldCheck className="w-6 h-6 text-sky-400" />
            </div>
            <div>
              <div className="font-extrabold tracking-tight text-base sm:text-lg text-white leading-tight">
                CEPS <span className="text-sky-400">SUITE</span>
              </div>
              <div className="text-[11px] text-slate-400 hidden sm:block">
                Control de Asistencia LFT/STPS y Rondines de Patrullaje
              </div>
            </div>
          </div>

          {/* Desktop Navigation (Etapa 1: sin Almacén de Uniformes) */}
          {!isKioskOnly && (
            <nav className="hidden md:flex items-center gap-1.5 bg-slate-900/80 p-1 rounded-xl border border-white/10 flex-wrap">
              {tabs.map((t) => {
                const Icon = t.icon
                const active = tab === t.id
                return (
                  <button
                    key={t.id}
                    onClick={() => setTab(t.id)}
                    className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold transition-all duration-200 ${
                      active
                        ? 'bg-sky-500 text-white shadow-md shadow-sky-500/25'
                        : 'text-slate-400 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {t.desktopLabel}
                  </button>
                )
              })}
            </nav>
          )}

          {/* Connected User + Profile + Kiosk discreet controls + Logout */}
          <div className="flex items-center gap-2.5">
            {isKioskOnly && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTab(tab === 'rondines' ? 'checador' : 'rondines')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
                    tab === 'rondines'
                      ? 'border-sky-400 bg-sky-500 text-white'
                      : 'border-white/15 bg-slate-900 text-slate-300 hover:text-white'
                  }`}
                >
                  <Route className="w-3.5 h-3.5" />
                  <span>{tab === 'rondines' ? 'Checador' : 'Rondines'}</span>
                </button>
                {modoCaseta && perfilCeps !== 'CASETA_GUARDIA' && (
                  <button
                    type="button"
                    onClick={() => { setModoCaseta(false); setTab('checador') }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 text-xs font-bold cursor-pointer"
                  >
                    Salir de Modo Caseta
                  </button>
                )}
              </div>
            )}
            <div className="text-right hidden sm:block">
              <div className="text-xs font-bold text-white leading-tight">{user.nombre_completo}</div>
              <div className="text-[10px] font-semibold text-sky-400">
                {user.perfil}{serverTime ? ` · Juárez ${serverTime.slice(11, 16)}` : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 text-xs font-bold transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Cerrar Sesión</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 pt-5">
        <Suspense
          fallback={
            <div className="space-y-4 animate-pulse">
              <div className="h-44 rounded-2xl bg-slate-900/70 border border-white/10" />
              <div className="h-64 rounded-2xl bg-slate-900/70 border border-white/10" />
            </div>
          }
        >
          {tab === 'checador' && (
            <ChecadorPanel
              user={user}
              plantas={catalogos.plantas}
              puestos={catalogos.puestos}
              empleados={catalogos.empleados}
              incidencias={catalogos.incidencias}
              onCatalogRefresh={cargarCatalogos}
              modoCaseta={modoCaseta}
              onToggleModoCaseta={() => setModoCaseta(true)}
            />
          )}
          {tab === 'sabana' && canSabana && <SabanaPanel zonas={catalogos.zonas || []} plantas={catalogos.plantas} perfil={perfilCeps} />}
          {tab === 'rondines' && <RondinesPanel />}
          {tab === 'personal' && canPersonal && (
            <PersonalPanel
              plantas={catalogos.plantas}
              puestos={catalogos.puestos}
              onCatalogRefresh={cargarCatalogos}
            />
          )}
          {tab === 'consigna' && canConsigna && <EquiposConsignaPanel plantas={catalogos.plantas} />}
          {tab === 'reportes_stps' && canStps && <ReportesStpsPanel zonas={catalogos.zonas || []} plantas={catalogos.plantas} perfil={perfilCeps} />}
          {tab === 'usuarios' && perfilCeps === 'ADMIN' && <UsuariosPanel />}
        </Suspense>
      </main>

      {/* Mobile-First Thumb Bottom Dock (Oculto en Caseta / Modo Caseta) */}
      {!isKioskOnly && (
        <nav className="md:hidden fixed bottom-0 inset-x-0 z-50 border-t border-white/10 bg-[#0B1120]/95 backdrop-blur-lg px-2 py-2 flex items-center justify-around overflow-x-auto">
          {tabs.map((t) => {
            const Icon = t.icon
            const active = tab === t.id
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex flex-col items-center gap-1 px-3 py-1.5 rounded-xl transition-all shrink-0 ${
                  active ? 'text-sky-400 bg-sky-500/10' : 'text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-bold">{t.label}</span>
              </button>
            )
          })}
        </nav>
      )}
    </div>
  )
}
