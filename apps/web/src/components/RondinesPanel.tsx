import { getJuarezDateStr } from '../lib/juarezDate'
import { cacheCircuitos, enqueueOffline, getCachedCircuitos } from '../lib/offlineQueue'
import { useCallback, useEffect, useRef, useState } from 'react'
import { startSafeQrScanner, stopSafeQrScanner, formatCameraErrorMessage } from '../lib/qrScannerHelper'
import { Play, QrCode, CheckCircle2, AlertTriangle, FileText, Settings, Printer, Plus, Camera, Smartphone, Eye, X, FileSpreadsheet } from 'lucide-react'
import { jsPDF } from 'jspdf'
import QRCode from 'qrcode'
import { apiFetch } from '../lib/api'

interface Circuito {
  id: number
  nombre: string
  planta_nombre: string
  total_checkpoints: number
  planta_id?: number
  activo?: number
  checkpoints: Array<{ id?: number; orden: number; codigo_qr_nfc: string; nombre_punto: string; tolerancia_min?: number }>
}

interface Recorrido {
  id: number
  circuito_nombre: string
  planta_nombre: string
  supervisor_nombre: string
  fecha_inicio: string
  fecha_fin: string | null
  semaforo: 'VERDE' | 'AMARILLO' | 'ROJO' | 'EN_CURSO'
  circuito_id?: number
  planta_id?: number
  retrasos_count?: number
  saltos_count?: number
  lecturas?: Array<{ id: number; orden: number; nombre_punto: string; codigo_qr_nfc: string; metodo: string; leido_en: string; tramo_minutos: number; fuera_secuencia: number; motivo_manual?: string | null }>
  puntos_omitidos?: Array<{ id: number; orden: number; nombre_punto: string; codigo_qr_nfc: string }>
  puntos_completados: number
  puntos_totales: number
  duracion_minutos: number
}

export function RondinesPanel({ readOnly = false, plantas = [], perfil = 'SUPERVISOR', userName = '', empleados = [] }: { readOnly?: boolean; plantas?: Array<{ id: number; codigo_planta: string; nombre: string }>; perfil?: string; userName?: string; empleados?: Array<{ id: number; nombre_completo: string; numero_empleado: string }> }) {
  const [circuitos, setCircuitos] = useState<Circuito[]>([])
  const [recorridos, setRecorridos] = useState<Recorrido[]>([])
  const [circuitoId, setCircuitoId] = useState('')
  const [supervisor, setSupervisor] = useState(userName || '')
  const [recorridoActivo, setRecorridoActivo] = useState<{ id: number; completados: number; totales: number } | null>(null)
  const [codigoScan, setCodigoScan] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [nextOrden, setNextOrden] = useState<number>(1)
  const [scanCamOpen, setScanCamOpen] = useState(false)
  const [manualOpen, setManualOpen] = useState(false)
  const [motivoManual, setMotivoManual] = useState('')
  const [detalleRec, setDetalleRec] = useState<Recorrido | null>(null)
  const [fltPlantaId, setFltPlantaId] = useState('TODAS')
  const [fltTurno, setFltTurno] = useState('TODOS')
  const [fltFechaIni, setFltFechaIni] = useState('')
  const [fltFechaFin, setFltFechaFin] = useState('')
  const [fltSemaforo, setFltSemaforo] = useState('TODOS')
  const [recPagina, setRecPagina] = useState(1)
  const REC_POR_PAGINA = 20
  const [descargandoXlsx, setDescargandoXlsx] = useState(false)

  const recorridosFiltrados = recorridos.filter((r) => {
    if (fltPlantaId !== 'TODAS') {
      const pObj = plantas.find((p) => String(p.id) === fltPlantaId)
      if (pObj && r.planta_nombre !== pObj.nombre) return false
    }
    const hr = Number((r.fecha_inicio || '').slice(11, 13) || 12)
    if (fltTurno === 'MATUTINO' && (hr < 6 || hr >= 18)) return false
    if (fltTurno === 'NOCTURNO' && hr >= 6 && hr < 18) return false
    const d = (r.fecha_inicio || '').slice(0, 10)
    if (fltFechaIni && d < fltFechaIni) return false
    if (fltFechaFin && d > fltFechaFin) return false
    if (fltSemaforo !== 'TODOS' && r.semaforo !== fltSemaforo) return false
    return true
  })
  const recTotalPaginas = Math.max(1, Math.ceil(recorridosFiltrados.length / REC_POR_PAGINA))
  const recPaginaActual = Math.min(recPagina, recTotalPaginas)
  const recInicio = (recPaginaActual - 1) * REC_POR_PAGINA
  const recorridosPaginados = recorridosFiltrados.slice(recInicio, recInicio + REC_POR_PAGINA)

  const descargarExcelRondines = async () => {
    if (descargandoXlsx) return
    setDescargandoXlsx(true)
    setErr('')
    try {
      const qs = new URLSearchParams()
      if (fltPlantaId !== 'TODAS') qs.set('planta_id', fltPlantaId)
      if (fltTurno !== 'TODOS') qs.set('turno', fltTurno)
      if (fltFechaIni) qs.set('fecha_inicio', fltFechaIni)
      if (fltFechaFin) qs.set('fecha_fin', fltFechaFin)
      const res = await apiFetch(`/api/v1/rondines/export-excel?${qs.toString()}`)
      if (!res.ok) throw new Error('No se pudo exportar Excel de Rondines')
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `CEPS_Rondines_Cliente_${getJuarezDateStr()}.xlsx`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error descargando Excel')
    } finally {
      setDescargandoXlsx(false)
    }
  }
  const qrCamRef = useRef<any>(null)
  const ronCamCancelledRef = useRef(false)

  useEffect(() => {
    if (userName && !supervisor) setSupervisor(userName)
  }, [userName, supervisor])
  const canConfig = !readOnly && (perfil === 'ADMIN' || perfil === 'SUPERVISOR' || perfil === 'NOMINAS_STPS')
  const [vista, setVista] = useState<'campo' | 'config'>('campo')
  const [editCircId, setEditCircId] = useState<number>(0)
  const [cfgPlantaId, setCfgPlantaId] = useState<string>('')
  const [cfgNombre, setCfgNombre] = useState('')
  const [cfgTotal, setCfgTotal] = useState<number>(30)
  const [cfgActivo, setCfgActivo] = useState(true)
  const [cfgPoints, setCfgPoints] = useState<Array<{ orden: number; nombre_punto: string; codigo_qr_nfc: string; tolerancia_min: number }>>([])
  const [bulkCsv, setBulkCsv] = useState('')
  const [imprimiendoQr, setImprimiendoQr] = useState(false)

  const generarPuntosBase = (n: number, circSeed: number) => {
    const safeN = Math.max(1, Math.min(250, n))
    const next: Array<{ orden: number; nombre_punto: string; codigo_qr_nfc: string; tolerancia_min: number }> = []
    for (let i = 1; i <= safeN; i++) {
      const prev = cfgPoints[i - 1]
      next.push({
        orden: i,
        nombre_punto: prev?.nombre_punto || `Punto Control #${i}`,
        codigo_qr_nfc: prev?.codigo_qr_nfc || `CEPS-CHK-${circSeed || 'N'}-${String(i).padStart(3, '0')}`,
        tolerancia_min: prev?.tolerancia_min || 15,
      })
    }
    setCfgPoints(next)
  }

  const abrirNuevoCircuito = () => {
    setEditCircId(0)
    setCfgPlantaId(plantas[0] ? String(plantas[0].id) : '')
    setCfgNombre('')
    setCfgTotal(30)
    setCfgActivo(true)
    const arr = Array.from({ length: 30 }, (_, i) => ({
      orden: i + 1,
      nombre_punto: `Punto Control #${i + 1}`,
      codigo_qr_nfc: `CEPS-CHK-NEW-${String(i + 1).padStart(3, '0')}`,
      tolerancia_min: 15,
    }))
    setCfgPoints(arr)
    setErr('')
    setMsg('')
  }

  const cargarCircuitoEnEditor = (c: Circuito) => {
    setEditCircId(c.id)
    setCfgPlantaId(c.planta_id ? String(c.planta_id) : (plantas[0] ? String(plantas[0].id) : ''))
    setCfgNombre(c.nombre)
    setCfgTotal(c.checkpoints?.length || c.total_checkpoints || 30)
    setCfgActivo(Number(c.activo ?? 1) === 1)
    setCfgPoints(
      (c.checkpoints || []).map((p, idx) => ({
        orden: Number(p.orden || idx + 1),
        nombre_punto: p.nombre_punto,
        codigo_qr_nfc: p.codigo_qr_nfc,
        tolerancia_min: Number(p.tolerancia_min || 15),
      }))
    )
    setErr('')
    setMsg('')
  }

  const aplicarListaCsv = () => {
    const lines = bulkCsv.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    if (lines.length === 0) return
    const parsed = lines.map((line, idx) => {
      const parts = line.split(',').map((s) => s.trim())
      return {
        orden: idx + 1,
        nombre_punto: parts[0] || `Punto Control #${idx + 1}`,
        codigo_qr_nfc: parts[1] || `CEPS-CHK-${editCircId || 'NEW'}-${String(idx + 1).padStart(3, '0')}`,
        tolerancia_min: Math.max(1, Number(parts[2] || 15) || 15),
      }
    })
    setCfgTotal(parsed.length)
    setCfgPoints(parsed)
    setBulkCsv('')
  }

  const guardarCircuito = async (ev: React.FormEvent) => {
    ev.preventDefault()
    setErr('')
    setMsg('')
    if (cfgTotal < 30 || cfgTotal > 200 || cfgPoints.length < 30 || cfgPoints.length > 200) {
      setErr('El circuito debe tener entre 30 y 200 puntos de control activos (actual: ' + cfgPoints.length + ').')
      return
    }
    setGuardando(true)
    try {
      const url = editCircId > 0 ? `/api/v1/rondines/circuitos/${editCircId}` : '/api/v1/rondines/circuitos'
      const method = editCircId > 0 ? 'PATCH' : 'POST'
      const r = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planta_id: Number(cfgPlantaId),
          nombre: cfgNombre.trim(),
          total_checkpoints: cfgPoints.length,
          activo: cfgActivo ? 1 : 0,
          checkpoints: cfgPoints,
        }),
      })
      const d = await r.json()
      if (!r.ok || d.status !== 'ok') throw new Error(d.message || 'No se pudo guardar el circuito')
      setMsg(`Circuito "${cfgNombre.trim()}" guardado con ${d.total_checkpoints} puntos.`)
      await cargar()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error guardando circuito')
    } finally {
      setGuardando(false)
    }
  }

  const imprimirEtiquetasQr = async (c?: Circuito) => {
    const target = c || circuitos.find((x) => String(x.id) === circuitoId)
    if (!target) return
    setImprimiendoQr(true)
    try {
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' })
      const pts = target.checkpoints || []
      const cols = 2
      const rowsPerPage = 4
      const perPage = cols * rowsPerPage
      const cardW = 92
      const cardH = 58
      const startX = 12
      const startY = 12
      const gapX = 8
      const gapY = 6

      for (let idx = 0; idx < pts.length; idx++) {
        if (idx > 0 && idx % perPage === 0) doc.addPage()
        const slot = idx % perPage
        const col = slot % cols
        const row = Math.floor(slot / cols)
        const x = startX + col * (cardW + gapX)
        const y = startY + row * (cardH + gapY)
        const p = pts[idx]

        doc.setDrawColor(10, 22, 43)
        doc.setLineWidth(0.5)
        doc.roundedRect(x, y, cardW, cardH, 2, 2, 'S')

        doc.setFillColor(10, 22, 43)
        doc.rect(x, y, cardW, 12, 'F')
        doc.setTextColor(255, 255, 255)
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(8.5)
        doc.text('CEPS PASO DEL NORTE · RONDINES', x + 3, y + 5.2)
        doc.setTextColor(212, 175, 55)
        doc.setFontSize(7.5)
        doc.text((target.planta_nombre || '').slice(0, 38), x + 3, y + 9.8)

        const qrUrl = await QRCode.toDataURL(p.codigo_qr_nfc, { width: 180, margin: 1 })
        doc.addImage(qrUrl, 'PNG', x + 3, y + 15, 34, 34)

        doc.setTextColor(10, 22, 43)
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(12)
        doc.text(`PUNTO #${p.orden}`, x + 40, y + 22)
        doc.setFontSize(9.5)
        const nomLines = doc.splitTextToSize(p.nombre_punto || '', 48)
        doc.text(nomLines.slice(0, 2), x + 40, y + 28)

        doc.setFont('helvetica', 'normal')
        doc.setFontSize(7.5)
        doc.setTextColor(71, 85, 105)
        doc.text((target.nombre || '').slice(0, 32), x + 40, y + 40)
        doc.setFont('courier', 'bold')
        doc.setFontSize(8)
        doc.text(p.codigo_qr_nfc, x + 40, y + 46)
      }
      doc.save(`CEPS_Etiquetas_QR_${(target.planta_nombre || 'Circuito').replace(/\s+/g, '_')}.pdf`)
    } finally {
      setImprimiendoQr(false)
    }
  }

  const cargar = useCallback(async () => {
    try {
      const [rc, rr] = await Promise.all([
        apiFetch('/api/v1/rondines/circuitos').then((r) => r.json()),
        apiFetch('/api/v1/rondines/recorridos').then((r) => r.json()),
      ])
      if (rc.status === 'ok') {
        setCircuitos(rc.data || [])
        cacheCircuitos(rc.data || [])
        if (!circuitoId && rc.data?.length) setCircuitoId(String(rc.data[0].id))
      }
      if (rr.status === 'ok') setRecorridos(rr.data || [])
    } catch {
      const cached = getCachedCircuitos()
      if (cached) {
        setCircuitos(cached)
        if (!circuitoId && cached.length) setCircuitoId(String(cached[0].id))
      }
    }
  }, [circuitoId])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const iniciar = async () => {
    if (guardando) return
    setGuardando(true)
    setErr('')
    setMsg('')
    try {
    const r = await apiFetch('/api/v1/rondines/recorridos/iniciar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ circuito_id: Number(circuitoId), supervisor_nombre: supervisor }),
    })
    const d = await r.json()
    if (d.status === 'ok') {
      setRecorridoActivo({ id: d.id, completados: 0, totales: d.puntos_totales })
      setMsg(`Rondín #${d.id} iniciado (${d.puntos_totales} checkpoints).`)
      await cargar()
    } else setErr(d.message)
    } finally { setGuardando(false) }
  }

  const getGpsQuick = (): Promise<{ lat: number; lng: number } | null> =>
    new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null)
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 3000 },
      )
    })

  const enviarLectura = async (codigo: string, metodo: 'QR' | 'NFC' | 'MANUAL', motivo = '') => {
    if (!recorridoActivo || !codigo.trim() || guardando) return
    if (metodo === 'MANUAL' && !motivo.trim()) {
      setErr('El motivo es obligatorio para captura manual.')
      return
    }
    setGuardando(true)
    setErr('')
    try {
      const gps = await getGpsQuick()
      const payload = {
        recorrido_id: recorridoActivo.id,
        codigo_qr_nfc: codigo.trim(),
        metodo,
        motivo_manual: motivo.trim() || undefined,
        latitud: gps?.lat ?? null,
        longitud: gps?.lng ?? null,
      }
      if (!navigator.onLine) {
        enqueueOffline('RONDIN_ESCANEAR', payload)
        setCodigoScan('')
        setMotivoManual('')
        setNextOrden((n) => n + 1)
        setMsg('Sin conexión: checkpoint guardado localmente para sincronizar al recuperar señal.')
        return
      }
      let r: Response
      try {
        r = await apiFetch('/api/v1/rondines/recorridos/escanear', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
      } catch {
        enqueueOffline('RONDIN_ESCANEAR', payload)
        setCodigoScan('')
        setMotivoManual('')
        setMsg('Sin conexión: checkpoint guardado localmente para sincronizar al recuperar señal.')
        return
      }
      const d = await r.json()
      if (d.status === 'ok') {
        setRecorridoActivo({ id: recorridoActivo.id, completados: d.puntos_completados, totales: d.puntos_totales })
        setNextOrden((Number(d.orden_leido || nextOrden) + 1))
        const alerta = d.fuera_secuencia ? ' [ALERTA: fuera de secuencia]' : ''
        setMsg(`Checkpoint #${d.orden_leido || ''} (${d.nombre_punto || ''}) por ${metodo} · ${d.tramo_minutos ?? 0} min · ${d.puntos_completados}/${d.puntos_totales} (${d.semaforo})${alerta}`)
        setCodigoScan('')
        setMotivoManual('')
        await cargar()
      } else {
        setErr(d.message || 'Error validando checkpoint')
      }
    } finally {
      setGuardando(false)
    }
  }

  const escanear = () => enviarLectura(codigoScan, 'MANUAL', motivoManual)

  useEffect(() => {
    return () => {
      ronCamCancelledRef.current = true
      void stopSafeQrScanner(qrCamRef.current)
      qrCamRef.current = null
    }
  }, [])

  const toggleCamaraRondin = async () => {
    if (scanCamOpen) {
      ronCamCancelledRef.current = true
      await stopSafeQrScanner(qrCamRef.current)
      qrCamRef.current = null
      setScanCamOpen(false)
      setMsg('')
      return
    }
    ronCamCancelledRef.current = false
    setScanCamOpen(true)
    setErr('')
    setMsg('Activando cámara...')
    setTimeout(async () => {
      if (ronCamCancelledRef.current) return
      try {
        const { qr } = await startSafeQrScanner(
          'ceps-rondin-qr-cam',
          (decoded) => {
            void stopSafeQrScanner(qr).then(() => {
              qrCamRef.current = null
              setScanCamOpen(false)
            })
            void enviarLectura(decoded, 'QR')
          },
          { isCancelled: () => ronCamCancelledRef.current },
        )
        qrCamRef.current = qr
        setMsg('')
      } catch (e) {
        setScanCamOpen(false)
        setMsg('')
        if (String((e as any)?.message || '') !== 'CANCELLED') {
          setErr(formatCameraErrorMessage(e))
        }
      }
    }, 100)
  }

  const leerTagNfc = async () => {
    setErr('')
    if (!('NDEFReader' in window)) {
      setErr('Este dispositivo o navegador no soporta lectura NFC directa; usa "Escanear QR con Cámara".')
      return
    }
    try {
      const ndef = new (window as any).NDEFReader()
      await ndef.scan()
      setMsg('Acerca el teléfono al tag NFC del apostamiento...')
      ndef.onreading = (ev: any) => {
        let code = ev.serialNumber || ''
        for (const rec of ev.message?.records || []) {
          if (rec.recordType === 'text') {
            code = new TextDecoder().decode(rec.data)
            break
          }
        }
        if (code) void enviarLectura(code, 'NFC')
      }
    } catch {
      setErr('No se pudo activar el lector NFC; verifica permisos o usa la cámara QR.')
    }
  }

  const finalizar = async (id: number) => {
    if (guardando) return
    setGuardando(true)
    setErr('')
    try {
      const r = await apiFetch('/api/v1/rondines/recorridos/finalizar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recorrido_id: id }),
      })
      const d = await r.json()
      if (!r.ok || d.status !== 'ok') {
        setErr(d.message || 'No se pudo finalizar el recorrido')
        return
      }
      setRecorridoActivo(null)
      setNextOrden(1)
      setMsg(`Rondín #${id} finalizado — Semáforo: ${d.semaforo} (${d.duracion_minutos} min)`)
      await cargar()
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
    const lista = recorridosFiltrados
    const tot = lista.length || 1
    const vCount = lista.filter((r) => r.semaforo === 'VERDE').length
    const aCount = lista.filter((r) => r.semaforo === 'AMARILLO').length
    const rCount = lista.filter((r) => r.semaforo === 'ROJO').length
    const omitidosTot = lista.reduce((acc, r) => acc + Math.max(0, r.puntos_totales - r.puntos_completados), 0)

    const addHeader = () =>
      drawCepsLetterhead(doc, logo, {
        title: 'REPORTE EJECUTIVO DE RONDINES Y PATRULLAJE',
        subtitle: 'Control Perimetral QR / NFC y Semaforización',
        rightLines: [
          `Recorridos: ${lista.length}`,
          `Rango: ${fltFechaIni || 'Inicio'} a ${fltFechaFin || 'Hoy'}`,
          `Emitido: ${formatJuarezTimestamp()}`,
        ],
      })

    let y = addHeader()
    doc.setFillColor(241, 245, 249)
    doc.roundedRect(10, y, 259, 12, 1.5, 1.5, 'F')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.5)
    doc.setTextColor(10, 22, 43)
    doc.text(
      `RESUMEN: ${lista.length} recorridos  |  VERDE: ${Math.round((vCount * 100) / tot)}% (${vCount})  |  AMARILLO: ${Math.round((aCount * 100) / tot)}% (${aCount})  |  ROJO: ${Math.round((rCount * 100) / tot)}% (${rCount})  |  Omitidos: ${omitidosTot}`,
      14,
      y + 7.5
    )
    y += 16

    const cols = [
      { header: 'Inicio', width: 32 },
      { header: 'Planta', width: 38 },
      { header: 'Circuito', width: 52 },
      { header: 'Responsable', width: 42 },
      { header: 'Pts', width: 18, align: 'center' as const },
      { header: 'Omit.', width: 14, align: 'center' as const },
      { header: 'Dur.', width: 16, align: 'center' as const },
      { header: 'Tramos / Retr.', width: 25, align: 'center' as const },
      { header: 'Semáforo', width: 22, align: 'center' as const },
    ]
    const rows = lista.map((r) => [
      r.fecha_inicio.slice(0, 16),
      r.planta_nombre || '-',
      r.circuito_nombre,
      r.supervisor_nombre,
      `${r.puntos_completados}/${r.puntos_totales}`,
      String(Math.max(0, r.puntos_totales - r.puntos_completados)),
      `${r.duracion_minutos}m`,
      `${r.retrasos_count ?? 0} ret / ${r.saltos_count ?? 0} sal`,
      r.semaforo,
    ])
    y = drawAlignedTable(doc, y, cols, rows, addHeader)
    drawSignatureBlock(doc, y, addHeader)
    addPageFooters(doc)
    doc.save(`CEPS_Rondines_${getJuarezDateStr()}.pdf`)
  }

  const pct = recorridoActivo ? Math.round((recorridoActivo.completados / Math.max(1, recorridoActivo.totales)) * 100) : 0

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-white/10 bg-zinc-900/70 backdrop-blur-md p-4 sm:p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <span className="text-[11px] font-mono uppercase tracking-widest text-[#D4AF37]">Patrullaje Secuencial</span>
            <h2 className="text-lg sm:text-xl font-extrabold text-white">Control de Rondines (30–200 Checkpoints)</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={descargandoXlsx}
              onClick={() => void descargarExcelRondines()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25 text-xs font-bold cursor-pointer disabled:opacity-40"
            >
              <FileSpreadsheet className="w-4 h-4" /> {descargandoXlsx ? 'Exportando...' : 'Exportar Excel Cliente (.xlsx)'}
            </button>
            <button
              type="button"
              disabled={imprimiendoQr || circuitos.length === 0}
              onClick={() => void imprimirEtiquetasQr()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-300 text-xs font-bold cursor-pointer disabled:opacity-40"
            >
              <Printer className="w-4 h-4" /> {imprimiendoQr ? 'Generando PDF...' : 'Imprimir Etiquetas QR'}
            </button>
            <button
              type="button"
              onClick={() => void exportarPdf()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-orange-500/15 border border-orange-500/30 text-orange-300 hover:bg-orange-500/25 text-xs font-bold transition cursor-pointer"
            >
              <FileText className="w-4 h-4" /> Reporte Ejecutivo PDF
            </button>
            {canConfig && (
              <button
                type="button"
                onClick={() => {
                  const next = vista === 'campo' ? 'config' : 'campo'
                  setVista(next)
                  if (next === 'config' && !editCircId && circuitos[0]) {
                    cargarCircuitoEnEditor(circuitos[0])
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#D4AF37]/20 hover:bg-[#D4AF37] text-[#111315]/30 border border-[#D4AF37]/40 text-[#E5C158] text-xs font-bold cursor-pointer"
              >
                <Settings className="w-4 h-4" /> {vista === 'campo' ? 'Configurar Circuitos y Etiquetas QR' : 'Volver a Patrullaje'}
              </button>
            )}
          </div>
        </div>

        {vista === 'config' && canConfig ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {circuitos.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => cargarCircuitoEnEditor(c)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                      editCircId === c.id ? 'bg-[#D4AF37] text-[#111315] text-white border-[#D4AF37]' : 'bg-zinc-950/60 text-zinc-300 border-white/10'
                    }`}
                  >
                    {c.planta_nombre} · {c.nombre} ({c.total_checkpoints})
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={abrirNuevoCircuito}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Nuevo Circuito
              </button>
            </div>

            <form onSubmit={(e) => void guardarCircuito(e)} className="space-y-4 rounded-xl border border-white/10 bg-zinc-950/60 p-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-zinc-300 mb-1">Planta Real *</label>
                  <select value={cfgPlantaId} onChange={(e) => setCfgPlantaId(e.target.value)} className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-white">
                    {plantas.map((p) => (
                      <option key={p.id} value={p.id}>{p.nombre}</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold text-zinc-300 mb-1">Nombre del Circuito *</label>
                  <input type="text" required value={cfgNombre} onChange={(e) => setCfgNombre(e.target.value)} placeholder="Ej. Circuito Perimetral Turno Nocturno" className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-white" />
                </div>
                <div>
                  <label className="block font-bold text-zinc-300 mb-1">Puntos (30 a 200) *</label>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      value={cfgTotal}
                      onChange={(e) => {
                        const val = Number(e.target.value)
                        setCfgTotal(val)
                        if (val >= 1 && val <= 250) generarPuntosBase(val, editCircId)
                      }}
                      className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-white font-mono"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end text-xs">
                <div className="flex-1">
                  <label className="block font-bold text-zinc-400 mb-1">Carga rápida CSV (Nombre, Código QR, Tolerancia min — una línea por punto)</label>
                  <textarea rows={2} value={bulkCsv} onChange={(e) => setBulkCsv(e.target.value)} placeholder="Caseta Principal, CEPS-CHK-01, 10&#10;Bodega Norte, CEPS-CHK-02, 15" className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-white font-mono" />
                </div>
                <button type="button" onClick={aplicarListaCsv} className="px-3 py-2 rounded-xl bg-zinc-800 hover:bg-slate-700 text-zinc-200 font-bold cursor-pointer">
                  Aplicar Lista ({cfgPoints.length} pts)
                </button>
              </div>

              <div className="max-h-72 overflow-y-auto rounded-xl border border-white/10">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-zinc-900 text-zinc-400 sticky top-0">
                    <tr>
                      <th className="py-2 px-2">Orden</th>
                      <th className="py-2 px-2">Nombre del Punto / Apostamiento</th>
                      <th className="py-2 px-2">Código QR / NFC</th>
                      <th className="py-2 px-2">Tolerancia (min)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cfgPoints.map((pt, i) => (
                      <tr key={i} className="border-t border-white/5">
                        <td className="py-1.5 px-2 font-mono text-[#D4AF37]">{pt.orden}</td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={pt.nombre_punto}
                            onChange={(e) => {
                              const copy = [...cfgPoints]
                              copy[i] = { ...copy[i], nombre_punto: e.target.value }
                              setCfgPoints(copy)
                            }}
                            className="w-full rounded-lg border border-white/10 bg-zinc-900 px-2 py-1 text-white"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={pt.codigo_qr_nfc}
                            onChange={(e) => {
                              const copy = [...cfgPoints]
                              copy[i] = { ...copy[i], codigo_qr_nfc: e.target.value }
                              setCfgPoints(copy)
                            }}
                            className="w-full rounded-lg border border-white/10 bg-zinc-900 px-2 py-1 text-white font-mono"
                          />
                        </td>
                        <td className="py-1.5 px-2 w-24">
                          <input
                            type="number"
                            min={1}
                            value={pt.tolerancia_min}
                            onChange={(e) => {
                              const copy = [...cfgPoints]
                              copy[i] = { ...copy[i], tolerancia_min: Math.max(1, Number(e.target.value) || 15) }
                              setCfgPoints(copy)
                            }}
                            className="w-full rounded-lg border border-white/10 bg-zinc-900 px-2 py-1 text-white font-mono"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-zinc-300 font-bold cursor-pointer">
                  <input type="checkbox" checked={cfgActivo} onChange={(e) => setCfgActivo(e.target.checked)} className="h-4 w-4" />
                  <span>Circuito Activo</span>
                </label>
                <div className="flex gap-2">
                  {editCircId > 0 && (
                    <button
                      type="button"
                      disabled={imprimiendoQr}
                      onClick={() => void imprimirEtiquetasQr({ id: editCircId, nombre: cfgNombre, planta_nombre: plantas.find((p) => String(p.id) === cfgPlantaId)?.nombre || '', total_checkpoints: cfgPoints.length, checkpoints: cfgPoints })}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-300 text-xs font-bold cursor-pointer"
                    >
                      <Printer className="w-4 h-4" /> Imprimir Etiquetas QR ({cfgPoints.length})
                    </button>
                  )}
                  <button type="submit" disabled={guardando} className="px-5 py-2 rounded-xl bg-[#D4AF37] text-[#111315] hover:bg-[#E5C158] text-white text-xs font-extrabold cursor-pointer">
                    {guardando ? 'Guardando...' : 'Guardar Circuito'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        ) : (<>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
          <div>
            <label className="block text-xs font-semibold text-zinc-400 mb-1.5">Circuito de Planta</label>
            <select
              value={circuitoId}
              onChange={(e) => setCircuitoId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-zinc-950/70 border border-white/10 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-500/50"
            >
              {circuitos.map((c) => (
                <option key={c.id} value={c.id}>{`${c.nombre} (${c.total_checkpoints} pts)`}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-zinc-400 mb-1.5">Patrullero / Responsable</label>
            <select
              value={supervisor}
              onChange={(e) => setSupervisor(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-zinc-950/70 border border-white/10 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-500/50"
            >
              {userName && <option value={userName}>{userName} (Sesión actual)</option>}
              {empleados.map((em) => (
                <option key={em.id} value={em.nombre_completo}>{em.nombre_completo} ({em.numero_empleado})</option>
              ))}
            </select>
          </div>
          {!readOnly && (
          <div className="flex items-end">
            <button
              disabled={guardando}
              onClick={() => void iniciar()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#D4AF37] text-[#111315] hover:bg-[#E5C158] disabled:opacity-50 text-white text-sm font-extrabold shadow-lg shadow-[#D4AF37]/20 transition"
            >
              <Play className="w-4 h-4" /> {guardando ? 'Guardando...' : 'Iniciar Recorrido'}
            </button>
          </div>
          )}
        </div>

        {/* Live Patrol HUD */}
        {recorridoActivo && (() => {
          const circAct = circuitos.find((c) => String(c.id) === circuitoId)
          const nextPt = circAct?.checkpoints?.find((p) => Number(p.orden) === nextOrden) || circAct?.checkpoints?.[0]
          return (
          <div className="p-4 rounded-xl bg-zinc-950/80 border border-[#D4AF37]/30 space-y-3 mb-3">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-[#D4AF37]">Recorrido Activo #{recorridoActivo.id}</span>
              <span className="font-mono text-white">{recorridoActivo.completados} / {recorridoActivo.totales} ({pct}%)</span>
            </div>
            <div className="h-2.5 rounded-full bg-zinc-800 overflow-hidden">
              <div className="h-full bg-emerald-400 transition-all duration-300" style={{ width: `${pct}%` }} />
            </div>
            {nextPt && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs">
                <span className="text-emerald-300 font-bold">Siguiente Punto Esperado: </span>
                <span className="text-white font-extrabold">#{nextPt.orden} — {nextPt.nombre_punto}</span>
                <span className="text-zinc-400 ml-2">(Tolerancia: {nextPt.tolerancia_min || 15} min)</span>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                disabled={guardando}
                onClick={() => void toggleCamaraRondin()}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#D4AF37] text-[#111315] hover:bg-[#E5C158] disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
              >
                <Camera className="w-4 h-4" /> {scanCamOpen ? 'Detener Cámara' : 'Escanear QR con Cámara'}
              </button>
              <button
                type="button"
                disabled={guardando}
                onClick={() => void leerTagNfc()}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-indigo-500/25 hover:bg-indigo-500/35 border border-indigo-400/40 disabled:opacity-50 text-indigo-200 text-xs font-extrabold cursor-pointer"
              >
                <Smartphone className="w-4 h-4" /> Acercar Tag NFC
              </button>
              <button
                type="button"
                disabled={guardando}
                onClick={() => void finalizar(recorridoActivo.id)}
                className="px-4 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-white text-xs font-extrabold transition cursor-pointer"
              >
                {guardando ? 'Guardando...' : 'Finalizar Recorrido'}
              </button>
            </div>
            {scanCamOpen && <div id="ceps-rondin-qr-cam" className="max-w-xs mx-auto rounded-xl overflow-hidden border border-[#D4AF37]/40" />}
            <div>
              <button type="button" onClick={() => setManualOpen((v) => !v)} className="text-[11px] font-bold text-zinc-400 hover:text-white underline cursor-pointer">
                {manualOpen ? 'Ocultar captura manual de excepción' : 'Captura manual de excepción (requiere motivo)'}
              </button>
              {manualOpen && (
                <div className="mt-2 flex flex-col sm:flex-row gap-2">
                  <input
                    value={codigoScan}
                    onChange={(e) => setCodigoScan(e.target.value)}
                    placeholder="Código QR/NFC"
                    className="flex-1 px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white"
                  />
                  <input
                    value={motivoManual}
                    onChange={(e) => setMotivoManual(e.target.value)}
                    placeholder="Motivo obligatorio (ej. etiqueta dañada)"
                    className="flex-1 px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white"
                  />
                  <button
                    type="button"
                    disabled={guardando}
                    onClick={() => void escanear()}
                    className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
                  >
                    {guardando ? 'Guardando...' : 'Validar Manual'}
                  </button>
                </div>
              )}
            </div>
          </div>
          )
        })()}

        </>
        )}

        {msg && <div className="mt-2 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold">{msg}</div>}
        {err && <div className="mt-2 px-3 py-2 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-bold">{err}</div>}
      </section>

      <section className="rounded-2xl border border-white/10 bg-zinc-900/70 backdrop-blur-md p-4 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-extrabold text-white">Semaforización de Recorridos ({recorridosFiltrados.length})</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 mb-4 text-xs">
          <select value={fltPlantaId} onChange={(e) => { setFltPlantaId(e.target.value); setRecPagina(1) }} className="rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-white">
            <option value="TODAS">Todas las plantas</option>
            {plantas.map((p) => (<option key={p.id} value={p.id}>{p.nombre}</option>))}
          </select>
          <select value={fltTurno} onChange={(e) => { setFltTurno(e.target.value); setRecPagina(1) }} className="rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-white">
            <option value="TODOS">Todos los turnos</option>
            <option value="MATUTINO">MATUTINO</option>
            <option value="NOCTURNO">NOCTURNO</option>
          </select>
          <select value={fltSemaforo} onChange={(e) => { setFltSemaforo(e.target.value); setRecPagina(1) }} className="rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-white">
            <option value="TODOS">Todos los semáforos</option>
            <option value="VERDE">VERDE</option>
            <option value="AMARILLO">AMARILLO</option>
            <option value="ROJO">ROJO</option>
          </select>
          <input type="date" value={fltFechaIni} onChange={(e) => { setFltFechaIni(e.target.value); setRecPagina(1) }} className="rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-white" />
          <input type="date" value={fltFechaFin} onChange={(e) => { setFltFechaFin(e.target.value); setRecPagina(1) }} className="rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-white" />
        </div>
        <div className="grid grid-cols-1 gap-2.5 md:hidden">
          {recorridosPaginados.map((r) => (
            <div key={r.id} className="p-3.5 rounded-xl bg-zinc-950/70 border border-white/10 space-y-1">
              <div className="flex justify-between items-center">
                <span className="font-bold text-sm text-white">{r.circuito_nombre}</span>
                <span className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${r.semaforo === 'VERDE' ? 'bg-emerald-500/15 text-emerald-400' : r.semaforo === 'AMARILLO' ? 'bg-amber-500/20 text-amber-300' : r.semaforo === 'ROJO' ? 'bg-red-500/15 text-red-400' : 'bg-[#D4AF37]/15 text-[#E5C158]'}`}>
                  {r.semaforo}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs text-zinc-400"><span>{r.supervisor_nombre} · {r.puntos_completados}/{r.puntos_totales} pts · {r.duracion_minutos} min</span><button type="button" onClick={() => setDetalleRec(r)} className="text-[#D4AF37] font-bold inline-flex items-center gap-1"><Eye className="w-3.5 h-3.5" /> Detalle</button></div>
            </div>
          ))}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/10 text-zinc-400">
                <th className="py-2.5 px-3">Inicio</th>
                <th className="py-2.5 px-3">Circuito</th>
                <th className="py-2.5 px-3">Responsable</th>
                <th className="py-2.5 px-3">Checkpoints</th>
                <th className="py-2.5 px-3">Duración</th>
                <th className="py-2.5 px-3">Semáforo</th>
                <th className="py-2.5 px-3">Detalle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {recorridosPaginados.map((r) => (
                <tr key={r.id} className="hover:bg-white/[0.02]">
                  <td className="py-2.5 px-3 font-mono text-zinc-300">{r.fecha_inicio}</td>
                  <td className="py-2.5 px-3 font-semibold text-white">{r.circuito_nombre}</td>
                  <td className="py-2.5 px-3 text-zinc-300">{r.supervisor_nombre}</td>
                  <td className="py-2.5 px-3 font-mono">{r.puntos_completados} / {r.puntos_totales}</td>
                  <td className="py-2.5 px-3">{r.duracion_minutos} min</td>
                  <td className="py-2.5 px-3">
                    <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-extrabold ${r.semaforo === 'VERDE' ? 'bg-emerald-500/15 text-emerald-400' : r.semaforo === 'AMARILLO' ? 'bg-amber-500/20 text-amber-300' : r.semaforo === 'ROJO' ? 'bg-red-500/15 text-red-400' : 'bg-[#D4AF37]/15 text-[#E5C158]'}`}>
                      {r.semaforo === 'VERDE' && <CheckCircle2 className="w-3.5 h-3.5" />}
                      {r.semaforo === 'ROJO' && <AlertTriangle className="w-3.5 h-3.5" />}
                      {r.semaforo}
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <button
                      type="button"
                      onClick={() => setDetalleRec(r)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#D4AF37]/30 bg-[#D4AF37]/10 hover:bg-[#D4AF37]/20 text-[#E5C158] font-bold text-xs cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" /> Ver Detalle
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 pt-3 border-t border-white/10 flex items-center justify-between text-xs text-zinc-400">
          <span>
            Mostrando <strong className="text-white">{recorridosFiltrados.length === 0 ? 0 : recInicio + 1}–{Math.min(recInicio + REC_POR_PAGINA, recorridosFiltrados.length)}</strong> de <strong className="text-white">{recorridosFiltrados.length}</strong> recorridos
          </span>
          {recTotalPaginas > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={recPaginaActual <= 1}
                onClick={() => setRecPagina((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded-lg border border-white/10 bg-zinc-950 text-zinc-300 hover:text-white disabled:opacity-40 cursor-pointer"
              >
                ‹ Anterior
              </button>
              <span className="px-2 font-mono text-white">{recPaginaActual} / {recTotalPaginas}</span>
              <button
                type="button"
                disabled={recPaginaActual >= recTotalPaginas}
                onClick={() => setRecPagina((p) => Math.min(recTotalPaginas, p + 1))}
                className="px-2.5 py-1 rounded-lg border border-white/10 bg-zinc-950 text-zinc-300 hover:text-white disabled:opacity-40 cursor-pointer"
              >
                Siguiente ›
              </button>
            </div>
          )}
        </div>
      </section>

      {detalleRec && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl border border-white/15 bg-[#181A1F] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-mono text-[#D4AF37]">Recorrido #{detalleRec.id} · {detalleRec.semaforo}</div>
                <h3 className="text-base font-extrabold text-white">{detalleRec.circuito_nombre}</h3>
              </div>
              <button type="button" onClick={() => setDetalleRec(null)} className="text-zinc-400 hover:text-white"><X className="w-5 h-5" /></button>
            </div>
            <div className="text-xs text-zinc-300">
              Escaneados: <strong>{detalleRec.lecturas?.length ?? detalleRec.puntos_completados}</strong> · Omitidos: <strong>{detalleRec.puntos_omitidos?.length ?? 0}</strong>
            </div>
            {detalleRec.lecturas && detalleRec.lecturas.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-emerald-300">Puntos Escaneados y Tiempos por Tramo</div>
                {detalleRec.lecturas.map((l) => (
                  <div key={l.id} className="rounded-lg border border-white/10 bg-zinc-900/80 px-3 py-2 text-xs flex justify-between gap-2">
                    <span className="text-white">#{l.orden} {l.nombre_punto} <span className="text-[#D4AF37] font-mono">({l.metodo})</span>{l.fuera_secuencia ? ' [Fuera de secuencia]' : ''}</span>
                    <span className="text-zinc-400 font-mono">{l.tramo_minutos} min · {l.leido_en.slice(11, 16)}</span>
                  </div>
                ))}
              </div>
            )}
            {detalleRec.puntos_omitidos && detalleRec.puntos_omitidos.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-rose-300">Puntos Omitidos ({detalleRec.puntos_omitidos.length})</div>
                <div className="flex flex-wrap gap-1.5">
                  {detalleRec.puntos_omitidos.map((p) => (
                    <span key={p.id} className="px-2 py-1 rounded bg-rose-500/15 text-rose-200 text-[11px]">#{p.orden} {p.nombre_punto}</span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
