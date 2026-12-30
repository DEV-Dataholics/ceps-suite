import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { ShieldCheck, Clock, Route, Users, LogOut, IdCard, Smartphone, CalendarRange, Home, MoreHorizontal, X, WifiOff, RefreshCw, Download } from 'lucide-react'
import { cacheCatalogos, cacheUser, getCachedCatalogos, getCachedUser, getOfflineQueue, syncOfflineQueue } from './lib/offlineQueue'
import { apiFetch, getAuthToken, setAuthToken, setOnUnauthorized, type AuthUser, type PerfilOperativo } from './lib/api'
import { LoginView } from './components/LoginView'
import type { InicioTargetTab } from './components/InicioPanel'

const InicioPanel = lazy(() => import('./components/InicioPanel').then((m) => ({ default: m.InicioPanel })))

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
  | 'SOLO_LECTURA'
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
    case 'Solo Lectura':
      return 'SOLO_LECTURA'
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

type TabId = 'inicio' | 'checador' | 'sabana' | 'rondines' | 'personal' | 'consigna' | 'reportes_stps' | 'usuarios'

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [checkingAuth, setCheckingAuth] = useState<boolean>(Boolean(getAuthToken()))
  const [tab, setTab] = useState<TabId>('inicio')
  const [modoCaseta, setModoCaseta] = useState(false)
  const [masOpen, setMasOpen] = useState(false)
  const [sabanaFiltroInicial, setSabanaFiltroInicial] = useState<'TODOS' | 'VACIOS' | 'PREVENTIVO' | 'MEDIA' | 'CRITICA'>('TODOS')
  const [catalogos, setCatalogos] = useState<CatalogosState>({ plantas: [], puestos: [], zonas: [], empleados: [], incidencias: [] })
  const [serverTime, setServerTime] = useState<string>('')
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true)
  const [pendingOffline, setPendingOffline] = useState<number>(() => getOfflineQueue().length)
  const [syncingOffline, setSyncingOffline] = useState(false)
  const [installPrompt, setInstallPrompt] = useState<any>(null)
  const [showIosTip, setShowIosTip] = useState(false)
  const [isStandalone, setIsStandalone] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false
    return window.matchMedia?.('(display-mode: standalone)').matches || (window.navigator as any).standalone === true
  })
  const isIos = typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent)

  useEffect(() => {
    const onBip = (e: Event) => {
      e.preventDefault()
      setInstallPrompt(e)
    }
    const onInstalled = () => {
      setIsStandalone(true)
      setInstallPrompt(null)
    }
    window.addEventListener('beforeinstallprompt', onBip)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onBip)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  const handleInstallApp = async () => {
    if (installPrompt) {
      await installPrompt.prompt()
      const choice = await installPrompt.userChoice?.catch(() => null)
      if (choice?.outcome === 'accepted') {
        setIsStandalone(true)
      }
      setInstallPrompt(null)
    } else if (isIos) {
      setShowIosTip((v) => !v)
    }
  }

  const ejecutarSincronizacion = useCallback(async () => {
    if (!navigator.onLine) return
    setSyncingOffline(true)
    try {
      const res = await syncOfflineQueue()
      setPendingOffline(res.remaining)
    } finally {
      setSyncingOffline(false)
    }
  }, [])

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true)
      void ejecutarSincronizacion()
    }
    const onOffline = () => setIsOnline(false)
    const onQueue = () => setPendingOffline(getOfflineQueue().length)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    window.addEventListener('ceps-offline-queue-changed', onQueue)
    if (navigator.onLine && getOfflineQueue().length > 0) {
      void ejecutarSincronizacion()
    }
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('ceps-offline-queue-changed', onQueue)
    }
  }, [ejecutarSincronizacion])

  const cargarCatalogos = useCallback(() => {
    apiFetch('/api/v1/catalogos')
      .then((r) => r.json())
      .then((d) => {
        if (d.status === 'ok') {
          const catObj = {
            plantas: d.plantas || [],
            puestos: d.puestos || [],
            zonas: d.zonas || [],
            empleados: d.empleados || [],
            incidencias: d.incidencias || [],
          }
          setCatalogos(catObj)
          cacheCatalogos(catObj)
        }
      })
      .catch(() => {
        const cached = getCachedCatalogos()
        if (cached) setCatalogos(cached)
      })
  }, [])

  const handleLogout = async () => {
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' })
    } catch {
      // ignore network error on logout
    }
    setAuthToken(null)
    cacheUser(null)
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
          const u = d.user as AuthUser
          setUser(u)
          cacheUser(u)
          setServerTime(d.server_time || '')
          setTab(mapPerfilToCeps(u.perfil) === 'CASETA_GUARDIA' ? 'checador' : 'inicio')
        } else {
          setAuthToken(null)
          cacheUser(null)
        }
      })
      .catch(() => {
        const cachedU = getCachedUser()
        if (cachedU) {
          setUser(cachedU)
          const cachedCat = getCachedCatalogos()
          if (cachedCat) setCatalogos(cachedCat)
          setTab(mapPerfilToCeps(cachedU.perfil) === 'CASETA_GUARDIA' ? 'checador' : 'inicio')
        }
      })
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
          cacheUser(loggedUser)
          if (srvTime) setServerTime(srvTime)
          setTab(mapPerfilToCeps(loggedUser.perfil) === 'CASETA_GUARDIA' ? 'checador' : 'inicio')
        }}
      />
    )
  }

  const perfilCeps = mapPerfilToCeps(user.perfil)
  const isSoloLectura = perfilCeps === 'SOLO_LECTURA'
  const isKioskOnly = perfilCeps === 'CASETA_GUARDIA' || modoCaseta
  const canSabana = perfilCeps !== 'CASETA_GUARDIA'
  const canPersonal = perfilCeps === 'RECURSOS_HUMANOS' || perfilCeps === 'NOMINAS_STPS' || isSoloLectura || perfilCeps === 'ADMIN'
  const canConsigna = perfilCeps === 'NOMINAS_STPS' || isSoloLectura || perfilCeps === 'ADMIN'
  const canStps = canPersonal

  const tabs: Array<{ id: TabId; label: string; desktopLabel: string; icon: typeof Clock }> = [
    ...(perfilCeps !== 'CASETA_GUARDIA'
      ? [{ id: 'inicio' as const, label: 'Inicio', desktopLabel: 'Inicio', icon: Home }]
      : []),
    ...(!isSoloLectura ? [{ id: 'checador' as const, label: 'Checador', desktopLabel: 'Checador Móvil', icon: Clock }] : []),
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

  const primaryMobileIds: TabId[] = ['inicio', 'sabana', 'reportes_stps', 'rondines']
  const primaryMobileTabs = tabs.filter((t) => primaryMobileIds.includes(t.id)).slice(0, 4)
  const secondaryMobileTabs = tabs.filter((t) => !primaryMobileIds.includes(t.id))

  const handleInicioNavigate = (target: InicioTargetTab) => {
    if (target === 'modo_caseta') {
      setModoCaseta(true)
      setTab('checador')
      return
    }
    if (target === 'sabana_alerta58') {
      setSabanaFiltroInicial('CRITICA')
      setTab('sabana')
      return
    }
    if (target === 'sabana') {
      setSabanaFiltroInicial('TODOS')
    }
    setTab(target)
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#070B14] text-slate-100 pb-24 md:pb-10">
      {/* Glassmorphic Top Header (Doble Franja en Escritorio) */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0B1120]/90 backdrop-blur-md">
        {/* Franja Superior 1: Identidad, Reloj y Sesión Activa */}
        <div className="max-w-screen-2xl mx-auto px-3 lg:px-5 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0A162B] border border-[#D4AF37]/40 flex items-center justify-center shadow-lg shadow-sky-950/40 p-1 shrink-0">
              <img src="/ceps-logo.png" alt="CEPS Paso del Norte" className="w-full h-full object-contain" />
            </div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="font-extrabold tracking-tight text-sm sm:text-base text-white leading-tight whitespace-nowrap">
                CEPS <span className="text-[#D4AF37]">PASO DEL NORTE</span>
              </div>
              <span className="hidden min-[1360px]:inline text-xs text-slate-400 border-l border-white/10 pl-2.5 whitespace-nowrap">
                Seguridad Privada y Custodia · Control LFT / STPS
              </span>
              <span className="hidden lg:inline min-[1360px]:hidden text-xs text-slate-400 border-l border-white/10 pl-2.5 whitespace-nowrap">
                Control LFT / STPS
              </span>
              {serverTime && (
                <span className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-mono text-emerald-300 whitespace-nowrap shrink-0">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  Cd. Juárez · {serverTime.slice(11, 16)} MST
                </span>
              )}
            </div>
          </div>

          {/* Connected User + Profile + Kiosk controls + Logout */}
          <div className="flex items-center gap-2 shrink-0">
            {!isKioskOnly && !isSoloLectura && (
              <button
                type="button"
                onClick={() => { setModoCaseta(true); setTab('checador') }}
                className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-sky-400/30 bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 text-xs font-bold whitespace-nowrap shrink-0 transition cursor-pointer"
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Modo Caseta</span>
              </button>
            )}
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
                    onClick={() => { setModoCaseta(false); setTab('inicio') }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 text-xs font-bold cursor-pointer"
                  >
                    Salir de Modo Caseta
                  </button>
                )}
              </div>
            )}
            {!isStandalone && (installPrompt || isIos) && (
              <button
                type="button"
                onClick={() => void handleInstallApp()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-sky-400/50 bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 text-[11px] font-extrabold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Instalar App</span>
              </button>
            )}
            {(!isOnline || pendingOffline > 0) && (
              <div className="flex items-center gap-1.5 shrink-0">
                {!isOnline ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-amber-500/50 bg-amber-500/15 text-amber-300 text-[11px] font-extrabold whitespace-nowrap">
                    <WifiOff className="w-3.5 h-3.5" />
                    <span>Sin conexión · {pendingOffline} {pendingOffline === 1 ? 'pendiente' : 'pendientes'}</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={syncingOffline}
                    onClick={() => void ejecutarSincronizacion()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-emerald-500/50 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-[11px] font-extrabold whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingOffline ? 'animate-spin' : ''}`} />
                    <span>{syncingOffline ? 'Sincronizando...' : `Sincronizar Ahora (${pendingOffline})`}</span>
                  </button>
                )}
              </div>
            )}
            <div className="hidden sm:flex items-center gap-2 rounded-xl border border-white/10 bg-slate-900/80 px-2.5 py-1 shrink-0">
              <span className="w-6 h-6 rounded-full bg-sky-500/20 border border-sky-400/40 text-sky-300 flex items-center justify-center text-[10px] font-extrabold shrink-0">
                {(user.nombre_completo || 'U').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()}
              </span>
              <span className="text-xs font-bold text-white whitespace-nowrap">{user.nombre_completo}</span>
              <span className="rounded-md bg-sky-500/15 border border-sky-400/30 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300 whitespace-nowrap">
                {user.perfil}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 text-xs font-bold whitespace-nowrap shrink-0 transition cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Cerrar Sesión</span>
            </button>
          </div>
        </div>

        {/* Franja Superior 2: Barra Horizontal Exclusiva de Módulos (Escritorio >=1024px) */}
        {!isKioskOnly && (
          <div className="hidden lg:block border-t border-white/5 bg-[#080D19]/85">
            <nav className="max-w-screen-2xl mx-auto px-3 lg:px-5 py-1.5 flex items-center gap-1.5 overflow-x-auto">
              {tabs.map((t) => {
                const Icon = t.icon
                const active = tab === t.id
                return (
                  <button
                    key={t.id}
                    onClick={() => setTab(t.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-all duration-200 cursor-pointer ${
                      active
                        ? 'bg-sky-500 text-white shadow-md shadow-sky-500/25'
                        : 'text-slate-400 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{t.desktopLabel}</span>
                  </button>
                )
              })}
            </nav>
          </div>
        )}

        {showIosTip && !isStandalone && (
          <div className="max-w-screen-2xl mx-auto px-3 lg:px-5 pb-2.5">
            <div className="rounded-xl border border-sky-500/40 bg-sky-950/80 px-3 py-2 text-xs text-sky-100 flex items-center justify-between gap-2">
              <span>Para instalar <strong>CEPS Checador</strong> en iPhone/iPad: toca el ícono <strong>Compartir</strong> en Safari y elige <strong>Agregar a pantalla de inicio</strong>.</span>
              <button type="button" onClick={() => setShowIosTip(false)} className="text-sky-300 font-bold">Cerrar</button>
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-screen-2xl w-full mx-auto px-3 lg:px-5 pt-5">
        <Suspense
          fallback={
            <div className="space-y-4 animate-pulse">
              <div className="h-44 rounded-2xl bg-slate-900/70 border border-white/10" />
              <div className="h-64 rounded-2xl bg-slate-900/70 border border-white/10" />
            </div>
          }
        >
          {tab === 'inicio' && perfilCeps !== 'CASETA_GUARDIA' && (
            <InicioPanel
              perfil={perfilCeps}
              nombreUsuario={user.nombre_completo}
              onNavigate={handleInicioNavigate}
            />
          )}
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
          {tab === 'sabana' && canSabana && <SabanaPanel zonas={catalogos.zonas || []} plantas={catalogos.plantas} puestos={catalogos.puestos} perfil={perfilCeps} initialFiltro={sabanaFiltroInicial} />}
          {tab === 'rondines' && <RondinesPanel readOnly={isSoloLectura} plantas={catalogos.plantas} perfil={perfilCeps} userName={user.nombre_completo} empleados={catalogos.empleados} />}
          {tab === 'personal' && canPersonal && (
            <PersonalPanel
              plantas={catalogos.plantas}
              puestos={catalogos.puestos}
              onCatalogRefresh={cargarCatalogos}
              readOnly={isSoloLectura}
            />
          )}
          {tab === 'consigna' && canConsigna && <EquiposConsignaPanel plantas={catalogos.plantas} readOnly={isSoloLectura} />}
          {tab === 'reportes_stps' && canStps && <ReportesStpsPanel zonas={catalogos.zonas || []} plantas={catalogos.plantas} perfil={perfilCeps} />}
          {tab === 'usuarios' && perfilCeps === 'ADMIN' && <UsuariosPanel />}
        </Suspense>
      </main>

      {/* Mobile & iPad Portrait Bottom Dock (<1024px, máx 5 accesos + Más) */}
      {!isKioskOnly && (
        <>
          {masOpen && (
            <div className="lg:hidden fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end" onClick={() => setMasOpen(false)}>
              <div className="w-full rounded-t-3xl border-t border-white/15 bg-[#0B1120] p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-extrabold text-white">Más opciones</span>
                  <button type="button" onClick={() => setMasOpen(false)} className="p-1.5 rounded-lg bg-slate-800 text-slate-300">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {secondaryMobileTabs.map((t) => {
                    const Icon = t.icon
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => { setTab(t.id); setMasOpen(false) }}
                        className="flex items-center gap-2.5 p-3.5 rounded-xl border border-white/10 bg-slate-900 text-left text-xs font-bold text-white"
                      >
                        <Icon className="w-4 h-4 text-sky-400 shrink-0" />
                        <span>{t.desktopLabel}</span>
                      </button>
                    )
                  })}
                  <button
                    type="button"
                    onClick={() => { setModoCaseta(true); setTab('checador'); setMasOpen(false) }}
                    className="flex items-center gap-2.5 p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-left text-xs font-bold text-emerald-300"
                  >
                    <Smartphone className="w-4 h-4 shrink-0" />
                    <span>Modo Caseta</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-white/10 bg-[#0B1120]/95 backdrop-blur-lg px-2 py-2 flex items-center justify-around">
            {primaryMobileTabs.map((t) => {
              const Icon = t.icon
              const active = tab === t.id
              return (
                <button
                  key={t.id}
                  onClick={() => { setTab(t.id); setMasOpen(false) }}
                  className={`flex flex-col items-center gap-1 px-3 py-1.5 rounded-xl transition-all shrink-0 ${
                    active ? 'text-sky-400 bg-sky-500/10' : 'text-slate-400'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[10px] font-bold">{t.label}</span>
                </button>
              )
            })}
            <button
              type="button"
              onClick={() => setMasOpen((v) => !v)}
              className={`flex flex-col items-center gap-1 px-3 py-1.5 rounded-xl transition-all shrink-0 ${
                masOpen ? 'text-sky-400 bg-sky-500/10' : 'text-slate-400'
              }`}
            >
              <MoreHorizontal className="w-5 h-5" />
              <span className="text-[10px] font-bold">Más</span>
            </button>
          </nav>
        </>
      )}
    </div>
  )
}
