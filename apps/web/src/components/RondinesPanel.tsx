import { cacheCircuitos, enqueueOffline, getCachedCircuitos } from '../lib/offlineQueue'
import { useCallback, useEffect, useState } from 'react'
import { Play, QrCode, CheckCircle2, AlertTriangle, FileText } from 'lucide-react'
import { apiFetch } from '../lib/api'

interface Circuito {
  id: number
  nombre: string
  planta_nombre: string
  total_checkpoints: number
  checkpoints: Array<{ id: number; orden: number; codigo_qr_nfc: string; nombre_punto: string }>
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

export function RondinesPanel({ readOnly = false }: { readOnly?: boolean }) {
  const [circuitos, setCircuitos] = useState<Circuito[]>([])
  const [recorridos, setRecorridos] = useState<Recorrido[]>([])
  const [circuitoId, setCircuitoId] = useState('')
  const [supervisor, setSupervisor] = useState('Supervisor en Turno')
  const [recorridoActivo, setRecorridoActivo] = useState<{ id: number; completados: number; totales: number } | null>(null)
  const [codigoScan, setCodigoScan] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [guardando, setGuardando] = useState(false)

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
          <button
            onClick={() => void exportarPdf()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-orange-500/15 border border-orange-500/30 text-orange-300 hover:bg-orange-500/25 text-xs font-bold transition self-start"
          >
            <FileText className="w-4 h-4" /> Reporte Ejecutivo PDF
          </button>
        </div>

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
