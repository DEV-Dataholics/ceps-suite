import { getJuarezDateStr } from '../lib/juarezDate'
import { enqueueOffline } from '../lib/offlineQueue'
import { sugerirAjustePuesto } from '../lib/api'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Camera, MapPin, QrCode, FileSpreadsheet, FileText, CheckCircle2, Search, UserPlus, Sun, Moon, ShieldAlert, AlertTriangle } from 'lucide-react'
import { Html5Qrcode } from 'html5-qrcode'
import { startSafeQrScanner, stopSafeQrScanner, formatCameraErrorMessage } from '../lib/qrScannerHelper'
import { apiFetch, withTokenUrl, type AuthUser } from '../lib/api'
import { ManifiestoLftModal } from './ManifiestoLftModal'
import { ChecadorCasetaWizard } from './ChecadorCasetaWizard'

interface Props {
  user: AuthUser
  plantas: Array<{
    id: number
    codigo_planta: string
    nombre: string
    zona_nombre: string
    cruza_medianoche: number
    codigo_matutino?: string | null
    codigo_nocturno?: string | null
    requiere_selfie?: number
  }>
  puestos: Array<{ id: number; codigo_sufijo: string; nombre: string }>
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
  onCatalogRefresh: () => void
  modoCaseta?: boolean
  onToggleModoCaseta?: () => void
}

interface ChecadaRow {
  id: number
  fecha_operativa: string
  hora_registro: string
  guardia_nombre: string
  planta_cubierta_id?: number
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
  es_contingencia?: number
  contingencia_motivo?: string | null
  registrado_por_nombre?: string | null
  offline_captured_at?: string | null
  sincronizado_offline?: number
  dentro_perimetro?: boolean | null
  distancia_metros?: number | null
}

const EVENTOS: Array<{ id: 'ENTRADA' | 'COMIDA' | 'SALIDA_PERMISO' | 'ENTRADA_PERMISO' | 'SALIDA'; label: string }> = [
  { id: 'ENTRADA', label: 'Entrada' },
  { id: 'COMIDA', label: 'Comida (30 min)' },
  { id: 'SALIDA_PERMISO', label: 'Sal. Permiso' },
  { id: 'ENTRADA_PERMISO', label: 'Ent. Permiso' },
  { id: 'SALIDA', label: 'Salida' },
]

export function ChecadorPanel({ user, plantas, puestos, empleados, incidencias, onCatalogRefresh, modoCaseta = false, onToggleModoCaseta }: Props) {
  const [registros, setRegistros] = useState<ChecadaRow[]>([])
  const [zonaFiltro, setZonaFiltro] = useState<string>('TODAS')
  const [busquedaPlanta, setBusquedaPlanta] = useState('')
  const [plantaId, setPlantaId] = useState<string>('')
  const [busquedaGuardia, setBusquedaGuardia] = useState('')
  const [empleadoId, setEmpleadoId] = useState<string>('')
  const [esOtros, setEsOtros] = useState(false)
  const [manualOtros, setManualOtros] = useState(false)
  const [nombreExterno, setNombreExterno] = useState('')
  const [qrToken, setQrToken] = useState('')
  const [turno, setTurno] = useState<'MATUTINO' | 'NOCTURNO'>('MATUTINO')
  const [tipoEvento, setTipoEvento] = useState<'ENTRADA' | 'COMIDA' | 'SALIDA_PERMISO' | 'ENTRADA_PERMISO' | 'SALIDA'>('ENTRADA')
  const [incidencia, setIncidencia] = useState('A')
  const [puestoCubiertoSufijo, setPuestoCubiertoSufijo] = useState<string>('')
  const [ajustePuesto, setAjustePuesto] = useState<'' | 'VPA' | 'VDA'>('')
  const [esContingencia, setEsContingencia] = useState(false)
  const [contingenciaMotivo, setContingenciaMotivo] = useState('')
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null)
  const [selfieB64, setSelfieB64] = useState('')
  const [scanning, setScanning] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [manifestEmp, setManifestEmp] = useState<{ id: number; nombre: string } | null>(null)
  const [horasSemanaInfo, setHorasSemanaInfo] = useState<{ horas_semana: number; alerta_58h: boolean } | null>(null)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [supStep, setSupStep] = useState<1 | 2 | 3 | 4>(1)
  const [mostrarBitacora, setMostrarBitacora] = useState(false)
  const [bitPlantaId, setBitPlantaId] = useState('TODAS')
  const [bitTurno, setBitTurno] = useState('TODOS')
  const [bitFechaIni, setBitFechaIni] = useState('')
  const [bitFechaFin, setBitFechaFin] = useState('')
  const [bitBusqueda, setBitBusqueda] = useState('')
  const [bitPagina, setBitPagina] = useState(1)
  const BIT_POR_PAGINA = 25

  const registrosFiltrados = useMemo(() => {
    return registros.filter((r) => {
      if (bitPlantaId !== 'TODAS' && String(r.planta_cubierta_id) !== bitPlantaId) return false
      if (bitTurno !== 'TODOS' && r.turno !== bitTurno) return false
      if (bitFechaIni && r.fecha_operativa < bitFechaIni) return false
      if (bitFechaFin && r.fecha_operativa > bitFechaFin) return false
      if (bitBusqueda.trim() !== '') {
        const q = bitBusqueda.trim().toLowerCase()
        const hay = `${r.guardia_nombre || ''} ${r.codigo_desglose || ''} ${r.planta_cubierta_nombre || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [registros, bitPlantaId, bitTurno, bitFechaIni, bitFechaFin, bitBusqueda])

  const bitTotalPaginas = Math.max(1, Math.ceil(registrosFiltrados.length / BIT_POR_PAGINA))
  const bitPaginaActual = Math.min(bitPagina, bitTotalPaginas)
  const bitInicio = (bitPaginaActual - 1) * BIT_POR_PAGINA
  const registrosPaginados = registrosFiltrados.slice(bitInicio, bitInicio + BIT_POR_PAGINA)
  const [descargandoExcel, setDescargandoExcel] = useState(false)
  const scannerRef = useRef<Html5Qrcode | null>(null)
  const camCancelledRef = useRef(false)

  const canSupervisor = user.perfil === 'Jefe de Grupo / Supervisor' || user.perfil === 'Administrador'

  const cargar = useCallback(async () => {
    const r = await apiFetch('/api/v1/checadas')
    const d = await r.json()
    if (d.status === 'ok') setRegistros(d.data || [])
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  useEffect(() => {
    if (!empleadoId) {
      setHorasSemanaInfo(null)
      return
    }
    apiFetch(`/api/v1/checadas/horas-semana?empleado_id=${empleadoId}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.status === 'ok') {
          setHorasSemanaInfo({ horas_semana: Number(d.horas_semana || 0), alerta_58h: Boolean(d.alerta_58h) })
        }
      })
      .catch(() => setHorasSemanaInfo(null))
  }, [empleadoId])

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

  const plantaSeleccionada = useMemo(() => plantas.find((p) => String(p.id) === plantaId) || null, [plantas, plantaId])

  const empleadosOrdenados = useMemo(() => {
    const q = busquedaGuardia.trim().toLowerCase()
    const pid = Number(plantaId || 0)
    const filtered = empleados.filter((e) => {
      if (!q) return true
      const hay = `${e.nombre_completo} ${e.numero_empleado} ${e.folio_rh || ''}`.toLowerCase()
      return hay.includes(q)
    })
    return [...filtered].sort((a, b) => {
      const aMatch = a.planta_base_id === pid ? 0 : 1
      const bMatch = b.planta_base_id === pid ? 0 : 1
      if (aMatch !== bMatch) return aMatch - bMatch
      return a.nombre_completo.localeCompare(b.nombre_completo, 'es')
    })
  }, [empleados, busquedaGuardia, plantaId])

  useEffect(() => {
    const sel = empleados.find((e) => String(e.id) === empleadoId)
    if (sel) {
      setPuestoCubiertoSufijo(sel.codigo_sufijo || '')
      setAjustePuesto('')
    }
  }, [empleadoId, empleados])

  useEffect(() => {
    const sel = empleados.find((e) => String(e.id) === empleadoId)
    if (!sel) return
    setAjustePuesto(sugerirAjustePuesto(sel.codigo_sufijo || '', puestoCubiertoSufijo))
  }, [puestoCubiertoSufijo, empleadoId, empleados])

  const clavePreview = useMemo(() => {
    if (!plantaSeleccionada) return ''
    const base = turno === 'NOCTURNO'
      ? (plantaSeleccionada.codigo_nocturno || plantaSeleccionada.codigo_planta)
      : (plantaSeleccionada.codigo_matutino || plantaSeleccionada.codigo_planta)
    return `${base}${puestoCubiertoSufijo}`
  }, [plantaSeleccionada, turno, puestoCubiertoSufijo])

  const toggleSelfiePlanta = async () => {
    if (!plantaSeleccionada) return
    const next = !(Number(plantaSeleccionada.requiere_selfie) === 1)
    try {
      const r = await apiFetch(`/api/v1/plantas/${plantaSeleccionada.id}/selfie-config`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requiere_selfie: next }),
      })
      const d = await r.json()
      if (!r.ok || d.status !== 'ok') throw new Error(d.message || 'Error actualizando configuración')
      onCatalogRefresh()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error actualizando configuración')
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

  useEffect(() => {
    return () => {
      camCancelledRef.current = true
      void stopSafeQrScanner(scannerRef.current)
      scannerRef.current = null
    }
  }, [])

  const toggleScanner = async () => {
    if (scanning) {
      camCancelledRef.current = true
      await stopSafeQrScanner(scannerRef.current)
      scannerRef.current = null
      setScanning(false)
      setMsg('')
      return
    }
    camCancelledRef.current = false
    setErr('')
    setScanning(true)
    setMsg('Activando cámara...')
    setTimeout(async () => {
      if (camCancelledRef.current) return
      try {
        const { qr } = await startSafeQrScanner(
          'ceps-qr-reader',
          (decoded) => {
            setQrToken(decoded)
            const match = empleados.find((e) => e.qr_token === decoded || e.numero_empleado === decoded)
            if (match) {
              setEmpleadoId(String(match.id))
              setEsOtros(false)
              setManualOtros(false)
            }
            void stopSafeQrScanner(qr).then(() => {
              scannerRef.current = null
              setScanning(false)
            })
          },
          { isCancelled: () => camCancelledRef.current },
        )
        scannerRef.current = qr
        setMsg('')
      } catch (e) {
        setScanning(false)
        setMsg('')
        if (String((e as any)?.message || '') !== 'CANCELLED') {
          setErr(formatCameraErrorMessage(e))
        }
      }
    }, 100)
  }

  const handleQrImageFile = async (file: File | undefined) => {
    if (!file) return
    setErr('')
    try {
      const qr = new Html5Qrcode('ceps-qr-file-tmp')
      const decoded = await qr.scanFile(file, false)
      setQrToken(decoded)
      const match = empleados.find((e) => e.qr_token === decoded || e.numero_empleado === decoded)
      if (match) {
        setEmpleadoId(String(match.id))
        setEsOtros(false)
        setManualOtros(false)
        setMsg(`Gafete QR leído desde imagen: ${match.nombre_completo}`)
      } else {
        setMsg(`Código QR leído: ${decoded}`)
      }
    } catch {
      setErr('No se detectó un código QR válido en la imagen seleccionada.')
    }
  }

  const handleSelfie = (file: File | undefined) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => setSelfieB64(String(reader.result || ''))
    reader.readAsDataURL(file)
  }

  const descargarExcelBlob = async () => {
    if (descargandoExcel) return
    setDescargandoExcel(true)
    setErr('')
    try {
      const r = await apiFetch('/api/v1/checadas/export-excel')
      if (!r.ok) throw new Error('Error generando Excel')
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
      setErr(e instanceof Error ? e.message : 'No se pudo descargar el Excel')
    } finally {
      setDescargandoExcel(false)
    }
  }

  const registrar = async () => {
    setErr('')
    setMsg('')
    if (esContingencia && !contingenciaMotivo.trim()) {
      setErr('En Modo Contingencia es obligatorio indicar el motivo antes de guardar.')
      return
    }
    setGuardando(true)
    try {
      const payload = {
        planta_cubierta_id: Number(plantaId),
        empleado_id: (!esOtros || !manualOtros) && empleadoId ? Number(empleadoId) : null,
        es_cubre_descanso: esOtros,
        nombre_externo: esOtros && manualOtros ? nombreExterno : null,
        qr_token: qrToken,
        tipo_evento: tipoEvento,
        turno,
        incidencia_codigo: incidencia,
        puesto_cubierto_sufijo: puestoCubiertoSufijo,
        ajuste_puesto: ajustePuesto,
        es_contingencia: esContingencia,
        contingencia_motivo: esContingencia ? contingenciaMotivo.trim() : null,
        latitud: coords?.lat ?? null,
        longitud: coords?.lng ?? null,
        selfie_base64: selfieB64 || null,
        metodo_escaneo: qrToken ? 'QR' : 'MANUAL',
      }
      if (!navigator.onLine) {
        const queued = enqueueOffline('CHECADA', payload)
        setMsg(`Sin conexión: checada resguardada localmente (${queued.captured_at.slice(11, 16)}) para sincronizar al recuperar señal.`)
        return
      }
      let res: Response
      try {
        res = await apiFetch('/api/v1/checadas', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
      } catch {
        const queued = enqueueOffline('CHECADA', payload)
        setMsg(`Sin conexión: checada resguardada localmente (${queued.captured_at.slice(11, 16)}) para sincronizar al recuperar señal.`)
        return
      }
      const d = await res.json()
      if (res.status === 428 && d.requires_manifest && d.empleado_id) {
        const empObj = empleados.find((e) => e.id === Number(d.empleado_id))
        setManifestEmp({ id: Number(d.empleado_id), nombre: empObj?.nombre_completo || 'Guardia CEPS' })
        return
      }
      if (!res.ok || d.status !== 'ok') throw new Error(d.message || 'Error al registrar')
      const hrsInfo = d.horas_laboradas_min ? ` · ${Math.floor(d.horas_laboradas_min / 60)}h ${String(d.horas_laboradas_min % 60).padStart(2, '0')}m` : ''
      setMsg(`Registro guardado (${d.codigo_desglose} · ${d.fecha_operativa}${hrsInfo})`)
      setSelfieB64('')
      if (esContingencia) setContingenciaMotivo('')
      await cargar()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error registrando checada')
    } finally {
      setGuardando(false)
    }
  }

  const exportarPdf = async () => {
    const { jsPDF } = await import('jspdf')
    const {
      loadCepsLogoDataUrl,
      drawCepsLetterhead,
      drawAlignedTable,
      drawSignatureBlock,
      addPageFooters,
      formatJuarezTimestamp,
    } = await import('../lib/cepsPdf')
    const logo = await loadCepsLogoDataUrl()
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' })

    const addHeader = () =>
      drawCepsLetterhead(doc, logo, {
        title: 'BITÁCORA DE ASISTENCIA Y CHECADOR EN CAMPO',
        subtitle: 'Control de Jornadas QR / GPS / Consigna',
        rightLines: [
          `Registros: ${registrosFiltrados.length}`,
          `Rango: ${bitFechaIni || 'Inicio'} a ${bitFechaFin || 'Hoy'}`,
          `Emitido: ${formatJuarezTimestamp()}`,
        ],
      })

    let y = addHeader()
    const totalEnt = registrosFiltrados.filter((r) => r.tipo_evento === 'ENTRADA').length
    const totalSal = registrosFiltrados.filter((r) => r.tipo_evento === 'SALIDA').length
    doc.setFillColor(241, 245, 249)
    doc.roundedRect(10, y, 259, 11, 1.5, 1.5, 'F')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.5)
    doc.setTextColor(10, 22, 43)
    doc.text(
      `RESUMEN EJECUTIVO  |  Total eventos: ${registrosFiltrados.length}   |   Entradas: ${totalEnt}   |   Salidas: ${totalSal}   |   Turno: ${bitTurno}`,
      14,
      y + 7
    )
    y += 15
    const cols = [
      { header: 'Fecha', width: 24 },
      { header: 'Clave', width: 16, align: 'center' as const },
      { header: 'Guardia', width: 62 },
      { header: 'Planta Cubierta', width: 58 },
      { header: 'Evento', width: 24 },
      { header: 'Turno', width: 28 },
      { header: 'Inc.', width: 18, align: 'center' as const },
      { header: 'Hora', width: 29, align: 'center' as const },
    ]
    const rows = registrosFiltrados.map((r) => [
      r.fecha_operativa,
      r.codigo_desglose,
      r.guardia_nombre,
      r.planta_cubierta_nombre,
      r.tipo_evento,
      r.turno,
      r.incidencia_codigo || '-',
      r.hora_registro.slice(11, 16),
    ])

    y = drawAlignedTable(doc, y, cols, rows, addHeader)
    drawSignatureBlock(doc, y, addHeader)
    addPageFooters(doc)
    doc.save(`CEPS_Asistencia_${getJuarezDateStr()}.pdf`)
  }

  if (user.perfil === 'Caseta / Guardia' || modoCaseta) {
    return (
      <ChecadorCasetaWizard
        user={user}
        plantas={plantas}
        empleados={empleados}
        registros={registros}
        onRegistered={cargar}
      />
    )
  }

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-white/10 bg-zinc-900/70 backdrop-blur-md p-4 sm:p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <span className="text-[11px] font-mono uppercase tracking-widest text-[#D4AF37]">Checador en Campo</span>
            <h2 className="text-lg sm:text-xl font-extrabold text-white">Registro de Asistencia QR / GPS / Consigna</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {onToggleModoCaseta && (
              <button
                type="button"
                onClick={onToggleModoCaseta}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#D4AF37]/40 bg-[#D4AF37]/15 text-[#E5C158] hover:bg-[#D4AF37]/25 text-xs font-bold cursor-pointer"
              >
                Modo Caseta (Kiosco)
              </button>
            )}
            <button
              type="button"
              disabled={descargandoExcel}
              onClick={() => void descargarExcelBlob()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25 text-xs font-bold transition cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-4 h-4" /> {descargandoExcel ? 'Descargando...' : 'Excel Nómina (B–U)'}
            </button>
            <button
              onClick={() => void exportarPdf()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-orange-500/15 border border-orange-500/30 text-orange-300 hover:bg-orange-500/25 text-xs font-bold transition cursor-pointer"
            >
              <FileText className="w-4 h-4" /> PDF
            </button>
          </div>
        </div>

        {/* Barra de 4 Pasos Guiados para Supervisores */}
        <div className="grid grid-cols-4 gap-2 mb-5">
          {[
            { n: 1 as const, t: '1. Planta' },
            { n: 2 as const, t: '2. Guardia' },
            { n: 3 as const, t: '3. Cobertura' },
            { n: 4 as const, t: '4. Confirmar' },
          ].map((s) => (
            <button
              key={s.n}
              type="button"
              onClick={() => setSupStep(s.n)}
              className={`py-2 px-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                supStep === s.n
                  ? 'bg-[#D4AF37] text-[#111315] text-white border-[#D4AF37]'
                  : supStep > s.n
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : 'bg-zinc-950/60 text-zinc-400 border-white/10'
              }`}
            >
              {s.t}
            </button>
          ))}
        </div>

        {/* Step 1: Zone Filter Chips + Searchable 121-Plant Picker */}
        <div className={supStep === 1 ? 'space-y-2.5 mb-5' : 'hidden'}>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {zonas.map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setZonaFiltro(z)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border transition ${
                  zonaFiltro === z
                    ? 'bg-[#D4AF37]/20 border-[#D4AF37] text-[#E5C158]'
                    : 'bg-zinc-950/60 border-white/10 text-zinc-400 hover:text-white'
                }`}
              >
                {z}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={busquedaPlanta}
                onChange={(e) => setBusquedaPlanta(e.target.value)}
                placeholder="Buscar planta (ej. Inventec, BRP, Yazaki, 84)..."
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-zinc-950/70 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/50"
              />
            </div>

            <select
              value={plantaId}
              onChange={(e) => setPlantaId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-zinc-950/70 border border-white/10 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-500/50"
            >
              {plantasFiltradas.map((p) => (
                <option key={p.id} value={p.id}>
                  {`${p.zona_nombre} · ${p.nombre} (M:${p.codigo_matutino || p.codigo_planta} / N:${p.codigo_nocturno || p.codigo_planta})`}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => setSupStep(2)}
              className="px-5 py-2.5 rounded-xl bg-[#D4AF37] text-[#111315] hover:bg-[#E5C158] text-white text-xs font-extrabold cursor-pointer"
            >
              Continuar a Paso 2 (Guardia) →
            </button>
          </div>
        </div>

        {/* Step 2: Guardia + Otros + Puesto + Ajuste + Alerta 58h */}
        <div className={supStep === 2 ? 'space-y-4 mb-5' : 'hidden'}>
          <div className="p-3 rounded-xl bg-zinc-950/50 border border-white/10 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={esOtros}
                  onChange={(e) => {
                    setEsOtros(e.target.checked)
                    if (!e.target.checked) setManualOtros(false)
                  }}
                  className="w-4 h-4 rounded accent-sky-500"
                />
                <UserPlus className="w-4 h-4 text-[#D4AF37]" />
                Otros (Guardia Cubre-Descanso)
              </label>

              {esOtros && (
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={manualOtros}
                    onChange={(e) => setManualOtros(e.target.checked)}
                    className="w-3.5 h-3.5 rounded accent-amber-500"
                  />
                  Captura manual (Excepción autorizada)
                </label>
              )}
            </div>

            {esOtros && manualOtros && (
              <input
                value={nombreExterno}
                onChange={(e) => setNombreExterno(e.target.value)}
                placeholder="Nombre completo del guardia cubre-descanso (excepción)"
                className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-white/10 text-xs text-white"
              />
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-400 mb-1.5">
              {esOtros ? 'Buscar Guardia Cubre-Descanso (de otra planta o grupo Otros)' : 'Guardia en Padrón (Predictivo)'}
            </label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={busquedaGuardia}
                  onChange={(e) => setBusquedaGuardia(e.target.value)}
                  placeholder="Buscar por nombre, No. emp o código..."
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-zinc-950/70 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/50"
                />
              </div>
              <select
                value={empleadoId}
                onChange={(e) => setEmpleadoId(e.target.value)}
                disabled={esOtros && manualOtros}
                className="w-full px-3 py-2.5 rounded-xl bg-zinc-950/70 border border-white/10 text-sm text-white disabled:opacity-40 focus:outline-none focus:ring-2 focus:ring-sky-500/50"
              >
                <option value="">Selecciona guardia...</option>
                {empleadosOrdenados.map((e) => (
                  <option key={e.id} value={e.id}>
                    {`${e.planta_base_id === Number(plantaId) ? '★ ' : ''}${e.numero_empleado} — ${e.nombre_completo}`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-zinc-400 mb-1.5">Puesto Cubierto Hoy</label>
              <select
                value={puestoCubiertoSufijo}
                onChange={(e) => setPuestoCubiertoSufijo(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-zinc-950/70 border border-white/10 text-xs text-white"
              >
                <option value="">Puesto base del guardia (Sin cambio)</option>
                {puestos.map((p) => (
                  <option key={p.id} value={p.codigo_sufijo}>
                    {`${p.nombre}${p.codigo_sufijo ? ` (${p.codigo_sufijo})` : ''}`}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400 mb-1.5">
                Ajuste por Cambio de Puesto
              </label>
              <select
                value={ajustePuesto}
                onChange={(e) => setAjustePuesto(e.target.value as '' | 'VPA' | 'VDA')}
                className="w-full px-3 py-2 rounded-xl bg-zinc-950/70 border border-white/10 text-xs text-white"
              >
                <option value="">Sin ajuste</option>
                <option value="VPA">VPA — Vale de Pago de Ajuste (Puesto superior)</option>
                <option value="VDA">VDA — Vale de Descuento por Ajuste (Puesto inferior)</option>
              </select>
            </div>
          </div>

          {horasSemanaInfo?.alerta_58h && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/15 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Alerta LFT/STPS: este elemento acumula {horasSemanaInfo.horas_semana} hrs en la semana actual (umbral de 58h).</span>
            </div>
          )}

          <div className="flex justify-between pt-1">
            <button type="button" onClick={() => setSupStep(1)} className="px-4 py-2 rounded-xl bg-zinc-800 text-zinc-300 text-xs font-bold cursor-pointer">
              ← Anterior
            </button>
            <button type="button" onClick={() => setSupStep(3)} className="px-5 py-2.5 rounded-xl bg-[#D4AF37] text-[#111315] hover:bg-[#E5C158] text-white text-xs font-extrabold cursor-pointer">
              Continuar a Paso 3 (Cobertura) →
            </button>
          </div>
        </div>

        {/* Step 3: Cobertura (A, DT, /), Incidencia (15 Siglas), Turno y Eventos */}
        <div className={supStep === 3 ? 'space-y-3.5 mb-5' : 'hidden'}>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">Tipo de Cobertura</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'A', label: 'Normal (A)' },
                { id: 'DT', label: 'Descanso Trabajado (DT)' },
                { id: '/', label: 'Doblete (/)' },
              ].map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setIncidencia(c.id)}
                  className={`py-2.5 px-2 rounded-xl text-xs font-bold border cursor-pointer ${
                    incidencia === c.id ? 'bg-[#D4AF37] text-[#111315] border-[#D4AF37] text-white' : 'bg-zinc-950 border-white/10 text-zinc-300'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-400 mb-1.5">Incidencia (15 Siglas)</label>
            <select
              value={incidencia}
              onChange={(e) => setIncidencia(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-zinc-950/70 border border-white/10 text-xs text-white"
            >
              {incidencias.map((i) => (
                <option key={i.codigo} value={i.codigo}>
                  {`${i.codigo} — ${i.nombre}`}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-4 grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-950/80 border border-white/10">
              <button
                type="button"
                onClick={() => setTurno('MATUTINO')}
                className={`inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-bold transition ${
                  turno === 'MATUTINO' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40' : 'text-zinc-400'
                }`}
              >
                <Sun className="w-4 h-4" /> Matutino
              </button>
              <button
                type="button"
                onClick={() => setTurno('NOCTURNO')}
                className={`inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-bold transition ${
                  turno === 'NOCTURNO' ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40' : 'text-zinc-400'
                }`}
              >
                <Moon className="w-4 h-4" /> Nocturno (12h)
              </button>
            </div>

            <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-5 gap-1.5 p-1 rounded-xl bg-zinc-950/80 border border-white/10">
              {EVENTOS.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => setTipoEvento(ev.id)}
                  className={`py-2 px-2 rounded-lg text-[11px] font-bold transition ${
                    tipoEvento === ev.id ? 'bg-[#D4AF37] text-[#111315] text-white shadow-sm' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {ev.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-between pt-2">
            <button type="button" onClick={() => setSupStep(2)} className="px-4 py-2 rounded-xl bg-zinc-800 text-zinc-300 text-xs font-bold cursor-pointer">
              ← Anterior
            </button>
            <button type="button" onClick={() => setSupStep(4)} className="px-5 py-2.5 rounded-xl bg-[#D4AF37] text-[#111315] hover:bg-[#E5C158] text-white text-xs font-extrabold cursor-pointer">
              Continuar a Paso 4 (Confirmar) →
            </button>
          </div>
        </div>

        {/* Step 4: Resumen + Contingencia + QR/GPS + Registrar */}
        <div className={supStep === 4 ? 'space-y-4 mb-2' : 'hidden'}>
          <div className="rounded-xl border border-[#D4AF37]/30 bg-zinc-950/70 p-3.5 grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div>
              <div className="text-[10px] uppercase text-zinc-400">Planta</div>
              <div className="font-bold text-white truncate">{plantaSeleccionada?.nombre || '—'}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-zinc-400">Guardia</div>
              <div className="font-bold text-white truncate">
                {esOtros && manualOtros
                  ? (nombreExterno || 'Manual')
                  : (empleados.find((e) => String(e.id) === empleadoId)?.nombre_completo || 'Sin seleccionar')}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-zinc-400">Puesto / Clave</div>
              <div className="font-mono font-bold text-[#E5C158]">{`${plantaSeleccionada?.codigo_planta || ''}${puestoCubiertoSufijo || ''}` || incidencia} · {incidencia}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-zinc-400">Turno</div>
              <div className="font-bold text-white">{turno}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-zinc-400">Evento</div>
              <div className="font-bold text-emerald-300">{EVENTOS.find((e) => e.id === tipoEvento)?.label || tipoEvento}</div>
            </div>
          </div>

          {canSupervisor && (
            <div className="p-3 rounded-xl bg-zinc-950/50 border border-white/10 space-y-2.5">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-rose-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={esContingencia}
                  onChange={(e) => setEsContingencia(e.target.checked)}
                  className="w-4 h-4 rounded accent-rose-500"
                />
                <ShieldAlert className="w-4 h-4 text-rose-400" />
                Modo Contingencia
              </label>
              {esContingencia && (
                <div className="space-y-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3">
                  <div className="text-xs font-bold text-rose-200">Motivo de contingencia (1 toque):</div>
                  <div className="flex flex-wrap gap-2">
                    {['Celular sin pila', 'Sin señal o datos', 'Relevo de emergencia', 'Otro'].map((mot) => (
                      <button
                        key={mot}
                        type="button"
                        onClick={() => setContingenciaMotivo(mot === 'Otro' ? '' : mot)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                          contingenciaMotivo === mot
                            ? 'bg-rose-500 text-white border-rose-400'
                            : 'bg-zinc-950 text-rose-200 border-rose-500/30'
                        }`}
                      >
                        {mot}
                      </button>
                    ))}
                  </div>
                  <input
                    value={contingenciaMotivo}
                    onChange={(e) => setContingenciaMotivo(e.target.value)}
                    placeholder="Motivo obligatorio de Contingencia..."
                    className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-rose-500/40 text-xs text-white placeholder-rose-300/60"
                  />
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button type="button" onClick={() => setSupStep(3)} className="px-4 py-2.5 rounded-xl bg-zinc-800 text-zinc-300 text-xs font-bold cursor-pointer">
              ← Anterior
            </button>
            <button
              type="button"
              onClick={() => void toggleScanner()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-slate-700 border border-white/10 text-xs font-bold text-white transition cursor-pointer"
            >
              <QrCode className="w-4 h-4 text-[#D4AF37]" /> {scanning ? 'Detener Cámara' : 'Escanear QR'}
            </button>
            <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-slate-700 border border-white/10 text-xs font-bold text-[#E5C158] transition cursor-pointer">
              <Camera className="w-4 h-4" /> Subir foto de gafete QR
              <input type="file" accept="image/*" className="hidden" onChange={(e) => void handleQrImageFile(e.target.files?.[0])} />
            </label>
            <div id="ceps-qr-file-tmp" className="hidden" />

            <button
              type="button"
              onClick={capturarGps}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
                coords
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-zinc-800 hover:bg-slate-700 border-white/10 text-white'
              }`}
            >
              <MapPin className="w-4 h-4" /> {coords ? `${coords.lat}, ${coords.lng}` : 'Capturar GPS'}
            </button>

            <button
              type="button"
              disabled={guardando}
              onClick={() => void registrar()}
              className="w-full sm:w-auto sm:ml-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#D4AF37] text-[#111315] hover:bg-[#E5C158] active:scale-[0.98] text-white text-sm font-extrabold shadow-lg shadow-[#D4AF37]/20 transition disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" /> {guardando ? 'Guardando...' : 'Registrar Checada'}
            </button>
          </div>
        </div>

        {scanning && <div id="ceps-qr-reader" className="max-w-xs mt-4 rounded-xl overflow-hidden border border-[#D4AF37]/40" />}
        {msg && <div className="mt-3 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold">{msg}</div>}
        {err && <div className="mt-3 px-3 py-2 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-bold">{err}</div>}
      </section>

      {/* Collapsible Log */}
      <section className="rounded-2xl border border-white/10 bg-zinc-900/70 backdrop-blur-md p-4 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-extrabold text-white">Bitácora Reciente ({registrosFiltrados.length})</h3>
          <button
            type="button"
            onClick={() => setMostrarBitacora((v) => !v)}
            className="px-3 py-1.5 rounded-lg border border-white/15 bg-zinc-950 text-xs font-bold text-[#E5C158] cursor-pointer"
          >
            {mostrarBitacora ? 'Ocultar Bitácora Reciente' : 'Ver Bitácora Reciente'}
          </button>
        </div>

        {mostrarBitacora && (
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs">
            <select value={bitPlantaId} onChange={(e) => { setBitPlantaId(e.target.value); setBitPagina(1) }} className="rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-white">
              <option value="TODAS">Todas las plantas</option>
              {plantas.map((p) => (<option key={p.id} value={p.id}>{p.nombre}</option>))}
            </select>
            <select value={bitTurno} onChange={(e) => { setBitTurno(e.target.value); setBitPagina(1) }} className="rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-white">
              <option value="TODOS">Todos los turnos</option>
              <option value="MATUTINO">MATUTINO</option>
              <option value="NOCTURNO">NOCTURNO</option>
            </select>
            <input type="date" value={bitFechaIni} onChange={(e) => { setBitFechaIni(e.target.value); setBitPagina(1) }} className="rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-white" />
            <input type="date" value={bitFechaFin} onChange={(e) => { setBitFechaFin(e.target.value); setBitPagina(1) }} className="rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-white" />
            <input
              type="text"
              value={bitBusqueda}
              onChange={(e) => { setBitBusqueda(e.target.value); setBitPagina(1) }}
              placeholder="Buscar guardia o código..."
              className="rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-white placeholder:text-slate-500"
            />
          </div>

        <div className="grid grid-cols-1 gap-2.5 md:hidden">
          {registrosPaginados.map((r) => (
            <div key={r.id} className="p-3.5 rounded-xl bg-zinc-950/70 border border-white/10 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-extrabold text-[#D4AF37]">{r.codigo_desglose}</span>
                <span className="text-[11px] text-zinc-400">{r.fecha_operativa} · {r.hora_registro.slice(11, 16)}</span>
              </div>
              <div className="font-bold text-sm text-white">{r.guardia_nombre}</div>
              <div className="text-xs text-zinc-400">{r.planta_cubierta_nombre}</div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="px-2 py-0.5 rounded-md bg-[#D4AF37]/15 text-[#E5C158] text-[10px] font-bold">{r.tipo_evento}</span>
                <span className="px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-300 text-[10px] font-bold">{r.turno}</span>
                <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 text-[10px] font-bold">{r.incidencia_codigo}</span>
                {Number(r.sincronizado_offline || 0) === 1 && (
                  <span className="px-2 py-0.5 rounded-md bg-purple-500/20 border border-purple-400/40 text-purple-200 text-[10px] font-bold">
                    Offline · Captura {String(r.offline_captured_at || '').slice(11, 16)} / Servidor {r.hora_registro.slice(11, 16)}
                  </span>
                )}
                {r.dentro_perimetro === true && (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[10px] font-bold">
                    Dentro de perímetro ({r.distancia_metros ?? 0}m)
                  </span>
                )}
                {r.dentro_perimetro === false && (
                  <span className="px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-400/30 text-rose-300 text-[10px] font-bold">
                    Fuera de perímetro ({r.distancia_metros ?? 0}m)
                  </span>
                )}
                {Number(r.es_contingencia) === 1 && (
                  <span className="px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                    Contingencia · {r.registrado_por_nombre || 'Supervisor'}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/10 text-zinc-400">
                <th className="py-2.5 px-3">Fecha / Hora</th>
                <th className="py-2.5 px-3">Desglose</th>
                <th className="py-2.5 px-3">Guardia</th>
                <th className="py-2.5 px-3">Planta Cubierta</th>
                <th className="py-2.5 px-3">Evento</th>
                <th className="py-2.5 px-3">Inc.</th>
                <th className="py-2.5 px-3">Horas / Modo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {registrosPaginados.map((r) => (
                <tr key={r.id} className="hover:bg-white/[0.02]">
                  <td className="py-2.5 px-3 font-mono text-zinc-300">{r.fecha_operativa} {r.hora_registro.slice(11, 16)}</td>
                  <td className="py-2.5 px-3 font-mono font-extrabold text-[#D4AF37]">{r.codigo_desglose}</td>
                  <td className="py-2.5 px-3 font-semibold text-white">{r.guardia_nombre}</td>
                  <td className="py-2.5 px-3 text-zinc-300">{r.planta_cubierta_nombre}</td>
                  <td className="py-2.5 px-3">{r.tipo_evento} ({r.turno})</td>
                  <td className="py-2.5 px-3 font-bold text-amber-300">{r.incidencia_codigo}</td>
                  <td className="py-2.5 px-3">
                    {r.horas_laboradas_min > 0 && (
                      <span className="font-mono text-emerald-300 mr-2">
                        {String(Math.floor(r.horas_laboradas_min / 60)).padStart(2, '0')}:{String(r.horas_laboradas_min % 60).padStart(2, '0')}
                      </span>
                    )}
                    {Number(r.es_contingencia) === 1 && (
                      <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold" title={r.contingencia_motivo || ''}>
                        Contingencia · {r.registrado_por_nombre || 'Supervisor'}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {bitTotalPaginas > 1 && (
          <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs text-zinc-400">
            <span>
              Mostrando <strong className="text-white">{bitInicio + 1}–{Math.min(bitInicio + BIT_POR_PAGINA, registrosFiltrados.length)}</strong> de <strong className="text-white">{registrosFiltrados.length}</strong>
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={bitPaginaActual <= 1}
                onClick={() => setBitPagina((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded-lg border border-white/10 bg-zinc-950 text-zinc-300 hover:text-white disabled:opacity-40 cursor-pointer"
              >
                ‹ Anterior
              </button>
              <span className="px-2 font-mono text-white">{bitPaginaActual} / {bitTotalPaginas}</span>
              <button
                type="button"
                disabled={bitPaginaActual >= bitTotalPaginas}
                onClick={() => setBitPagina((p) => Math.min(bitTotalPaginas, p + 1))}
                className="px-2.5 py-1 rounded-lg border border-white/10 bg-zinc-950 text-zinc-300 hover:text-white disabled:opacity-40 cursor-pointer"
              >
                Siguiente ›
              </button>
            </div>
          </div>
        )}
        </div>
        )}
      </section>

      {manifestEmp && (
        <ManifiestoLftModal
          empleadoId={manifestEmp.id}
          guardiaNombre={manifestEmp.nombre}
          plantaId={Number(plantaId)}
          plantaNombre={plantaSeleccionada?.nombre || 'Planta CEPS'}
          coords={coords}
          onClose={() => setManifestEmp(null)}
          onSigned={() => {
            setManifestEmp(null)
            void registrar()
          }}
        />
      )}
    </div>
  )
}
