import { useCallback, useEffect, useState } from 'react'
import { Play, QrCode, CheckCircle2, AlertTriangle, FileText } from 'lucide-react'
import { jsPDF } from 'jspdf'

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

export function RondinesPanel() {
  const [circuitos, setCircuitos] = useState<Circuito[]>([])
  const [recorridos, setRecorridos] = useState<Recorrido[]>([])
  const [circuitoId, setCircuitoId] = useState('')
  const [supervisor, setSupervisor] = useState('Supervisor en Turno')
  const [recorridoActivo, setRecorridoActivo] = useState<number | null>(null)
  const [codigoScan, setCodigoScan] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  const cargar = useCallback(async () => {
    const [rc, rr] = await Promise.all([
      fetch('/api/v1/rondines/circuitos').then((r) => r.json()),
      fetch('/api/v1/rondines/recorridos').then((r) => r.json()),
    ])
    if (rc.status === 'ok') {
      setCircuitos(rc.data || [])
      if (!circuitoId && rc.data?.length) setCircuitoId(String(rc.data[0].id))
    }
    if (rr.status === 'ok') setRecorridos(rr.data || [])
  }, [circuitoId])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const iniciar = async () => {
    setErr('')
    setMsg('')
    const r = await fetch('/api/v1/rondines/recorridos/iniciar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ circuito_id: Number(circuitoId), supervisor_nombre: supervisor }),
    })
    const d = await r.json()
    if (d.status === 'ok') {
      setRecorridoActivo(d.id)
      setMsg(`Rondín #${d.id} iniciado (${d.puntos_totales} checkpoints).`)
      await cargar()
    } else setErr(d.message)
  }

  const escanear = async () => {
    if (!recorridoActivo || !codigoScan.trim()) return
    setErr('')
    const r = await fetch('/api/v1/rondines/recorridos/escanear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recorrido_id: recorridoActivo, codigo_qr_nfc: codigoScan.trim(), metodo: 'QR' }),
    })
    const d = await r.json()
    if (d.status === 'ok') {
      setMsg(`Checkpoint leído: ${d.puntos_completados}/${d.puntos_totales} (${d.semaforo})`)
      setCodigoScan('')
      await cargar()
    } else setErr(d.message)
  }

  const finalizar = async (id: number) => {
    const r = await fetch('/api/v1/rondines/recorridos/finalizar', {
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

  const exportarPdf = () => {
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 12, padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>Control de Rondines Secuenciales (30–200 Checkpoints QR/NFC)</h3>
          <button onClick={exportarPdf} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 8, background: 'rgba(242,98,15,0.15)', color: '#F2620F', border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: 12.5 }}>
            <FileText size={15} /> Reporte Ejecutivo PDF
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginBottom: 12 }}>
          <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>Circuito de Planta
            <select value={circuitoId} onChange={(e) => setCircuitoId(e.target.value)} style={{ width: '100%', padding: 9, borderRadius: 8, background: 'var(--bg-input)', color: '#fff', border: '1px solid var(--border-subtle)', marginTop: 4 }}>
              {circuitos.map((c) => <option key={c.id} value={c.id}>{`${c.nombre} (${c.total_checkpoints} pts)`}</option>)}
            </select>
          </label>
          <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>Guardia / Supervisor
            <input value={supervisor} onChange={(e) => setSupervisor(e.target.value)} style={{ width: '100%', padding: 9, borderRadius: 8, background: 'var(--bg-input)', color: '#fff', border: '1px solid var(--border-subtle)', marginTop: 4 }} />
          </label>
          <div style={{ display: 'flex', alignItems: 'flex-end' }}>
            <button onClick={() => void iniciar()} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 16px', borderRadius: 8, border: 'none', background: '#0ea5e9', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
              <Play size={15} /> Iniciar Recorrido
            </button>
          </div>
        </div>

        {recorridoActivo && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: 12, borderRadius: 8, background: 'var(--bg-main)', border: '1px solid var(--border-subtle)', marginBottom: 10 }}>
            <QrCode size={18} color="#38bdf8" />
            <input value={codigoScan} onChange={(e) => setCodigoScan(e.target.value)} placeholder="Código QR/NFC (ej. CEPS-CHK-BRP1-01)" style={{ flex: 1, padding: 8, borderRadius: 6, background: 'var(--bg-input)', color: '#fff', border: '1px solid var(--border-subtle)' }} />
            <button onClick={() => void escanear()} style={{ padding: '8px 14px', borderRadius: 6, border: 'none', background: '#10b981', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Validar Punto</button>
            <button onClick={() => void finalizar(recorridoActivo)} style={{ padding: '8px 14px', borderRadius: 6, border: 'none', background: '#f59e0b', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Finalizar</button>
          </div>
        )}

        {msg && <div style={{ color: '#10b981', fontWeight: 700, fontSize: 13 }}>{msg}</div>}
        {err && <div style={{ color: '#ef4444', fontWeight: 700, fontSize: 13 }}>{err}</div>}
      </div>

      <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 12, padding: 16 }}>
        <h3 style={{ marginTop: 0, fontSize: 15 }}>Semaforización de Recorridos</h3>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', color: 'var(--text-muted)' }}>
              <th style={{ padding: 8 }}>Inicio</th>
              <th style={{ padding: 8 }}>Circuito</th>
              <th style={{ padding: 8 }}>Responsable</th>
              <th style={{ padding: 8 }}>Checkpoints</th>
              <th style={{ padding: 8 }}>Duración</th>
              <th style={{ padding: 8 }}>Semáforo</th>
            </tr>
          </thead>
          <tbody>
            {recorridos.map((r) => (
              <tr key={r.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                <td style={{ padding: 8 }}>{r.fecha_inicio}</td>
                <td style={{ padding: 8 }}>{r.circuito_nombre}</td>
                <td style={{ padding: 8 }}>{r.supervisor_nombre}</td>
                <td style={{ padding: 8 }}>{r.puntos_completados} / {r.puntos_totales}</td>
                <td style={{ padding: 8 }}>{r.duracion_minutos} min</td>
                <td style={{ padding: 8, fontWeight: 800, color: r.semaforo === 'VERDE' ? '#10b981' : r.semaforo === 'ROJO' ? '#ef4444' : '#f59e0b' }}>
                  {r.semaforo === 'VERDE' && <CheckCircle2 size={13} style={{ display: 'inline', marginRight: 4 }} />}
                  {r.semaforo === 'ROJO' && <AlertTriangle size={13} style={{ display: 'inline', marginRight: 4 }} />}
                  {r.semaforo}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
