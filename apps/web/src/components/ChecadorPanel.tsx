import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Camera, MapPin, QrCode, FileSpreadsheet, FileText, CheckCircle2, Search, UserPlus, Sun, Moon } from 'lucide-react'
import { Html5Qrcode } from 'html5-qrcode'
import { apiFetch, withTokenUrl } from '../lib/api'

interface Props {
  plantas: Array<{ id: number; codigo_planta: string; nombre: string; zona_nombre: string; cruza_medianoche: number }>
  empleados: Array<{ id: number; numero_empleado: string; nombre_completo: string; qr_token: string; planta_base_id: number | null }>
  incidencias: Array<{ codigo: string; nombre: string }>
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
  selfie_path: string | null
}

const EVENTOS: Array<{ id: 'ENTRADA' | 'SALIDA' | 'SALIDA_PERMISO' | 'ENTRADA_PERMISO'; label: string }> = [
  { id: 'ENTRADA', label: 'Entrada' },
  { id: 'SALIDA', label: 'Salida' },
  { id: 'SALIDA_PERMISO', label: 'Sal. Permiso' },
  { id: 'ENTRADA_PERMISO', label: 'Ent. Permiso' },
]

export function ChecadorPanel({ plantas, empleados, incidencias }: Props) {
  const [registros, setRegistros] = useState<ChecadaRow[]>([])
  const [zonaFiltro, setZonaFiltro] = useState<string>('TODAS')
  const [busquedaPlanta, setBusquedaPlanta] = useState('')
  const [plantaId, setPlantaId] = useState<string>('')
  const [empleadoId, setEmpleadoId] = useState<string>('')
  const [esOtros, setEsOtros] = useState(false)
  const [nombreExterno, setNombreExterno] = useState('')
  const [qrToken, setQrToken] = useState('')
  const [turno, setTurno] = useState<'MATUTINO' | 'NOCTURNO'>('MATUTINO')
  const [tipoEvento, setTipoEvento] = useState<'ENTRADA' | 'SALIDA' | 'SALIDA_PERMISO' | 'ENTRADA_PERMISO'>('ENTRADA')
  const [incidencia, setIncidencia] = useState('A')
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null)
  const [selfieB64, setSelfieB64] = useState('')
  const [scanning, setScanning] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const scannerRef = useRef<Html5Qrcode | null>(null)

  const cargar = useCallback(async () => {
    const r = await apiFetch('/api/v1/checadas')
    const d = await r.json()
    if (d.status === 'ok') setRegistros(d.data || [])
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const zonas = useMemo(() => {
    const set = new Set(plantas.map((p) => p.zona_nombre))
    return ['TODAS', ...Array.from(set)]
  }, [plantas])

  const plantasFiltradas = useMemo(() => {
    const q = busquedaPlanta.trim().toLowerCase()
    return plantas.filter((p) => {
      if (zonaFiltro !== 'TODAS' && p.zona_nombre !== zonaFiltro) return false
      if (!q) return true
      return p.nombre.toLowerCase().includes(q) || p.codigo_planta.toLowerCase().includes(q)
    })
  }, [plantas, zonaFiltro, busquedaPlanta])

  useEffect(() => {
    if (plantasFiltradas.length > 0 && !plantasFiltradas.some((p) => String(p.id) === plantaId)) {
      setPlantaId(String(plantasFiltradas[0].id))
    }
  }, [plantasFiltradas, plantaId])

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

  const handleSelfie = (file: File | undefined) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => setSelfieB64(String(reader.result || ''))
    reader.readAsDataURL(file)
  }

  const registrar = async () => {
    setErr('')
    setMsg('')
    setGuardando(true)
    try {
      const res = await apiFetch('/api/v1/checadas', {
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
          incidencia_codigo: incidencia,
          latitud: coords?.lat ?? null,
          longitud: coords?.lng ?? null,
          selfie_base64: selfieB64 || null,
          metodo_escaneo: qrToken ? 'QR' : 'MANUAL',
        }),
      })
      const d = await res.json()
      if (!res.ok || d.status !== 'ok') throw new Error(d.message || 'Error al registrar')
      setMsg(`Registro guardado (${d.codigo_desglose} · ${d.fecha_operativa})`)
      setSelfieB64('')
      await cargar()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error registrando checada')
    } finally {
      setGuardando(false)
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
            <h2 className="text-lg sm:text-xl font-extrabold text-white">Registro de Asistencia QR / GPS / Selfie</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={withTokenUrl('/api/v1/checadas/export-excel')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25 text-xs font-bold transition"
            >
              <FileSpreadsheet className="w-4 h-4" /> Excel Nómina (B–U)
            </a>
            <button
              onClick={() => void exportarPdf()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-orange-500/15 border border-orange-500/30 text-orange-300 hover:bg-orange-500/25 text-xs font-bold transition"
            >
              <FileText className="w-4 h-4" /> PDF
            </button>
          </div>
        </div>

        {/* Step 1: Zone Filter Chips + Searchable 121-Plant Picker */}
        <div className="space-y-2.5 mb-5">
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

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                value={busquedaPlanta}
                onChange={(e) => setBusquedaPlanta(e.target.value)}
                placeholder="Buscar planta (ej. BRP, Lear, 71)..."
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-950/70 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/50"
              />
            </div>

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

        {/* Step 2: Guard Selection or Otros */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-5">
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

          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1.5">Incidencia (15 Siglas)</label>
            <select
              value={incidencia}
              onChange={(e) => setIncidencia(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-slate-950/70 border border-white/10 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-500/50"
            >
              {incidencias.map((i) => (
                <option key={i.codigo} value={i.codigo}>
                  {`${i.codigo} — ${i.nombre}`}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Cubre-Descanso Toggle */}
        <div className="mb-5 p-3 rounded-xl bg-slate-950/50 border border-white/10 flex flex-col sm:flex-row sm:items-center gap-3">
          <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={esOtros}
              onChange={(e) => setEsOtros(e.target.checked)}
              className="w-4 h-4 rounded accent-sky-500"
            />
            <UserPlus className="w-4 h-4 text-sky-400" />
            Otros (Guardia Cubre-Descanso)
          </label>
          {esOtros && (
            <input
              value={nombreExterno}
              onChange={(e) => setNombreExterno(e.target.value)}
              placeholder="Nombre completo del guardia cubre-descanso"
              className="flex-1 px-3 py-2 rounded-lg bg-slate-900 border border-white/10 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-500/50"
            />
          )}
        </div>

        {/* Step 3: Tactile Shift & Event Segmented Controls */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-5">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-950/80 border border-white/10">
            <button
              type="button"
              onClick={() => setTurno('MATUTINO')}
              className={`inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-bold transition ${
                turno === 'MATUTINO' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40' : 'text-slate-400'
              }`}
            >
              <Sun className="w-4 h-4" /> Matutino
            </button>
            <button
              type="button"
              onClick={() => setTurno('NOCTURNO')}
              className={`inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-bold transition ${
                turno === 'NOCTURNO' ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40' : 'text-slate-400'
              }`}
            >
              <Moon className="w-4 h-4" /> Nocturno (12h)
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-slate-950/80 border border-white/10">
            {EVENTOS.map((ev) => (
              <button
                key={ev.id}
                type="button"
                onClick={() => setTipoEvento(ev.id)}
                className={`py-2 px-2 rounded-lg text-[11px] font-bold transition ${
                  tipoEvento === ev.id ? 'bg-sky-500 text-white shadow-sm' : 'text-slate-400 hover:text-white'
                }`}
              >
                {ev.label}
              </button>
            ))}
          </div>
        </div>

        {/* Step 4: Verification Bar (QR, GPS, Selfie, Submit) */}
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

          <label
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-bold cursor-pointer transition ${
              selfieB64
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-slate-800 hover:bg-slate-700 border-white/10 text-white'
            }`}
          >
            <Camera className="w-4 h-4" /> {selfieB64 ? 'Selfie Lista ✓' : 'Tomar Selfie'}
            <input type="file" accept="image/*" capture="user" className="hidden" onChange={(e) => handleSelfie(e.target.files?.[0])} />
          </label>

          {selfieB64 && (
            <img src={selfieB64} alt="Selfie preview" className="w-10 h-10 rounded-xl object-cover border border-emerald-400/50" />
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

      {/* Responsive Log: Cards on Mobile, Table on Desktop */}
      <section className="rounded-2xl border border-white/10 bg-slate-900/70 backdrop-blur-md p-4 sm:p-6">
        <h3 className="text-sm font-extrabold text-white mb-3">Bitácora Reciente ({registros.length})</h3>

        {/* Mobile Cards */}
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

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/10 text-slate-400">
                <th className="py-2.5 px-3">Fecha / Hora</th>
                <th className="py-2.5 px-3">Desglose</th>
                <th className="py-2.5 px-3">Guardia</th>
                <th className="py-2.5 px-3">Planta Cubierta</th>
                <th className="py-2.5 px-3">Evento</th>
                <th className="py-2.5 px-3">Inc.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {registros.map((r) => (
                <tr key={r.id} className="hover:bg-white/[0.02]">
                  <td className="py-2.5 px-3 font-mono text-slate-300">{r.fecha_operativa} {r.hora_registro.slice(11, 16)}</td>
                  <td className="py-2.5 px-3 font-mono font-extrabold text-sky-400">{r.codigo_desglose}</td>
                  <td className="py-2.5 px-3 font-semibold text-white">{r.guardia_nombre}</td>
                  <td className="py-2.5 px-3 text-slate-300">{r.planta_cubierta_nombre}</td>
                  <td className="py-2.5 px-3">{r.tipo_evento} ({r.turno})</td>
                  <td className="py-2.5 px-3 font-bold text-amber-300">{r.incidencia_codigo}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
