import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Camera, MapPin, QrCode, FileSpreadsheet, FileText, CheckCircle2, Search, UserPlus, Sun, Moon, Lock, ShieldAlert } from 'lucide-react'
import { Html5Qrcode } from 'html5-qrcode'
import type { PerfilCeps } from '../App'

interface Props {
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
  equiposConsigna: Array<{ id: number; device_token: string; nombre_equipo: string; planta_id: number; codigo_planta: string; planta_nombre: string }>
  perfil: PerfilCeps
  deviceToken: string
  onReloadCatalogos: () => void
}

interface ChecadaRow {
  id: number
  fecha_operativa: string
  hora_registro: string
  guardia_nombre: string
  planta_cubierta_nombre: string
  planta_base_nombre: string | null
  codigo_desglose: string
  tipo_evento: string
  turno: string
  incidencia_codigo: string
  es_festivo_lft: number
  permiso_minutos: number
  horas_laboradas_min: number
  latitud: string | null
  longitud: string | null
}

const EVENTOS: Array<{ id: 'ENTRADA' | 'COMIDA_30' | 'SALIDA_PERMISO' | 'ENTRADA_PERMISO' | 'SALIDA'; label: string }> = [
  { id: 'ENTRADA', label: 'Entrada' },
  { id: 'COMIDA_30', label: 'Comida (30 min)' },
  { id: 'SALIDA_PERMISO', label: 'Sal. Permiso' },
  { id: 'ENTRADA_PERMISO', label: 'Ent. Permiso' },
  { id: 'SALIDA', label: 'Salida' },
]

const COBERTURAS_CAMPO = [
  { codigo: 'A', label: 'Normal (A)' },
  { codigo: 'DT', label: 'Descanso Trabajado (DT)' },
  { codigo: '/', label: 'Doblete (/)' },
]

export function ChecadorPanel({ plantas, empleados, puestos, equiposConsigna, perfil, deviceToken, onReloadCatalogos }: Props) {
  const esCaseta = perfil === 'CASETA_GUARDIA'
  const esSupervisorOAdmin = perfil === 'SUPERVISOR' || perfil === 'ADMIN'
  const puedeExportar = perfil === 'ADMIN' || perfil === 'NOMINAS_STPS' || perfil === 'RECURSOS_HUMANOS'

  const equipoAsignado = useMemo(
    () => equiposConsigna.find((ec) => ec.device_token === deviceToken) || null,
    [equiposConsigna, deviceToken],
  )

  const [registros, setRegistros] = useState<ChecadaRow[]>([])
  const [zonaFiltro, setZonaFiltro] = useState<string>('TODAS')
  const [busquedaPlanta, setBusquedaPlanta] = useState('')
  const [plantaId, setPlantaId] = useState<string>('')
  const [empleadoId, setEmpleadoId] = useState<string>('')
  const [esOtros, setEsOtros] = useState(false)
  const [nombreExterno, setNombreExterno] = useState('')
  const [puestoCubierto, setPuestoCubierto] = useState('')
  const [modoContingencia, setModoContingencia] = useState(false)
  const [qrToken, setQrToken] = useState('')
  const [turno, setTurno] = useState<'MATUTINO' | 'NOCTURNO'>('MATUTINO')
  const [tipoEvento, setTipoEvento] = useState<'ENTRADA' | 'COMIDA_30' | 'SALIDA_PERMISO' | 'ENTRADA_PERMISO' | 'SALIDA'>('ENTRADA')
  const [incidencia, setIncidencia] = useState('A')
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null)
  const [evidenciaB64, setEvidenciaB64] = useState('')
  const [scanning, setScanning] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [guardandoFotoCfg, setGuardandoFotoCfg] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [horasSemanaEmp, setHorasSemanaEmp] = useState<number>(0)
  const scannerRef = useRef<Html5Qrcode | null>(null)

  const cargar = useCallback(async () => {
    const r = await fetch('/api/v1/checadas')
    const d = await r.json()
    if (d.status === 'ok') setRegistros(d.data || [])
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  useEffect(() => {
    if (!empleadoId || esOtros) {
      setHorasSemanaEmp(0)
      return
    }
    fetch(`/api/v1/checadas/horas-semana?empleado_id=${empleadoId}`)
      .then((r) => r.json())
      .then((d) => setHorasSemanaEmp(Number(d.horas_semana || 0)))
      .catch(() => setHorasSemanaEmp(0))
  }, [empleadoId, esOtros])

  useEffect(() => {
    if (esCaseta) {
      setEsOtros(false)
      setIncidencia('A')
    }
  }, [esCaseta])

  const zonas = useMemo(() => {
    const set = new Set(plantas.map((p) => p.zona_nombre))
    return ['TODAS', ...Array.from(set)]
  }, [plantas])

  const plantasFiltradas = useMemo(() => {
    const q = busquedaPlanta.trim().toLowerCase()
    return plantas.filter((p) => {
      if (!esCaseta && zonaFiltro !== 'TODAS' && p.zona_nombre !== zonaFiltro) return false
      if (!esCaseta && q) {
        return p.nombre.toLowerCase().includes(q) || p.codigo_planta.toLowerCase().includes(q)
      }
      return true
    })
  }, [plantas, zonaFiltro, busquedaPlanta, esCaseta])

  useEffect(() => {
    if (esCaseta && equipoAsignado) {
      setPlantaId(String(equipoAsignado.planta_id))
      return
    }
    if (plantasFiltradas.length > 0 && !plantasFiltradas.some((p) => String(p.id) === plantaId)) {
      setPlantaId(String(plantasFiltradas[0].id))
    }
  }, [plantasFiltradas, plantaId, esCaseta, equipoAsignado])

  const plantaSeleccionada = useMemo(
    () => plantas.find((p) => String(p.id) === plantaId) || null,
    [plantas, plantaId],
  )
  const requiereFotoEvidencia = Number(plantaSeleccionada?.requiere_evidencia_foto || 0) === 1

  const toggleEvidenciaPlanta = async (checked: boolean) => {
    if (!plantaSeleccionada) return
    setGuardandoFotoCfg(true)
    setErr('')
    try {
      const r = await fetch('/api/v1/plantas/evidencia-foto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planta_id: plantaSeleccionada.id, requiere_evidencia_foto: checked ? 1 : 0 }),
      })
      const d = await r.json()
      if (!r.ok || d.status !== 'ok') throw new Error(d.message || 'No se pudo guardar configuración')
      onReloadCatalogos()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error guardando configuración de fotografía')
    } finally {
      setGuardandoFotoCfg(false)
    }
  }

  const toggleConsignaEquipo = async () => {
    if (!plantaSeleccionada) return
    setErr('')
    try {
      const activo = equipoAsignado && equipoAsignado.planta_id === plantaSeleccionada.id ? 0 : 1
      const r = await fetch('/api/v1/equipos-consigna', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          device_token: deviceToken,
          nombre_equipo: `Caseta ${plantaSeleccionada.codigo_planta}`,
          planta_id: plantaSeleccionada.id,
          activo,
        }),
      })
      const d = await r.json()
      if (!r.ok || d.status !== 'ok') throw new Error(d.message || 'Error configurando consigna')
      setMsg(activo ? `Dispositivo vinculado en Equipos en Consigna a ${plantaSeleccionada.nombre}` : 'Dispositivo desvinculado de Equipos en Consigna')
      onReloadCatalogos()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error configurando equipo en consigna')
    }
  }

  const capturarGps = () => {
    if (!navigator.geolocation) return
    navigator.geolocation.getCurrentPosition(
      (pos) => setCoords({ lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) }),
      () => setErr('No se pudo obtener GPS; verifica permisos del navegador.'),
      { enableHighAccuracy: true, timeout: 8000 },
    )
  }

  const toggleScanner = async () => {
    if (scanning) {
      await scannerRef.current?.stop().catch(() => undefined)
      setScanning(false)
      return
    }
    setScanning(true)
    setTimeout(async () => {
      try {
        const qr = new Html5Qrcode('ceps-qr-reader')
        scannerRef.current = qr
        await qr.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: 220 },
          (decoded) => {
            setQrToken(decoded)
            const match = empleados.find((e) => e.qr_token === decoded || e.numero_empleado === decoded)
            if (match) {
              setEmpleadoId(String(match.id))
              setEsOtros(false)
            }
            void qr.stop().then(() => setScanning(false))
          },
          () => undefined,
        )
      } catch {
        setScanning(false)
        setErr('Cámara no disponible para QR; puedes seleccionar guardia o capturar token manual.')
      }
    }, 100)
  }

  const handleEvidencia = (file: File | undefined) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => setEvidenciaB64(String(reader.result || ''))
    reader.readAsDataURL(file)
  }

  const registrar = async () => {
    setErr('')
    setMsg('')
    setGuardando(true)
    try {
      const res = await fetch('/api/v1/checadas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planta_cubierta_id: Number(plantaId),
          empleado_id: !esOtros && empleadoId ? Number(empleadoId) : null,
          es_cubre_descanso: esOtros,
          nombre_externo: esOtros ? nombreExterno : null,
          qr_token: qrToken,
          tipo_evento: tipoEvento,
          turno,
          incidencia_codigo: esCaseta ? 'A' : incidencia,
          latitud: coords?.lat ?? null,
          longitud: coords?.lng ?? null,
          evidencia_base64: requiereFotoEvidencia && evidenciaB64 ? evidenciaB64 : null,
          metodo_escaneo: qrToken ? 'QR' : 'MANUAL',
          notas: [puestoCubierto ? `Puesto: ${puestoCubierto}` : '', modoContingencia ? 'Modo Contingencia' : ''].filter(Boolean).join(' | ') || null,
        }),
      })
      const d = await res.json()
      if (!res.ok || d.status !== 'ok') throw new Error(d.message || 'Error al registrar')
      setMsg(`Registro guardado (${d.codigo_desglose} · ${d.fecha_operativa})`)
      setEvidenciaB64('')
      await cargar()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error registrando checada')
    } finally {
      setGuardando(false)
    }
  }

  const descargarExcelNomina = async () => {
    try {
      const r = await fetch('/api/v1/checadas/export-excel')
      if (!r.ok) throw new Error('Error generando Excel')
      const blob = await r.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `CEPS_Nomina_${new Date().toISOString().slice(0, 10)}.xlsx`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'No se pudo descargar el Excel')
    }
  }

  const exportarPdf = async () => {
    const { jsPDF } = await import('jspdf')
    const doc = new jsPDF({ orientation: 'landscape' })
    doc.setFontSize(14)
    doc.text('CEPS Suite — Bitácora de Asistencia y Checador', 14, 14)
    doc.setFontSize(9)
    let y = 24
    for (const r of registros.slice(0, 28)) {
      doc.text(`${r.fecha_operativa} | ${r.codigo_desglose} | ${r.guardia_nombre} | ${r.planta_cubierta_nombre} | ${r.tipo_evento} | ${r.turno} | ${r.incidencia_codigo} | ${r.hora_registro.slice(11, 16)}`, 14, y)
      y += 6
    }
    doc.save(`CEPS_Asistencia_${new Date().toISOString().slice(0, 10)}.pdf`)
  }

  return (
    <div className="space-y-5">
      {/* Main Tactile Check-In Card */}
      <section className="rounded-2xl border border-white/10 bg-slate-900/70 backdrop-blur-md p-4 sm:p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <span className="text-[11px] font-mono uppercase tracking-widest text-sky-400">[MOD-01] Checador en Campo</span>
            <h2 className="text-lg sm:text-xl font-extrabold text-white">Registro de Asistencia QR y Ubicación en Caseta</h2>
          </div>
          {!esCaseta && puedeExportar && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void descargarExcelNomina()} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25 text-xs font-bold transition"><FileSpreadsheet className="w-4 h-4" /> Excel Nómina (B–U)</button>
              <button
                onClick={() => void exportarPdf()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-orange-500/15 border border-orange-500/30 text-orange-300 hover:bg-orange-500/25 text-xs font-bold transition"
              >
                <FileText className="w-4 h-4" /> PDF
              </button>
            </div>
          )}
        </div>

        {/* Step 1: Plant Selection (Clean Kiosk for Caseta/Consigna vs Full Filter for Supervisor/Admin) */}
        <div className="space-y-2.5 mb-5">
          {esCaseta && equipoAsignado ? (
            <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-sky-500/10 border border-sky-500/30">
              <div className="flex items-center gap-2.5">
                <Lock className="w-4 h-4 text-sky-400" />
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-sky-300 font-bold">Planta Asignada en Consigna</div>
                  <div className="text-sm font-extrabold text-white">{equipoAsignado.codigo_planta} — {equipoAsignado.planta_nombre}</div>
                </div>
              </div>
              <span className="text-[11px] font-mono text-slate-400">{deviceToken}</span>
            </div>
          ) : (
            <>
              {!esCaseta && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  {zonas.map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setZonaFiltro(z)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap transition ${
                        zonaFiltro === z
                          ? 'bg-sky-500 text-white shadow-sm shadow-sky-500/30'
                          : 'bg-slate-800/80 text-slate-400 hover:text-white border border-white/5'
                      }`}
                    >
                      {z}
                    </button>
                  ))}
                </div>
              )}

              <div className={`grid grid-cols-1 ${esCaseta ? '' : 'md:grid-cols-2'} gap-3`}>
                {!esCaseta && (
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                    <input
                      value={busquedaPlanta}
                      onChange={(e) => setBusquedaPlanta(e.target.value)}
                      placeholder="Buscar planta (ej. BRP, Lear, 71)..."
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-950/70 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/50"
                    />
                  </div>
                )}

                <div>
                  {esCaseta && <label className="block text-xs font-semibold text-slate-400 mb-1.5">Planta</label>}
                  <select
                    value={plantaId}
                    onChange={(e) => setPlantaId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-950/70 border border-white/10 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-500/50"
                  >
                    {plantasFiltradas.map((p) => (
                      <option key={p.id} value={p.id}>
                        {`[${p.zona_nombre}] ${p.codigo_planta} — ${p.nombre}`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </>
          )}

          {esSupervisorOAdmin && plantaSeleccionada && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  disabled={guardandoFotoCfg}
                  checked={requiereFotoEvidencia}
                  onChange={(e) => void toggleEvidenciaPlanta(e.target.checked)}
                  className="rounded border-white/20 bg-slate-950 text-sky-500 focus:ring-sky-500"
                />
                <span>Fotografía de evidencia del punto requerida en esta planta</span>
              </label>

              <button
                type="button"
                onClick={() => void toggleConsignaEquipo()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold border transition ${
                  equipoAsignado?.planta_id === plantaSeleccionada.id
                    ? 'bg-sky-500/20 border-sky-400/40 text-sky-300'
                    : 'bg-slate-800/80 border-white/10 text-slate-300 hover:text-white'
                }`}
              >
                <Lock className="w-3.5 h-3.5" />
                {equipoAsignado?.planta_id === plantaSeleccionada.id ? 'Equipos en Consigna: Vinculado' : 'Vincular en Equipos en Consigna'}
              </button>
            </div>
          )}
        </div>

        {horasSemanaEmp >= 58 && (
          <div className="mb-4 px-4 py-2.5 rounded-xl bg-amber-500/15 border border-amber-400/50 text-amber-200 text-xs font-bold flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Aviso preventivo semanal: este guardia acumula <strong>{horasSemanaEmp.toFixed(1)}h</strong> en la semana activa (Lunes a Domingo). Puedes continuar su registro si labora el turno.</span>
          </div>
        )}
        {/* Step 2: Guard Selection */}
        <div className={`grid grid-cols-1 ${esCaseta ? '' : 'md:grid-cols-2'} gap-3 mb-5`}>
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1.5">Guardia en Padrón</label>
            <select
              disabled={esOtros}
              value={empleadoId}
              onChange={(e) => setEmpleadoId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-slate-950/70 border border-white/10 text-sm text-white disabled:opacity-40 focus:outline-none focus:ring-2 focus:ring-sky-500/50"
            >
              <option value="">— Escanear QR o seleccionar guardia —</option>
              {empleados.map((e) => (
                <option key={e.id} value={e.id}>
                  {`${e.numero_empleado} — ${e.nombre_completo}`}
                </option>
              ))}
            </select>
          </div>

          {!esCaseta && (
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1.5">Puesto Cubierto Hoy</label>
              <select
                value={puestoCubierto}
                onChange={(e) => setPuestoCubierto(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-950/70 border border-white/10 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-500/50"
              >
                <option value="">— Puesto titular / estándar —</option>
                {puestos.map((pu) => (
                  <option key={pu.id} value={pu.codigo_sufijo}>
                    {`${pu.codigo_sufijo} — ${pu.nombre}`}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Otros (Guardia Cubre-Descanso) & Modo Contingencia — Supervisor/Admin only */}
        {!esCaseta && (
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setEsOtros((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                esOtros
                  ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                  : 'bg-slate-800/70 border-white/10 text-slate-300 hover:text-white'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" /> Otros (Guardia Cubre-Descanso)
            </button>

            <button
              type="button"
              onClick={() => setModoContingencia((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                modoContingencia
                  ? 'bg-rose-500/20 border-rose-400/50 text-rose-300'
                  : 'bg-slate-800/70 border-white/10 text-slate-300 hover:text-white'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" /> Modo Contingencia
            </button>

            {esOtros && (
              <input
                value={nombreExterno}
                onChange={(e) => setNombreExterno(e.target.value)}
                placeholder="Nombre completo del guardia cubre-descanso..."
                className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg bg-slate-950/70 border border-amber-500/30 text-sm text-white focus:outline-none"
              />
            )}
          </div>
        )}

        {/* Step 3: Turno, 5 Eventos & Cobertura Trabajada (Supervisor/Admin only) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 mb-5">
          <div className="lg:col-span-3 flex gap-2">
            <button
              type="button"
              onClick={() => setTurno('MATUTINO')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold border transition ${
                turno === 'MATUTINO' ? 'bg-amber-500/20 border-amber-400 text-amber-300' : 'bg-slate-950/60 border-white/10 text-slate-400'
              }`}
            >
              <Sun className="w-4 h-4" /> Matutino
            </button>
            <button
              type="button"
              onClick={() => setTurno('NOCTURNO')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold border transition ${
                turno === 'NOCTURNO' ? 'bg-indigo-500/25 border-indigo-400 text-indigo-300' : 'bg-slate-950/60 border-white/10 text-slate-400'
              }`}
            >
              <Moon className="w-4 h-4" /> Nocturno (12h)
            </button>
          </div>

          <div className={`${esCaseta ? 'lg:col-span-9' : 'lg:col-span-5'} grid grid-cols-2 sm:grid-cols-5 gap-1.5`}>
            {EVENTOS.map((ev) => (
              <button
                key={ev.id}
                type="button"
                onClick={() => setTipoEvento(ev.id)}
                className={`py-2.5 px-2 rounded-xl text-[11px] font-bold border transition ${
                  tipoEvento === ev.id
                    ? 'bg-sky-500 text-white border-sky-400 shadow-md shadow-sky-500/20'
                    : 'bg-slate-950/60 border-white/10 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {ev.label}
              </button>
            ))}
          </div>

          {!esCaseta && (
            <div className="lg:col-span-4 flex gap-1.5">
              {COBERTURAS_CAMPO.map((cob) => (
                <button
                  key={cob.codigo}
                  type="button"
                  onClick={() => setIncidencia(cob.codigo)}
                  className={`flex-1 py-2.5 px-2 rounded-xl text-[11px] font-bold border transition ${
                    incidencia === cob.codigo
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                      : 'bg-slate-950/60 border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  {cob.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Step 4: Verification Bar (QR, GPS, Conditional Rear Evidencia, Submit) */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void toggleScanner()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-xs font-bold text-white transition"
          >
            <QrCode className="w-4 h-4 text-sky-400" /> {scanning ? 'Detener Cámara' : 'Escanear QR'}
          </button>

          <button
            type="button"
            onClick={capturarGps}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-bold transition ${
              coords
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-slate-800 hover:bg-slate-700 border-white/10 text-white'
            }`}
          >
            <MapPin className="w-4 h-4" /> {coords ? `${coords.lat}, ${coords.lng}` : 'Capturar GPS'}
          </button>

          {requiereFotoEvidencia && (
            <>
              <label
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-bold cursor-pointer transition ${
                  evidenciaB64
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-800 hover:bg-slate-700 border-white/10 text-white'
                }`}
              >
                <Camera className="w-4 h-4" /> {evidenciaB64 ? 'Evidencia Lista ✓' : 'Capturar Evidencia del Punto'}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => handleEvidencia(e.target.files?.[0])}
                />
              </label>

              {evidenciaB64 && (
                <img src={evidenciaB64} alt="Evidencia del punto" className="w-10 h-10 rounded-xl object-cover border border-emerald-400/50" />
              )}
            </>
          )}

          <button
            type="button"
            disabled={guardando}
            onClick={() => void registrar()}
            className="w-full sm:w-auto sm:ml-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-sky-500 hover:bg-sky-400 active:scale-[0.98] text-white text-sm font-extrabold shadow-lg shadow-sky-500/25 transition disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" /> {guardando ? 'Guardando...' : 'Registrar Checada'}
          </button>
        </div>

        {scanning && <div id="ceps-qr-reader" className="max-w-xs mt-4 rounded-xl overflow-hidden border border-sky-500/40" />}
        {msg && <div className="mt-3 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold">{msg}</div>}
        {err && <div className="mt-3 px-3 py-2 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-bold">{err}</div>}
      </section>

      {/* Responsive Log */}
      <section className="rounded-2xl border border-white/10 bg-slate-900/70 backdrop-blur-md p-4 sm:p-6">
        <h3 className="text-sm font-extrabold text-white mb-3">Bitácora Reciente ({registros.length})</h3>

        <div className="grid grid-cols-1 gap-2.5 md:hidden">
          {registros.slice(0, 20).map((r) => (
            <div key={r.id} className="p-3.5 rounded-xl bg-slate-950/70 border border-white/10 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-extrabold text-sky-400">{r.codigo_desglose}</span>
                <span className="text-[11px] text-slate-400">{r.fecha_operativa} · {r.hora_registro.slice(11, 16)}</span>
              </div>
              <div className="font-bold text-sm text-white">{r.guardia_nombre}</div>
              <div className="text-xs text-slate-400">{r.planta_cubierta_nombre}</div>
              <div className="flex items-center gap-2 pt-1">
                <span className="px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-300 text-[10px] font-bold">{r.tipo_evento}</span>
                <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 text-[10px] font-bold">{r.turno}</span>
                <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 text-[10px] font-bold">{r.incidencia_codigo}</span>
              </div>
            </div>
          ))}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 text-slate-400 uppercase tracking-wider text-[11px]">
                <th className="py-2.5 px-2">Fecha</th>
                <th className="py-2.5 px-2">Código</th>
                <th className="py-2.5 px-2">Guardia</th>
                <th className="py-2.5 px-2">Planta Cubierta</th>
                <th className="py-2.5 px-2">Evento</th>
                <th className="py-2.5 px-2">Turno</th>
                <th className="py-2.5 px-2">Inc.</th>
                <th className="py-2.5 px-2">Hora</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {registros.slice(0, 40).map((r) => (
                <tr key={r.id} className="hover:bg-white/[0.02]">
                  <td className="py-2.5 px-2 font-mono text-slate-300">{r.fecha_operativa}</td>
                  <td className="py-2.5 px-2 font-mono font-bold text-sky-400">{r.codigo_desglose}</td>
                  <td className="py-2.5 px-2 font-semibold text-white">{r.guardia_nombre}</td>
                  <td className="py-2.5 px-2 text-slate-300">{r.planta_cubierta_nombre}</td>
                  <td className="py-2.5 px-2"><span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 font-bold">{r.tipo_evento}</span></td>
                  <td className="py-2.5 px-2 text-slate-300">{r.turno}</td>
                  <td className="py-2.5 px-2 font-bold text-amber-300">{r.incidencia_codigo}</td>
                  <td className="py-2.5 px-2 font-mono text-slate-400">{r.hora_registro.slice(11, 16)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
