import { getJuarezDateStr, getJuarezIsoWeekAndYear } from '../lib/juarezDate'
import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CalendarRange,
  Download,
  IdCard,
  ShieldCheck,
  Smartphone,
  TabletSmartphone,
  Compass,
  UserPlus,
} from 'lucide-react'
import { apiFetch } from '../lib/api'
import type { PerfilCeps } from '../App'

export type InicioTargetTab =
  | 'checador'
  | 'sabana'
  | 'sabana_alerta58'
  | 'rondines'
  | 'personal'
  | 'consigna'
  | 'reportes_stps'
  | 'usuarios'
  | 'modo_caseta'

interface Props {
  perfil: PerfilCeps
  nombreUsuario: string
  onNavigate: (target: InicioTargetTab) => void
}

export function InicioPanel({ perfil, nombreUsuario, onNavigate }: Props) {
  const [vaciosPendientes, setVaciosPendientes] = useState<number | null>(null)
  const [alertas58, setAlertas58] = useState<number | null>(null)
  const [descargandoExcel, setDescargandoExcel] = useState(false)
  const [err, setErr] = useState('')
  const [semanaInfo, setSemanaInfo] = useState<{ semana: number; anio: number }>(() => getJuarezIsoWeekAndYear())

  useEffect(() => {
    let activo = true
    apiFetch('/api/v1/sabana')
      .then((r) => r.json())
      .then((d) => {
        if (!activo || d?.status !== 'ok') return
        const res = d.resumen || {}
        setVaciosPendientes(Number(res.dias_vacios_pendientes ?? 0))
        const filas = Array.isArray(d.filas) ? d.filas : []
        const count58 = filas.filter((f: any) => Number(f.horas_semana || 0) >= 58 || Boolean(f.alerta_58h)).length
        setAlertas58(Number(res.alertas_58h ?? count58))
        if (d.semana && d.anio) setSemanaInfo({ semana: Number(d.semana), anio: Number(d.anio) })
      })
      .catch(() => {})
    return () => { activo = false }
  }, [])

  const descargarExcelNomina = async () => {
    if (descargandoExcel) return
    setDescargandoExcel(true)
    setErr('')
    try {
      const r = await apiFetch('/api/v1/checadas/export-excel')
      if (!r.ok) throw new Error('No se pudo generar el archivo Excel')
      const blob = await r.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `CEPS_Nomina_${getJuarezDateStr()}.xlsx`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error descargando Excel de Nómina')
    } finally {
      setDescargandoExcel(false)
    }
  }

  const canSupervisor = perfil === 'SUPERVISOR' || perfil === 'ADMIN'
  const canPersonal = perfil === 'RECURSOS_HUMANOS' || perfil === 'NOMINAS_STPS' || perfil === 'SOLO_LECTURA' || perfil === 'ADMIN'
  const canConsigna = perfil === 'NOMINAS_STPS' || perfil === 'SOLO_LECTURA' || perfil === 'ADMIN'
  const canRondines = perfil === 'SUPERVISOR' || perfil === 'ADMIN' || perfil === 'NOMINAS_STPS' || perfil === 'SOLO_LECTURA'

  const formatWeekRange = (anio: number, semana: number) => {
    const jan4 = new Date(Date.UTC(anio, 0, 4))
    const day = jan4.getUTCDay() || 7
    const mon1 = new Date(jan4.getTime() - (day - 1) * 86400000)
    const start = new Date(mon1.getTime() + (semana - 1) * 7 * 86400000)
    const end = new Date(start.getTime() + 6 * 86400000)
    const fmt = (dt: Date) =>
      dt.toLocaleDateString('es-MX', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' }).replace('.', '')
    return `Semana ${semana} · ${fmt(start)} – ${fmt(end)}`
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-white/10 bg-zinc-900/75 p-5 sm:p-7">
        <div className="text-xs font-mono uppercase tracking-widest text-[#D4AF37]">
          Bienvenido, {nombreUsuario}
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-white mt-1">
          ¿Qué necesitas hacer hoy?
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D4AF37]/30 bg-[#D4AF37]/15 px-3 py-1 text-xs font-bold text-[#E5C158]">
            <CalendarRange className="w-3.5 h-3.5" />
            {formatWeekRange(semanaInfo.anio, semanaInfo.semana)}
          </span>
          <p className="text-xs sm:text-sm text-zinc-400">
            Accesos directos guiados para tu perfil operativo en la semana activa.
          </p>
        </div>
      </div>

      {err && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-3 text-xs font-semibold text-rose-200">
          {err}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {canSupervisor && (
          <button
            type="button"
            onClick={() => onNavigate('checador')}
            className="text-left rounded-2xl border border-[#D4AF37]/30 bg-zinc-900/80 hover:bg-zinc-800/90 hover:border-[#D4AF37] p-5 transition flex flex-col justify-between gap-4 cursor-pointer"
          >
            <div className="w-11 h-11 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/30 flex items-center justify-center text-[#D4AF37]">
              <UserPlus className="w-6 h-6" />
            </div>
            <div>
              <div className="text-base font-extrabold text-white">Registrar apoyo o contingencia</div>
              <div className="text-xs text-zinc-400 mt-1">
                Asistente guiado de 4 pasos para cubrir descansos, dobletes o contingencias.
              </div>
            </div>
          </button>
        )}

        <button
          type="button"
          onClick={() => onNavigate('sabana')}
          className="text-left rounded-2xl border border-white/10 bg-zinc-900/80 hover:bg-zinc-800/90 hover:border-[#D4AF37] p-5 transition flex flex-col justify-between gap-4 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <div className="w-11 h-11 rounded-xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center text-indigo-400">
              <CalendarRange className="w-6 h-6" />
            </div>
            {vaciosPendientes !== null && (
              <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-1 text-xs font-bold text-amber-300">
                {vaciosPendientes} Días vacíos pendientes
              </span>
            )}
          </div>
          <div>
            <div className="text-base font-extrabold text-white">Sábana y Excepciones</div>
            <div className="text-xs text-zinc-400 mt-1">
              Revisa asistencia semanal, vacíos pendientes y captura rápida de incidencias.
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('sabana_alerta58')}
          className="text-left rounded-2xl border border-amber-500/30 bg-zinc-900/80 hover:bg-zinc-800/90 hover:border-amber-400 p-5 transition flex flex-col justify-between gap-4 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-400">
              <AlertTriangle className="w-6 h-6" />
            </div>
            {alertas58 !== null && (
              <span className="rounded-full bg-rose-500/15 border border-rose-500/30 px-2.5 py-1 text-xs font-bold text-rose-300">
                {alertas58} en alerta
              </span>
            )}
          </div>
          <div>
            <div className="text-base font-extrabold text-white">Alertas de horas (&gt;=58h)</div>
            <div className="text-xs text-zinc-400 mt-1">
              Abre directo los guardias en límite preventivo semanal de horas.
            </div>
          </div>
        </button>

        <button
          type="button"
          disabled={descargandoExcel}
          onClick={() => void descargarExcelNomina()}
          className="text-left rounded-2xl border border-emerald-500/30 bg-zinc-900/80 hover:bg-zinc-800/90 hover:border-emerald-400 p-5 transition flex flex-col justify-between gap-4 cursor-pointer disabled:opacity-50"
        >
          <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-400">
            <Download className="w-6 h-6" />
          </div>
          <div>
            <div className="text-base font-extrabold text-white">
              {descargandoExcel ? 'Descargando Excel...' : 'Descargar Excel Nómina (.xlsx)'}
            </div>
            <div className="text-xs text-zinc-400 mt-1">
              Descarga directa en 1 toque de la semana operativa activa.
            </div>
          </div>
        </button>

        {canRondines && (
          <button
            type="button"
            onClick={() => onNavigate('rondines')}
            className="text-left rounded-2xl border border-indigo-500/30 bg-zinc-900/80 hover:bg-zinc-800/90 hover:border-indigo-400 p-5 transition flex flex-col justify-between gap-4 cursor-pointer"
          >
            <div className="w-11 h-11 rounded-xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center text-indigo-400">
              <Compass className="w-6 h-6" />
            </div>
            <div>
              <div className="text-base font-extrabold text-white">Rondines y Patrullaje</div>
              <div className="text-xs text-zinc-400 mt-1">
                Inicia recorridos por códigos QR o NFC y consulta el semáforo de cumplimiento por planta.
              </div>
            </div>
          </button>
        )}

        {canPersonal && (
          <button
            type="button"
            onClick={() => onNavigate('reportes_stps')}
            className="text-left rounded-2xl border border-white/10 bg-zinc-900/80 hover:bg-zinc-800/90 hover:border-[#D4AF37] p-5 transition flex flex-col justify-between gap-4 cursor-pointer"
          >
            <div className="w-11 h-11 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/30 flex items-center justify-center text-[#D4AF37]">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <div className="text-base font-extrabold text-white">Reportes STPS</div>
              <div className="text-xs text-zinc-400 mt-1">
                Cumplimiento laboral LFT, horas extra y reportes oficiales.
              </div>
            </div>
          </button>
        )}

        {canPersonal && (
          <button
            type="button"
            onClick={() => onNavigate('personal')}
            className="text-left rounded-2xl border border-white/10 bg-zinc-900/80 hover:bg-zinc-800/90 hover:border-[#D4AF37] p-5 transition flex flex-col justify-between gap-4 cursor-pointer"
          >
            <div className="w-11 h-11 rounded-xl bg-violet-500/15 border border-violet-400/30 flex items-center justify-center text-violet-400">
              <IdCard className="w-6 h-6" />
            </div>
            <div>
              <div className="text-base font-extrabold text-white">Padrón de Personal</div>
              <div className="text-xs text-zinc-400 mt-1">
                Alta, bajas, credenciales QR y actualización de plantilla.
              </div>
            </div>
          </button>
        )}

        {canConsigna && (
          <button
            type="button"
            onClick={() => onNavigate('consigna')}
            className="text-left rounded-2xl border border-white/10 bg-zinc-900/80 hover:bg-zinc-800/90 hover:border-[#D4AF37] p-5 transition flex flex-col justify-between gap-4 cursor-pointer"
          >
            <div className="w-11 h-11 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-400">
              <Smartphone className="w-6 h-6" />
            </div>
            <div>
              <div className="text-base font-extrabold text-white">Equipos en Consigna</div>
              <div className="text-xs text-zinc-400 mt-1">
                Autoriza dispositivos de caseta por planta y genera acuses PDF.
              </div>
            </div>
          </button>
        )}

        {perfil !== 'SOLO_LECTURA' && (
        <button
          type="button"
          onClick={() => onNavigate('modo_caseta')}
          className="text-left rounded-2xl border border-white/10 bg-zinc-900/80 hover:bg-zinc-800/90 hover:border-emerald-400 p-5 transition flex flex-col justify-between gap-4 cursor-pointer"
        >
          <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-400">
            <TabletSmartphone className="w-6 h-6" />
          </div>
          <div>
            <div className="text-base font-extrabold text-white">Abrir Modo Caseta (Kiosco)</div>
            <div className="text-xs text-zinc-400 mt-1">
              Cambia al asistente tipo cajero de 2 toques para demostración o tablet de caseta.
            </div>
          </div>
        </button>
        )}
      </div>
    </div>
  )
}
