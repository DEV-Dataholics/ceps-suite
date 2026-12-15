import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { ShieldCheck, Clock, Route, Package, UserCog, CalendarRange } from 'lucide-react'

const ChecadorPanel = lazy(() => import('./components/ChecadorPanel').then((m) => ({ default: m.ChecadorPanel })))
const RondinesPanel = lazy(() => import('./components/RondinesPanel').then((m) => ({ default: m.RondinesPanel })))
const UniformesPanel = lazy(() => import('./components/UniformesPanel').then((m) => ({ default: m.UniformesPanel })))
const SabanaPanel = lazy(() => import('./components/SabanaPanel').then((m) => ({ default: m.SabanaPanel })))
const ReportesStpsPanel = lazy(() => import('./components/ReportesStpsPanel'))

export type PerfilCeps =
  | 'CASETA_GUARDIA'
  | 'SUPERVISOR'
  | 'RECURSOS_HUMANOS'
  | 'NOMINAS_STPS'
  | 'ADMIN'

export const PERFILES_CEPS: Array<{ id: PerfilCeps; label: string }> = [
  { id: 'CASETA_GUARDIA', label: 'Caseta / Guardia' },
  { id: 'SUPERVISOR', label: 'Jefe de Grupo / Supervisor' },
  { id: 'RECURSOS_HUMANOS', label: 'Recursos Humanos' },
  { id: 'NOMINAS_STPS', label: 'Nóminas y Cumplimiento STPS' },
  { id: 'ADMIN', label: 'Administrador' },
]

interface HealthState {
  status: string
  plantas: number
  incidencias: number
}

export interface CatalogosState {
  plantas: Array<{
    id: number
    codigo_planta: string
    nombre: string
    zona_nombre: string
    cruza_medianoche: number
    requiere_evidencia_foto?: number
  }>
  empleados: Array<{ id: number; numero_empleado: string; nombre_completo: string; qr_token: string; planta_base_id: number | null }>
  puestos: Array<{ id: number; codigo_sufijo: string; nombre: string }>
  zonas?: Array<{ id: number; codigo: string; nombre: string }>
  incidencias: Array<{ codigo: string; nombre: string }>
  equipos_consigna: Array<{ id: number; device_token: string; nombre_equipo: string; planta_id: number; codigo_planta: string; planta_nombre: string }>
}

const TABS = [
  { id: 'checador' as const, label: 'Checador', desktopLabel: 'Checador Móvil', icon: Clock },
  { id: 'sabana' as const, label: 'Sábana', desktopLabel: 'Sábana y Excepciones', icon: CalendarRange },
  { id: 'rondines' as const, label: 'Rondines', desktopLabel: 'Rondines y Patrullaje', icon: Route },
  { id: 'uniformes' as const, label: 'Almacén', desktopLabel: 'Almacén Operativo', icon: Package },
  { id: 'reportes_stps' as const, label: 'STPS', desktopLabel: 'Reportes STPS', icon: ShieldCheck },
]

function getOrCreateDeviceToken(): string {
  const key = 'ceps_device_token'
  let tok = localStorage.getItem(key)
  if (!tok) {
    tok = 'DEV-' + Math.random().toString(36).slice(2, 10).toUpperCase()
    localStorage.setItem(key, tok)
  }
  return tok
}

export default function App() {
  const [tab, setTab] = useState<'checador' | 'sabana' | 'rondines' | 'uniformes'
  | 'reportes_stps'>('checador')
  const [perfil, setPerfil] = useState<PerfilCeps>(() => {
    const saved = localStorage.getItem('ceps_perfil') as PerfilCeps | null
    return saved || 'ADMIN'
  })
  const [deviceToken] = useState<string>(() => getOrCreateDeviceToken())
  const [health, setHealth] = useState<HealthState | null>(null)
  const [catalogos, setCatalogos] = useState<CatalogosState>({
    plantas: [],
    empleados: [],
    puestos: [],
    incidencias: [],
    equipos_consigna: [],
  })

  const cargarCatalogos = useCallback(() => {
    fetch('/api/v1/catalogos')
      .then((r) => r.json())
      .then((d) => {
        if (d.status === 'ok') {
          setCatalogos({
            plantas: d.plantas || [],
            empleados: d.empleados || [],
            puestos: d.puestos || [],
            incidencias: d.incidencias || [],
            equipos_consigna: d.equipos_consigna || [],
          })
        }
      })
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    fetch('/api/v1/health')
      .then((r) => r.json())
      .then((d: HealthState) => setHealth(d))
      .catch(() => setHealth(null))
    cargarCatalogos()
  }, [cargarCatalogos])

  const handlePerfilChange = (p: PerfilCeps) => {
    setPerfil(p)
    localStorage.setItem('ceps_perfil', p)
  }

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
                Control de Asistencia LFT/STPS y Rondines
              </div>
            </div>
          </div>

          {/* Desktop Navigation */}
          <nav className="hidden md:flex items-center gap-1.5 bg-slate-900/80 p-1 rounded-xl border border-white/10">
            {TABS.filter((t) => !(perfil === 'CASETA_GUARDIA' && t.id === 'sabana') && !(t.id === 'reportes_stps' && !['RECURSOS_HUMANOS', 'NOMINAS_STPS', 'ADMIN'].includes(perfil))).map((t) => {
              const Icon = t.icon
              const active = tab === t.id
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-all duration-200 ${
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

          {/* Profile Switcher & Health Pill */}
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center gap-1.5 bg-slate-900/90 border border-white/10 rounded-xl px-2.5 py-1.5">
              <UserCog className="w-3.5 h-3.5 text-sky-400" />
              <select
                aria-label="Perfil activo"
                value={perfil}
                onChange={(e) => handlePerfilChange(e.target.value as PerfilCeps)}
                className="bg-transparent text-[11px] font-bold text-white focus:outline-none cursor-pointer"
              >
                {PERFILES_CEPS.map((p) => (
                  <option key={p.id} value={p.id} className="bg-slate-900 text-white">
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div
              className={`hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-[11px] font-bold border ${
                health?.status === 'ok'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-400'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  health?.status === 'ok' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                }`}
              />
              {health?.status === 'ok'
                ? `${health.plantas} plantas`
                : 'Conectando...'}
            </div>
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
              plantas={catalogos.plantas}
              empleados={catalogos.empleados}
              puestos={catalogos.puestos}
              equiposConsigna={catalogos.equipos_consigna}
              perfil={perfil}
              deviceToken={deviceToken}
              onReloadCatalogos={cargarCatalogos}
            />
          )}
          {tab === 'sabana' && perfil !== 'CASETA_GUARDIA' && <SabanaPanel zonas={catalogos.zonas || []} plantas={catalogos.plantas} perfil={perfil} />}
          {tab === 'reportes_stps' && ['RECURSOS_HUMANOS', 'NOMINAS_STPS', 'ADMIN'].includes(perfil) && <ReportesStpsPanel zonas={catalogos.zonas || []} plantas={catalogos.plantas} perfil={perfil} />}
          {tab === 'reportes_stps' && ['RECURSOS_HUMANOS', 'NOMINAS_STPS', 'ADMIN'].includes(perfil) && <ReportesStpsPanel zonas={catalogos.zonas || []} plantas={catalogos.plantas} perfil={perfil} />}
          {tab === 'rondines' && <RondinesPanel />}
          {tab === 'uniformes' && <UniformesPanel />}
        </Suspense>
      </main>

      {/* Mobile-First Thumb Bottom Dock */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-50 border-t border-white/10 bg-[#0B1120]/95 backdrop-blur-lg px-3 py-2 flex items-center justify-around">
        {TABS.filter((t) => !(perfil === 'CASETA_GUARDIA' && t.id === 'sabana') && !(t.id === 'reportes_stps' && !['RECURSOS_HUMANOS', 'NOMINAS_STPS', 'ADMIN'].includes(perfil))).map((t) => {
          const Icon = t.icon
          const active = tab === t.id
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex flex-col items-center gap-1 px-4 py-1.5 rounded-xl transition-all ${
                active ? 'text-sky-400 bg-sky-500/10' : 'text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[11px] font-bold">{t.label}</span>
            </button>
          )
        })}
      </nav>
    </div>
  )
}
