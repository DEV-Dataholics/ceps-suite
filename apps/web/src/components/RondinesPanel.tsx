import { cacheCircuitos, enqueueOffline, getCachedCircuitos } from '../lib/offlineQueue'
import { useCallback, useEffect, useState } from 'react'
import { Play, QrCode, CheckCircle2, AlertTriangle, FileText, Settings, Printer, Plus } from 'lucide-react'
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
  semaforo: 'VERDE' | 'ROJO' | 'EN_CURSO'
  puntos_completados: number
  puntos_totales: number
  duracion_minutos: number
}

export function RondinesPanel({ readOnly = false, plantas = [], perfil = 'SUPERVISOR' }: { readOnly?: boolean; plantas?: Array<{ id: number; codigo_planta: string; nombre: string }>; perfil?: string }) {
  const [circuitos, setCircuitos] = useState<Circuito[]>([])
  const [recorridos, setRecorridos] = useState<Recorrido[]>([])
  const [circuitoId, setCircuitoId] = useState('')
  const [supervisor, setSupervisor] = useState('Supervisor en Turno')
  const [recorridoActivo, setRecorridoActivo] = useState<{ id: number; completados: number; totales: number } | null>(null)
  const [codigoScan, setCodigoScan] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [guardando, setGuardando] = useState(false)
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

  const escanear = async () => {
    if (!recorridoActivo || !codigoScan.trim()) return
    setErr('')
    const payload = { recorrido_id: recorridoActivo.id, codigo_qr_nfc: codigoScan.trim(), metodo: 'QR' }
    if (!navigator.onLine) {
      enqueueOffline('RONDIN_ESCANEAR', payload)
      setCodigoScan('')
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
      setMsg('Sin conexión: checkpoint guardado localmente para sincronizar al recuperar señal.')
      return
    }
    const d = await r.json()
    if (d.status === 'ok') {
      setRecorridoActivo({ id: recorridoActivo.id, completados: d.puntos_completados, totales: d.puntos_totales })
      setMsg(`Checkpoint leído: ${d.puntos_completados}/${d.puntos_totales} (${d.semaforo})`)
      setCodigoScan('')
      await cargar()
    } else setErr(d.message)
  }

  const finalizar = async (id: number) => {
    const r = await apiFetch('/api/v1/rondines/recorridos/finalizar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recorrido_id: id }),
    })
    const d = await r.json()
    if (d.status === 'ok') {
      setRecorridoActivo(null)
      setMsg(`Rondín #${id} finalizado — Semáforo: ${d.semaforo} (${d.duracion_minutos} min)`)
      await cargar()
    }
  }

  const exportarPdf = async () => {
    const { jsPDF } = await import('jspdf')
    const doc = new jsPDF()
    doc.setFontSize(14)
    doc.text('CEPS Suite — Reporte Ejecutivo de Rondines', 14, 15)
    doc.setFontSize(9)
    let y = 25
    for (const r of recorridos.slice(0, 30)) {
      doc.text(`${r.fecha_inicio} | ${r.circuito_nombre} | ${r.puntos_completados}/${r.puntos_totales} | ${r.semaforo} | ${r.duracion_minutos}m`, 14, y)
      y += 6
    }
    doc.save(`CEPS_Rondines_${new Date().toISOString().slice(0, 10)}.pdf`)
  }

  const pct = recorridoActivo ? Math.round((recorridoActivo.completados / Math.max(1, recorridoActivo.totales)) * 100) : 0

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-white/10 bg-slate-900/70 backdrop-blur-md p-4 sm:p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <span className="text-[11px] font-mono uppercase tracking-widest text-sky-400">[MOD-02] Patrullaje Secuencial</span>
            <h2 className="text-lg sm:text-xl font-extrabold text-white">Control de Rondines (30–200 Checkpoints)</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={imprimiendoQr || circuitos.length === 0}
              onClick={() => void imprimirEtiquetasQr()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-300 text-xs font-bold cursor-pointer disabled:opacity-40"
            >
              <Printer className="w-4 h-4" /> {imprimiendoQr ? 'Generando PDF...' : 'Imprimir Etiquetas QR'}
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
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-300 text-xs font-bold cursor-pointer"
              >
                <Settings className="w-4 h-4" /> {vista === 'campo' ? 'Configurar Circuitos y Etiquetas QR' : 'Volver a Patrullaje'}
              </button>
            )}
          </div>
          <button
            onClick={() => void exportarPdf()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-orange-500/15 border border-orange-500/30 text-orange-300 hover:bg-orange-500/25 text-xs font-bold transition self-start"
          >
            <FileText className="w-4 h-4" /> Reporte Ejecutivo PDF
          </button>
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
                      editCircId === c.id ? 'bg-sky-500 text-white border-sky-400' : 'bg-slate-950/60 text-slate-300 border-white/10'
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

            <form onSubmit={(e) => void guardarCircuito(e)} className="space-y-4 rounded-xl border border-white/10 bg-slate-950/60 p-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Planta Real *</label>
                  <select value={cfgPlantaId} onChange={(e) => setCfgPlantaId(e.target.value)} className="w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-white">
                    {plantas.map((p) => (
                      <option key={p.id} value={p.id}>{p.nombre}</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-300 mb-1">Nombre del Circuito *</label>
                  <input type="text" required value={cfgNombre} onChange={(e) => setCfgNombre(e.target.value)} placeholder="Ej. Circuito Perimetral Turno Nocturno" className="w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-white" />
                </div>
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Puntos (30 a 200) *</label>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      value={cfgTotal}
                      onChange={(e) => {
                        const val = Number(e.target.value)
                        setCfgTotal(val)
                        if (val >= 1 && val <= 250) generarPuntosBase(val, editCircId)
                      }}
                      className="w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-white font-mono"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end text-xs">
                <div className="flex-1">
                  <label className="block font-bold text-slate-400 mb-1">Carga rápida CSV (Nombre, Código QR, Tolerancia min — una línea por punto)</label>
                  <textarea rows={2} value={bulkCsv} onChange={(e) => setBulkCsv(e.target.value)} placeholder="Caseta Principal, CEPS-CHK-01, 10&#10;Bodega Norte, CEPS-CHK-02, 15" className="w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-white font-mono" />
                </div>
                <button type="button" onClick={aplicarListaCsv} className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold cursor-pointer">
                  Aplicar Lista ({cfgPoints.length} pts)
                </button>
              </div>

              <div className="max-h-72 overflow-y-auto rounded-xl border border-white/10">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-900 text-slate-400 sticky top-0">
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
                        <td className="py-1.5 px-2 font-mono text-sky-400">{pt.orden}</td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={pt.nombre_punto}
                            onChange={(e) => {
                              const copy = [...cfgPoints]
                              copy[i] = { ...copy[i], nombre_punto: e.target.value }
                              setCfgPoints(copy)
                            }}
                            className="w-full rounded-lg border border-white/10 bg-slate-900 px-2 py-1 text-white"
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
                            className="w-full rounded-lg border border-white/10 bg-slate-900 px-2 py-1 text-white font-mono"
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
                            className="w-full rounded-lg border border-white/10 bg-slate-900 px-2 py-1 text-white font-mono"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-slate-300 font-bold cursor-pointer">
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
                  <button type="submit" disabled={guardando} className="px-5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-xs font-extrabold cursor-pointer">
                    {guardando ? 'Guardando...' : 'Guardar Circuito'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        ) : (<>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1.5">Circuito de Planta</label>
            <select
              value={circuitoId}
              onChange={(e) => setCircuitoId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-slate-950/70 border border-white/10 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-500/50"
            >
              {circuitos.map((c) => (
                <option key={c.id} value={c.id}>{`${c.nombre} (${c.total_checkpoints} pts)`}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1.5">Guardia / Supervisor</label>
            <input
              value={supervisor}
              onChange={(e) => setSupervisor(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-slate-950/70 border border-white/10 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-500/50"
            />
          </div>
          {!readOnly && (
          <div className="flex items-end">
            <button
              disabled={guardando}
              onClick={() => void iniciar()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-white text-sm font-extrabold shadow-lg shadow-sky-500/25 transition"
            >
              <Play className="w-4 h-4" /> {guardando ? 'Guardando...' : 'Iniciar Recorrido'}
            </button>
          </div>
          )}
        </div>

        {/* Live Patrol HUD */}
        {recorridoActivo && (
          <div className="p-4 rounded-xl bg-slate-950/80 border border-sky-500/30 space-y-3 mb-3">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-sky-400">Recorrido Activo #{recorridoActivo.id}</span>
              <span className="font-mono text-white">{recorridoActivo.completados} / {recorridoActivo.totales} ({pct}%)</span>
            </div>
            <div className="h-2.5 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full bg-emerald-400 transition-all duration-300" style={{ width: `${pct}%` }} />
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <QrCode className="w-4 h-4 text-sky-400 absolute left-3 top-3" />
                <input
                  value={codigoScan}
                  onChange={(e) => setCodigoScan(e.target.value)}
                  placeholder="Código QR/NFC (ej. CEPS-CHK-BRP1-01)"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-900 border border-white/10 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-500/50"
                />
              </div>
              <button onClick={() => void escanear()} className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-extrabold transition">
                Validar Punto
              </button>
              <button onClick={() => void finalizar(recorridoActivo.id)} className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-white text-xs font-extrabold transition">
                Finalizar
              </button>
            </div>
          </div>
        )}

        </>
        )}

        {msg && <div className="mt-2 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold">{msg}</div>}
        {err && <div className="mt-2 px-3 py-2 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-bold">{err}</div>}
      </section>

      <section className="rounded-2xl border border-white/10 bg-slate-900/70 backdrop-blur-md p-4 sm:p-6">
        <h3 className="text-sm font-extrabold text-white mb-3">Semaforización de Recorridos</h3>
        <div className="grid grid-cols-1 gap-2.5 md:hidden">
          {recorridos.map((r) => (
            <div key={r.id} className="p-3.5 rounded-xl bg-slate-950/70 border border-white/10 space-y-1">
              <div className="flex justify-between items-center">
                <span className="font-bold text-sm text-white">{r.circuito_nombre}</span>
                <span className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${r.semaforo === 'VERDE' ? 'bg-emerald-500/15 text-emerald-400' : r.semaforo === 'ROJO' ? 'bg-red-500/15 text-red-400' : 'bg-amber-500/15 text-amber-400'}`}>
                  {r.semaforo}
                </span>
              </div>
              <div className="text-xs text-slate-400">{r.supervisor_nombre} · {r.puntos_completados}/{r.puntos_totales} pts · {r.duracion_minutos} min</div>
            </div>
          ))}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/10 text-slate-400">
                <th className="py-2.5 px-3">Inicio</th>
                <th className="py-2.5 px-3">Circuito</th>
                <th className="py-2.5 px-3">Responsable</th>
                <th className="py-2.5 px-3">Checkpoints</th>
                <th className="py-2.5 px-3">Duración</th>
                <th className="py-2.5 px-3">Semáforo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {recorridos.map((r) => (
                <tr key={r.id} className="hover:bg-white/[0.02]">
                  <td className="py-2.5 px-3 font-mono text-slate-300">{r.fecha_inicio}</td>
                  <td className="py-2.5 px-3 font-semibold text-white">{r.circuito_nombre}</td>
                  <td className="py-2.5 px-3 text-slate-300">{r.supervisor_nombre}</td>
                  <td className="py-2.5 px-3 font-mono">{r.puntos_completados} / {r.puntos_totales}</td>
                  <td className="py-2.5 px-3">{r.duracion_minutos} min</td>
                  <td className="py-2.5 px-3">
                    <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-extrabold ${r.semaforo === 'VERDE' ? 'bg-emerald-500/15 text-emerald-400' : r.semaforo === 'ROJO' ? 'bg-red-500/15 text-red-400' : 'bg-amber-500/15 text-amber-400'}`}>
                      {r.semaforo === 'VERDE' && <CheckCircle2 className="w-3.5 h-3.5" />}
                      {r.semaforo === 'ROJO' && <AlertTriangle className="w-3.5 h-3.5" />}
                      {r.semaforo}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
