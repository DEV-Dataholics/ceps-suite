import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarDays, Search, AlertTriangle, CheckCircle2, Users, X, Sparkles, FileSpreadsheet } from 'lucide-react'
import type { PerfilCeps } from '../App'
import { apiFetch, sugerirAjustePuesto } from '../lib/api'

interface Props {
  zonas: Array<{ id: number; codigo: string; nombre: string }>
  plantas: Array<{ id: number; codigo_planta: string; nombre: string; zona_nombre: string }>
  puestos?: Array<{ id: number; codigo_sufijo: string; nombre: string }>
  perfil: PerfilCeps
}

interface CeldaInfo {
  tipo: 'CHECADA' | 'EXCEPCION' | 'VACIO'
  valor: string
  horas?: number
  detalle?: string
  ajuste_puesto?: '' | 'VPA' | 'VDA'
  puesto_cubierto_sufijo?: string
  observaciones?: string | null
  descuento_nomina?: boolean
  aplica_facturacion?: boolean
  registrado_por?: string
}

interface SabanaFila {
  empleado_id: number
  numero_empleado: string
  folio_rh: string | null
  nombre_completo: string
  planta_base: string
  codigo_planta: string
  zona_nombre: string
  turno: string
  puesto: string
  puesto_base_sufijo?: string
  celdas: Record<string, CeldaInfo>
  horas_semana: number
  alerta: 'NORMAL' | 'PREVENTIVO' | 'MEDIA' | 'CRITICA'
  dias_vacios: number
  tiempo_extra_h: number
}

interface SabanaResp {
  status: string
  anio: number
  semana: number
  lunes: string
  domingo: string
  dias: string[]
  resumen: {
    dias_vacios_pendientes: number
    preventivo_48_53: number
    alerta_media_54_57: number
    alerta_critica_58: number
  }
  relevos: Array<{ id: number; numero_empleado: string; nombre_completo: string; horas_semana: number }>
  filas: SabanaFila[]
}

const EXCEPCIONES = [
  { codigo: 'D', label: 'D — Descanso', descuento: false, factura: true },
  { codigo: 'F', label: 'F — Falta', descuento: true, factura: false },
  { codigo: 'V', label: 'V — Vacaciones', descuento: false, factura: true },
  { codigo: 'I', label: 'I — Incapacidad', descuento: true, factura: false },
  { codigo: 'P', label: 'P — Permiso sin goce', descuento: true, factura: false },
  { codigo: 'B', label: 'B — Baja', descuento: true, factura: false },
  { codigo: 'C', label: 'C — Capacitación', descuento: false, factura: true },
  { codigo: 'S', label: 'S — Suspensión', descuento: true, factura: false },
  { codigo: 'PP', label: 'PP — Permiso Paternidad', descuento: false, factura: true },
  { codigo: 'PD', label: 'PD — Permiso Defunción', descuento: false, factura: true },
  { codigo: 'PN', label: 'PN — Permiso Nupcias', descuento: false, factura: true },
  { codigo: 'PM', label: 'PM — Permiso Maternidad', descuento: false, factura: true },
]

const DIAS_CORTO = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']

function getIsoWeek(d = new Date()): number {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const dayNum = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1))
  return Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
}

export function SabanaPanel({ zonas, plantas, puestos = [], perfil, initialFiltro = 'TODOS' }: Props & { initialFiltro?: 'TODOS' | 'VACIOS' | 'PREVENTIVO' | 'MEDIA' | 'CRITICA' }) {
  const [anio, setAnio] = useState<number>(() => new Date().getFullYear())
  const [semana, setSemana] = useState<number>(() => getIsoWeek())
  const [zona, setZona] = useState('TODAS')
  const [plantaId, setPlantaId] = useState('0')
  const [busqueda, setBusqueda] = useState('')
  const [soloVacios, setSoloVacios] = useState(false)
  const [filtroCard, setFiltroCard] = useState<'TODOS' | 'VACIOS' | 'PREVENTIVO' | 'MEDIA' | 'CRITICA'>(initialFiltro)
  useEffect(() => {
    setFiltroCard(initialFiltro)
  }, [initialFiltro])
  const [data, setData] = useState<SabanaResp | null>(null)
  const [cargando, setCargando] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  // Modal de captura de excepción (hoja táctil 1 toque) y revisión secuencial de vacíos
  const [modalCell, setModalCell] = useState<{ fila: SabanaFila; fecha: string; celda: CeldaInfo } | null>(null)
  const [excCodigo, setExcCodigo] = useState('D')
  const [excFechaFin, setExcFechaFin] = useState('')
  const [excObs, setExcObs] = useState('')
  const [masMotivosModal, setMasMotivosModal] = useState(false)
  const [ajusteModal, setAjusteModal] = useState<{ fila: SabanaFila; fecha: string; celda: CeldaInfo } | null>(null)
  const [ajSufijo, setAjSufijo] = useState('')
  const [ajTipo, setAjTipo] = useState<'' | 'VPA' | 'VDA'>('')
  const [soloConAjuste, setSoloConAjuste] = useState(false)
  const [colaVacios, setColaVacios] = useState<Array<{ fila: SabanaFila; fecha: string }>>([])
  const [colaIdx, setColaIdx] = useState(0)
  const [revisandoVacios, setRevisandoVacios] = useState(false)
  const [masMotivosCola, setMasMotivosCola] = useState(false)
  const [guardando, setGuardando] = useState(false)

  // Modal confirmación descanso masivo
  const [confirmDescansos, setConfirmDescansos] = useState(false)

  const cargar = useCallback(async () => {
    setCargando(true)
    setErr('')
    try {
      const qs = new URLSearchParams({
        anio: String(anio),
        semana: String(semana),
        zona,
        planta_id: plantaId,
      })
      const r = await apiFetch(`/api/v1/sabana?${qs.toString()}`)
      const d = (await r.json()) as SabanaResp
      if (d.status === 'ok') setData(d)
    } catch {
      setErr('No se pudo cargar la Sábana Semanal.')
    } finally {
      setCargando(false)
    }
  }, [anio, semana, zona, plantaId])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const filasFiltradas = useMemo(() => {
    const rows = data?.filas || []
    const q = busqueda.trim().toLowerCase()
    return rows.filter((f) => {
      if (q && !f.nombre_completo.toLowerCase().includes(q) && !f.numero_empleado.toLowerCase().includes(q)) {
        return false
      }
      if (soloVacios && f.dias_vacios === 0) return false
      if (soloConAjuste) {
        const tieneAj = Object.values(f.celdas || {}).some((c) => c.ajuste_puesto === 'VPA' || c.ajuste_puesto === 'VDA')
        if (!tieneAj) return false
      }
      if (filtroCard === 'VACIOS' && f.dias_vacios === 0) return false
      if (filtroCard === 'PREVENTIVO' && f.alerta !== 'PREVENTIVO') return false
      if (filtroCard === 'MEDIA' && f.alerta !== 'MEDIA') return false
      if (filtroCard === 'CRITICA' && f.alerta !== 'CRITICA') return false
      return true
    })
  }, [data, busqueda, soloVacios, filtroCard])

  const vaciosVisibles = useMemo(() => {
    const out: Array<{ empleado_id: number; fecha: string }> = []
    if (!data) return out
    for (const f of filasFiltradas) {
      for (const d of data.dias) {
        if (f.celdas[d]?.tipo === 'VACIO') {
          out.push({ empleado_id: f.empleado_id, fecha: d })
        }
      }
    }
    return out
  }, [filasFiltradas, data])

  const isReadOnly = perfil === 'SOLO_LECTURA'
  const canEditAjuste = perfil === 'ADMIN' || perfil === 'NOMINAS_STPS' || perfil === 'SUPERVISOR'

  const abrirCelda = (fila: SabanaFila, fecha: string, celda: CeldaInfo) => {
    if (isReadOnly) return
    if (celda.tipo === 'CHECADA') {
      if (!canEditAjuste) return
      const curSuf = celda.puesto_cubierto_sufijo ?? fila.puesto_base_sufijo ?? ''
      setAjusteModal({ fila, fecha, celda })
      setAjSufijo(curSuf)
      setAjTipo((celda.ajuste_puesto as '' | 'VPA' | 'VDA') || sugerirAjustePuesto(fila.puesto_base_sufijo || '', curSuf))
      return
    }
    setModalCell({ fila, fecha, celda })
    setExcCodigo(celda.tipo === 'EXCEPCION' ? celda.valor : 'D')
    setExcFechaFin(fecha)
    setExcObs(celda.observaciones || '')
    setMasMotivosModal(false)
  }

  const guardarAjuste = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (!ajusteModal) return
    setGuardando(true)
    setErr('')
    try {
      const r = await apiFetch('/api/v1/sabana/ajuste-puesto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          empleado_id: ajusteModal.fila.empleado_id,
          fecha: ajusteModal.fecha,
          puesto_cubierto_sufijo: ajSufijo,
          ajuste_puesto: ajTipo,
        }),
      })
      const d = await r.json()
      if (!r.ok || d.status !== 'ok') throw new Error(d.message || 'Error guardando ajuste de puesto')
      setAjusteModal(null)
      setMsg('Ajuste por cambio de puesto guardado correctamente.')
      await cargar()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error guardando ajuste')
    } finally {
      setGuardando(false)
    }
  }

  const guardarExcepcion = async (limpiar = false, codigoOverride?: string) => {
    if (!modalCell) return
    const codigoUsar = codigoOverride ?? excCodigo
    setGuardando(true)
    setErr('')
    try {
      const r = await apiFetch('/api/v1/sabana/excepcion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          empleado_id: modalCell.fila.empleado_id,
          fecha_inicio: modalCell.fecha,
          fecha_fin: excFechaFin || modalCell.fecha,
          codigo_excepcion: limpiar ? 'LIMPIAR' : codigoUsar,
          observaciones: excObs,
          registrado_por: perfil,
        }),
      })
      const d = await r.json()
      if (!r.ok || d.status !== 'ok') throw new Error(d.message || 'Error guardando excepción')
      setMsg(limpiar ? 'Excepción eliminada (celda regresó a Vacío).' : `Excepción ${codigoUsar} guardada (${d.dias_actualizados} día(s)).`)
      setModalCell(null)
      await cargar()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error guardando excepción')
    } finally {
      setGuardando(false)
    }
  }

  const iniciarRevisionVacios = () => {
    const pendientes: Array<{ fila: SabanaFila; fecha: string }> = []
    for (const f of filasFiltradas) {
      for (const fecha of data?.dias || []) {
        const cel = f.celdas[fecha]
        if (!cel || cel.tipo === 'VACIO') {
          pendientes.push({ fila: f, fecha })
        }
      }
    }
    if (pendientes.length === 0) return
    setColaVacios(pendientes)
    setColaIdx(0)
    setMasMotivosCola(false)
    setRevisandoVacios(true)
  }

  const guardarYAvanzarCola = async (codigo: string) => {
    const item = colaVacios[colaIdx]
    if (!item || guardando) return
    setGuardando(true)
    setErr('')
    try {
      const r = await apiFetch('/api/v1/sabana/excepcion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          empleado_id: item.fila.empleado_id,
          fecha_inicio: item.fecha,
          fecha_fin: item.fecha,
          codigo_excepcion: codigo,
          observaciones: '',
          registrado_por: perfil,
        }),
      })
      const d = await r.json()
      if (!r.ok || d.status !== 'ok') throw new Error(d.message || 'Error guardando excepción')
      await cargar()
      if (colaIdx + 1 >= colaVacios.length) {
        setRevisandoVacios(false)
        setMsg('Revisión secuencial de vacíos completada.')
      } else {
        setColaIdx((i) => i + 1)
        setMasMotivosCola(false)
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error guardando excepción')
    } finally {
      setGuardando(false)
    }
  }

  const ejecutarAsignarDescansos = async () => {
    setGuardando(true)
    setErr('')
    try {
      const r = await apiFetch('/api/v1/sabana/asignar-descansos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ celdas: vaciosVisibles, registrado_por: perfil }),
      })
      const d = await r.json()
      if (!r.ok || d.status !== 'ok') throw new Error(d.message || 'Error asignando descansos')
      setMsg(`Se asignó Descanso (D) a ${d.asignados} celda(s) vacías.`)
      setConfirmDescansos(false)
      await cargar()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error en cierre semanal')
    } finally {
      setGuardando(false)
    }
  }

  const descargarExcelSabana = async () => {
    try {
      const qs = new URLSearchParams({ anio: String(anio), semana: String(semana), zona, planta_id: plantaId })
      const r = await apiFetch(`/api/v1/checadas/export-excel?${qs.toString()}`)
      if (!r.ok) throw new Error('Error generando Excel')
      const blob = await r.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `CEPS_Nomina_Sem${semana}_${anio}.xlsx`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'No se pudo descargar el Excel')
    }
  }

  const excInfo = EXCEPCIONES.find((e) => e.codigo === excCodigo)

  return (
    <div className="space-y-5">
      {/* Header & Filters */}
      <section className="rounded-2xl border border-white/10 bg-slate-900/70 backdrop-blur-md p-4 sm:p-6 shadow-xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
          <div>
            <span className="text-[11px] font-mono uppercase tracking-widest text-sky-400">[MOD-01] Matriz Semanal por Excepción</span>
            <h2 className="text-lg sm:text-xl font-extrabold text-white">Sábana Semanal y Excepciones (Lunes a Domingo)</h2>
            {data && (
              <p className="text-xs text-slate-400 mt-0.5">
                Semana {data.semana} · <span className="text-sky-300 font-semibold">{data.lunes}</span> al <span className="text-sky-300 font-semibold">{data.domingo}</span>
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void descargarExcelSabana()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-xs font-extrabold transition"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Excel Nómina (B–U)
            </button>
            {!isReadOnly && (
              <>
                <button
                  type="button"
                  disabled={vaciosVisibles.length === 0 || guardando}
                  onClick={iniciarRevisionVacios}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-300 text-xs font-extrabold transition disabled:opacity-40 cursor-pointer"
                >
                  Revisar vacíos uno por uno ({vaciosVisibles.length})
                </button>
                <button
                  type="button"
                  disabled={vaciosVisibles.length === 0 || guardando}
                  onClick={() => setConfirmDescansos(true)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-300 text-xs font-extrabold transition disabled:opacity-40"
                >
                  <Sparkles className="w-4 h-4" />
                  Asignar Descanso (D) a vacíos visibles ({vaciosVisibles.length})
                </button>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 mb-4">
          <div className="flex items-center gap-2 bg-slate-950/70 border border-white/10 rounded-xl px-3 py-2">
            <CalendarDays className="w-4 h-4 text-sky-400 shrink-0" />
            <select
              value={semana}
              onChange={(e) => setSemana(Number(e.target.value))}
              className="w-full bg-transparent text-xs font-bold text-white focus:outline-none"
            >
              {Array.from({ length: 52 }, (_, i) => i + 1).map((w) => (
                <option key={w} value={w} className="bg-slate-900">Semana {w}</option>
              ))}
            </select>
            <input
              type="number"
              value={anio}
              onChange={(e) => setAnio(Number(e.target.value))}
              className="w-16 bg-slate-900 rounded px-1.5 py-0.5 text-xs text-white text-center"
            />
          </div>

          <select
            value={zona}
            onChange={(e) => setZona(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs font-semibold text-white"
          >
            <option value="TODAS">Todas las Zonas</option>
            {zonas.map((z) => (
              <option key={z.id} value={z.nombre}>{z.nombre}</option>
            ))}
          </select>

          <select
            value={plantaId}
            onChange={(e) => setPlantaId(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs font-semibold text-white"
          >
            <option value="0">Todas las Plantas</option>
            {plantas.map((p) => (
              <option key={p.id} value={p.id}>{p.codigo_planta} — {p.nombre}</option>
            ))}
          </select>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar guardia o No. emp..."
              className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white placeholder:text-slate-500"
            />
          </div>

          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs font-semibold text-slate-300 cursor-pointer">
            <input type="checkbox" checked={soloVacios} onChange={(e) => setSoloVacios(e.target.checked)} className="rounded" />
            Solo con días vacíos pendientes
          </label>
        </div>

        {/* 4 Interactive KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { key: 'VACIOS' as const, label: 'Días Vacíos Pendientes', val: data?.resumen.dias_vacios_pendientes ?? 0, color: 'sky' },
            { key: 'PREVENTIVO' as const, label: 'Preventivo (48h a 53.9h)', val: data?.resumen.preventivo_48_53 ?? 0, color: 'amber' },
            { key: 'MEDIA' as const, label: 'Alerta Media (54h a 57.9h)', val: data?.resumen.alerta_media_54_57 ?? 0, color: 'orange' },
            { key: 'CRITICA' as const, label: 'Alerta Crítica (>=58h — Relevar)', val: data?.resumen.alerta_critica_58 ?? 0, color: 'rose' },
          ].map((card) => {
            const active = filtroCard === card.key
            return (
              <button
                key={card.key}
                type="button"
                onClick={() => setFiltroCard((prev) => (prev === card.key ? 'TODOS' : card.key))}
                className={`text-left p-3.5 rounded-xl border transition ${
                  active
                    ? 'bg-sky-500/20 border-sky-400 ring-2 ring-sky-400/30'
                    : 'bg-slate-950/60 border-white/10 hover:border-white/25'
                }`}
              >
                <div className="text-[11px] font-bold text-slate-400">{card.label}</div>
                <div className="text-2xl font-black text-white mt-1 tabular-nums">{card.val}</div>
              </button>
            )
          })}
        </div>

        {/* Support Relief Box when Alerta Critica selected */}
        {filtroCard === 'CRITICA' && (data?.relevos?.length ?? 0) > 0 && (
          <div className="mt-4 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30">
            <div className="flex items-center gap-2 text-xs font-extrabold text-rose-300 mb-2">
              <Users className="w-4 h-4" /> Guardias de Apoyo / OTROS disponibles para relevo (menor acumulado semanal):
            </div>
            <div className="flex flex-wrap gap-2">
              {data!.relevos.map((rel) => (
                <span key={rel.id} className="px-2.5 py-1 rounded-lg bg-slate-950/80 border border-white/10 text-[11px] text-white">
                  <strong>{rel.numero_empleado}</strong> — {rel.nombre_completo} (<span className="text-emerald-400 font-bold">{rel.horas_semana}h</span>)
                </span>
              ))}
            </div>
          </div>
        )}

        {msg && <div className="mt-3 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold">{msg}</div>}
        {err && <div className="mt-3 px-3 py-2 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-bold">{err}</div>}
      </section>

      {/* Weekly Matrix: Mobile Cards (<768px) + Sticky iPad/Desktop Table */}
      <section className="rounded-2xl border border-white/10 bg-slate-900/70 backdrop-blur-md p-4">
        {cargando && !data ? (
          <div className="py-12 text-center text-xs text-slate-400">Cargando matriz semanal...</div>
        ) : (
          <>
          {/* Mobile Vertical Cards (<768px) */}
          <div className="md:hidden space-y-3">
            {filasFiltradas.map((f) => (
              <div key={f.empleado_id} className="rounded-xl border border-white/10 bg-slate-950/85 p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-white">{f.nombre_completo}</div>
                    <div className="text-[11px] font-mono text-slate-400">#{f.numero_empleado} · {f.planta_base}</div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-bold ${
                    Number(f.horas_semana || 0) >= 58 ? 'bg-rose-500/20 text-rose-300' : 'bg-sky-500/15 text-sky-300'
                  }`}>
                    {f.horas_semana}h
                  </span>
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {(data?.dias || []).map((fecha, idx) => {
                    const cel = f.celdas[fecha] || { tipo: 'VACIO', valor: '' }
                    const isChecada = cel.tipo === 'CHECADA'
                    const isExc = cel.tipo === 'EXCEPCION'
                    return (
                      <button
                        key={fecha}
                        type="button"
                        disabled={isChecada && !canEditAjuste}
                        onClick={() => abrirCelda(f, fecha, cel)}
                        className={`flex flex-col items-center justify-center py-2 px-1 rounded-lg border text-center min-h-[52px] ${
                          isChecada
                            ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                            : isExc
                              ? 'bg-amber-500/15 border-amber-500/40 text-amber-300 cursor-pointer'
                              : 'bg-slate-900 border-dashed border-sky-400/50 text-sky-300 cursor-pointer'
                        }`}
                      >
                        <span className="text-[9px] uppercase text-slate-400">{DIAS_CORTO[idx]}</span>
                        <span className="text-[10px] font-mono text-slate-300">{fecha.slice(8, 10)}</span>
                        <span className="text-[11px] font-extrabold mt-0.5">{cel.valor || 'Vacío'}</span>
                        {cel.ajuste_puesto && (
                          <span className={`mt-0.5 px-1 rounded text-[9px] font-black ${cel.ajuste_puesto === 'VPA' ? 'bg-emerald-500 text-slate-950' : 'bg-amber-400 text-slate-950'}`}>
                            {cel.ajuste_puesto}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* iPad & Desktop Table (>=768px) */}
          <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[980px]">
            <thead>
              <tr className="border-b border-white/10 text-slate-400 text-[11px] uppercase">
                <th className="py-2.5 px-2">No. Emp / RH</th>
                <th className="py-2.5 px-2 sticky left-0 z-10 bg-slate-900">Nombre de Empleado</th>
                <th className="py-2.5 px-2">Punto Base</th>
                <th className="py-2.5 px-2">Turno</th>
                <th className="py-2.5 px-2">Puesto</th>
                {(data?.dias || []).map((f, idx) => (
                  <th key={f} className="py-2.5 px-1.5 text-center">
                    <div>{DIAS_CORTO[idx]}</div>
                    <div className="text-[10px] font-mono text-sky-400">{f.slice(8, 10)}</div>
                  </th>
                ))}
                <th className="py-2.5 px-2 text-right">Horas Sem.</th>
                <th className="py-2.5 px-2 text-center">T. Extra / Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {filasFiltradas.map((f) => (
                <tr key={f.empleado_id} className="hover:bg-white/[0.02]">
                  <td className="py-2 px-2 font-mono text-[11px] text-slate-300">
                    <div>{f.numero_empleado}</div>
                    {f.folio_rh && <div className="text-[10px] text-slate-500">{f.folio_rh}</div>}
                  </td>
                  <td className="py-2 px-2 font-semibold text-white sticky left-0 z-10 bg-slate-900/95">{f.nombre_completo}</td>
                  <td className="py-2 px-2 text-slate-300">{f.planta_base}</td>
                  <td className="py-2 px-2 text-slate-400">{f.turno}</td>
                  <td className="py-2 px-2 text-slate-400">{f.puesto}</td>
                  {(data?.dias || []).map((fecha) => {
                    const cel = f.celdas[fecha] || { tipo: 'VACIO', valor: '' }
                    if (cel.tipo === 'CHECADA') {
                      return (
                        <td key={fecha} className="py-2 px-1 text-center">
                          <button
                            type="button"
                            disabled={!canEditAjuste}
                            onClick={() => abrirCelda(f, fecha, cel)}
                            title={`${cel.detalle || ''} (${cel.horas ?? 0}h)${cel.ajuste_puesto ? ' · ' + cel.ajuste_puesto : ''}`}
                            className={`inline-flex flex-col items-center gap-0.5 px-2 py-1 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-mono font-bold text-[11px] ${canEditAjuste ? 'hover:bg-emerald-500/25 cursor-pointer' : ''}`}
                          >
                            <span>{cel.valor}</span>
                            {cel.ajuste_puesto && (
                              <span className={`px-1 rounded text-[9px] font-black ${cel.ajuste_puesto === 'VPA' ? 'bg-emerald-500 text-slate-950' : 'bg-amber-400 text-slate-950'}`}>
                                {cel.ajuste_puesto}
                              </span>
                            )}
                          </button>
                        </td>
                      )
                    }
                    if (cel.tipo === 'EXCEPCION') {
                      return (
                        <td key={fecha} className="py-2 px-1 text-center">
                          <button
                            type="button"
                            onClick={() => abrirCelda(f, fecha, cel)}
                            title={`Capturado por: ${cel.registrado_por || 'Admin'}${cel.observaciones ? ' · ' + cel.observaciones : ''}`}
                            className="inline-block px-2 py-1 rounded-md bg-sky-500/20 border border-sky-400/40 text-sky-200 font-mono font-bold text-[11px] hover:bg-sky-500/30"
                          >
                            {cel.valor}
                          </button>
                        </td>
                      )
                    }
                    return (
                      <td key={fecha} className="py-2 px-1 text-center">
                        <button
                          type="button"
                          onClick={() => abrirCelda(f, fecha, cel)}
                          className="inline-block px-2 py-1 rounded-md bg-amber-500/10 border border-dashed border-amber-400/40 text-amber-300 hover:bg-amber-500/20 text-[10px] font-bold"
                        >
                          Vacío
                        </button>
                      </td>
                    )
                  })}
                  <td className="py-2 px-2 text-right font-mono font-bold text-white tabular-nums">{f.horas_semana.toFixed(1)}h</td>
                  <td className="py-2 px-2 text-center">
                    {f.alerta === 'CRITICA' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-bold text-[10px]">
                        <AlertTriangle className="w-3 h-3" /> +{f.tiempo_extra_h}h CRÍTICA
                      </span>
                    )}
                    {f.alerta === 'MEDIA' && (
                      <span className="inline-block px-2 py-0.5 rounded bg-orange-500/20 text-orange-300 font-bold text-[10px]">
                        +{f.tiempo_extra_h}h MEDIA
                      </span>
                    )}
                    {f.alerta === 'PREVENTIVO' && (
                      <span className="inline-block px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold text-[10px]">
                        PREVENTIVO
                      </span>
                    )}
                    {f.alerta === 'NORMAL' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 font-bold text-[10px]">
                        <CheckCircle2 className="w-3 h-3" /> OK
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          </>
        )}
      </section>

      {/* Hoja táctil de 1 toque al seleccionar Vacío o Excepción */}
      {modalCell && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setModalCell(null)}>
          <div className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl bg-slate-900 border border-white/15 p-5 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-widest text-sky-400">Captura Rápida de Excepción</div>
                <h3 className="text-base font-extrabold text-white mt-0.5">{modalCell.fila.nombre_completo}</h3>
                <p className="text-xs text-slate-400">{modalCell.fila.planta_base} · {modalCell.fecha}</p>
              </div>
              <button type="button" onClick={() => setModalCell(null)} className="text-slate-400 hover:text-white"><X className="w-5 h-5" /></button>
            </div>

            {/* 6 botones grandes de 1 toque */}
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { codigo: 'D', titulo: 'D — Descanso' },
                { codigo: 'F', titulo: 'F — Falta' },
                { codigo: 'V', titulo: 'V — Vacaciones' },
                { codigo: 'I', titulo: 'I — Incapacidad' },
                { codigo: 'P', titulo: 'P — Permiso' },
                { codigo: 'B', titulo: 'B — Baja' },
              ].map((b) => {
                const info = EXCEPCIONES.find((x) => x.codigo === b.codigo)
                return (
                  <button
                    key={b.codigo}
                    type="button"
                    disabled={guardando}
                    onClick={() => void guardarExcepcion(false, b.codigo)}
                    className="p-3.5 rounded-xl border border-white/15 bg-slate-950 hover:border-sky-400 hover:bg-slate-800 text-left transition cursor-pointer disabled:opacity-50"
                  >
                    <div className="text-sm font-extrabold text-white">{b.titulo}</div>
                    {info && (
                      <div className={`text-[10px] font-semibold mt-0.5 ${info.descuento ? 'text-rose-400' : 'text-emerald-400'}`}>
                        {info.descuento ? 'Con descuento' : 'Sin descuento'}
                      </div>
                    )}
                  </button>
                )
              })}
            </div>

            <div>
              <button
                type="button"
                onClick={() => setMasMotivosModal((v) => !v)}
                className="text-xs font-bold text-sky-400 underline cursor-pointer"
              >
                {masMotivosModal ? 'Ocultar más motivos oficiales' : 'Más motivos oficiales (C, S, PP, PD, PN, PM)'}
              </button>
              {masMotivosModal && (
                <div className="grid grid-cols-2 gap-2 mt-2.5">
                  {EXCEPCIONES.filter((ex) => !['D', 'F', 'V', 'I', 'P', 'B'].includes(ex.codigo)).map((ex) => (
                    <button
                      key={ex.codigo}
                      type="button"
                      disabled={guardando}
                      onClick={() => void guardarExcepcion(false, ex.codigo)}
                      className="p-2.5 rounded-xl border border-white/10 bg-slate-950 hover:border-sky-400 text-left text-xs font-bold text-white cursor-pointer"
                    >
                      {ex.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-white/10">
              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">Aplicar hasta fecha (opcional)</label>
                <input
                  type="date"
                  value={excFechaFin}
                  onChange={(e) => setExcFechaFin(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">Nota opcional</label>
                <input
                  value={excObs}
                  onChange={(e) => setExcObs(e.target.value)}
                  placeholder="Motivo o referencia..."
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-xs text-white"
                />
              </div>
            </div>

            {modalCell.celda.tipo === 'EXCEPCION' && (
              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] text-slate-400">
                  {modalCell.celda.registrado_por ? `Ajuste por: ${modalCell.celda.registrado_por}` : ''}
                </span>
                <button
                  type="button"
                  disabled={guardando}
                  onClick={() => void guardarExcepcion(true)}
                  className="px-3.5 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold cursor-pointer"
                >
                  Limpiar / Volver a Vacío
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {ajusteModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form onSubmit={(ev) => void guardarAjuste(ev)} className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0B1120] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[11px] font-mono uppercase text-sky-400">{ajusteModal.fecha} · {ajusteModal.celda.valor}</div>
                <h3 className="text-base font-extrabold text-white">{ajusteModal.fila.nombre_completo}</h3>
                <div className="text-xs text-slate-400">Puesto base: {ajusteModal.fila.puesto}</div>
              </div>
              <button type="button" onClick={() => setAjusteModal(null)} className="text-slate-400 hover:text-white"><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">Puesto Cubierto Hoy</label>
                <select
                  value={ajSufijo}
                  onChange={(e) => {
                    const ns = e.target.value
                    setAjSufijo(ns)
                    setAjTipo(sugerirAjustePuesto(ajusteModal.fila.puesto_base_sufijo || '', ns))
                  }}
                  className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-white"
                >
                  <option value="">Oficial (sin sufijo)</option>
                  {puestos.filter((p) => p.codigo_sufijo !== '').map((p) => (
                    <option key={p.id} value={p.codigo_sufijo}>{p.nombre} ({p.codigo_sufijo})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">Ajuste por Cambio de Puesto</label>
                <select
                  value={ajTipo}
                  onChange={(e) => setAjTipo(e.target.value as '' | 'VPA' | 'VDA')}
                  className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-xs text-white"
                >
                  <option value="">Sin ajuste</option>
                  <option value="VPA">VPA — Vale de Pago de Ajuste (Puesto superior)</option>
                  <option value="VDA">VDA — Vale de Descuento por Ajuste (Puesto inferior)</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAjusteModal(null)} className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold">Cancelar</button>
              <button type="submit" disabled={guardando} className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-xs font-bold cursor-pointer">
                {guardando ? 'Guardando...' : 'Guardar Ajuste'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modo guiado: Revisar vacíos uno por uno */}
      {revisandoVacios && colaVacios[colaIdx] && (() => {
        const cur = colaVacios[colaIdx]
        return (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-lg rounded-2xl border border-sky-500/40 bg-slate-900 p-5 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-bold text-amber-300">
                  Pendiente {colaIdx + 1} de {colaVacios.length}
                </span>
                <button type="button" onClick={() => setRevisandoVacios(false)} className="text-xs font-bold text-slate-400 hover:text-white cursor-pointer">
                  Finalizar revisión
                </button>
              </div>

              <div className="rounded-xl bg-slate-950 border border-white/10 p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-lg font-extrabold text-white">{cur.fila.nombre_completo}</div>
                    <div className="text-xs font-mono text-slate-400">#{cur.fila.numero_empleado} · {cur.fila.planta_base}</div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-sky-500/15 text-sky-300 text-xs font-mono font-bold">
                    {cur.fila.horas_semana}h sem
                  </span>
                </div>
                <div className="grid grid-cols-7 gap-1 pt-2">
                  {(data?.dias || []).map((f, idx) => {
                    const cel = cur.fila.celdas[f]
                    const esActual = f === cur.fecha
                    return (
                      <div
                        key={f}
                        className={`p-1.5 rounded-lg text-center border text-[10px] ${
                          esActual
                            ? 'border-amber-400 bg-amber-500/20 text-amber-200 font-extrabold'
                            : 'border-white/10 bg-slate-900 text-slate-300'
                        }`}
                      >
                        <div>{DIAS_CORTO[idx]}</div>
                        <div className="font-mono">{cel?.valor || '—'}</div>
                      </div>
                    )
                  })}
                </div>
                <div className="text-xs text-amber-300 font-bold pt-1">
                  Día pendiente actual: {cur.fecha}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { codigo: 'D', titulo: 'D — Descanso' },
                  { codigo: 'F', titulo: 'F — Falta' },
                  { codigo: 'V', titulo: 'V — Vacaciones' },
                  { codigo: 'I', titulo: 'I — Incapacidad' },
                  { codigo: 'P', titulo: 'P — Permiso' },
                  { codigo: 'B', titulo: 'B — Baja' },
                ].map((b) => (
                  <button
                    key={b.codigo}
                    type="button"
                    disabled={guardando}
                    onClick={() => void guardarYAvanzarCola(b.codigo)}
                    className="p-3.5 rounded-xl border border-white/15 bg-slate-950 hover:border-sky-400 text-left text-sm font-extrabold text-white cursor-pointer disabled:opacity-50"
                  >
                    {b.titulo}
                  </button>
                ))}
              </div>

              <div>
                <button type="button" onClick={() => setMasMotivosCola((v) => !v)} className="text-xs font-bold text-sky-400 underline cursor-pointer">
                  {masMotivosCola ? 'Ocultar más motivos oficiales' : 'Más motivos oficiales'}
                </button>
                {masMotivosCola && (
                  <div className="grid grid-cols-2 gap-2 mt-2">
                    {EXCEPCIONES.filter((ex) => !['D', 'F', 'V', 'I', 'P', 'B'].includes(ex.codigo)).map((ex) => (
                      <button
                        key={ex.codigo}
                        type="button"
                        disabled={guardando}
                        onClick={() => void guardarYAvanzarCola(ex.codigo)}
                        className="p-2.5 rounded-xl border border-white/10 bg-slate-950 text-left text-xs font-bold text-white cursor-pointer"
                      >
                        {ex.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-white/10">
                <button
                  type="button"
                  disabled={colaIdx === 0}
                  onClick={() => setColaIdx((i) => Math.max(0, i - 1))}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 text-xs font-bold text-slate-300 disabled:opacity-40 cursor-pointer"
                >
                  ← Anterior
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (colaIdx + 1 >= colaVacios.length) setRevisandoVacios(false)
                    else setColaIdx((i) => i + 1)
                  }}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 text-xs font-bold text-amber-300 cursor-pointer"
                >
                  Saltar por ahora →
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Modal: Confirm Bulk Descansos */}
      {confirmDescansos && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-slate-900 border border-white/15 p-5 space-y-4">
            <h3 className="text-base font-extrabold text-white">Confirmar Cierre de Descansos</h3>
            <p className="text-xs text-slate-300">
              Se asignará <strong>Descanso (D)</strong> a <strong>{vaciosVisibles.length}</strong> celda(s) vacías actualmente visibles en la matriz. ¿Desea continuar?
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmDescansos(false)} className="px-3 py-2 rounded-xl bg-slate-800 text-xs text-slate-300">Cancelar</button>
              <button
                type="button"
                disabled={guardando}
                onClick={() => void ejecutarAsignarDescansos()}
                className="px-4 py-2 rounded-xl bg-emerald-500 text-white text-xs font-extrabold"
              >
                {guardando ? 'Aplicando...' : 'Confirmar (D)'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
