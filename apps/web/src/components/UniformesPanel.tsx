import { useCallback, useEffect, useState } from 'react'
import { Package, CheckCircle2, ShieldCheck } from 'lucide-react'

interface Prenda {
  id: number
  sku: string
  nombre: string
  categoria: string
  talla: string
  stock_actual: number
  stock_minimo: number
}

interface Movimiento {
  id: number
  sku: string
  prenda_nombre: string
  talla: string
  tipo: 'ENTRADA_PROVEEDOR' | 'SALIDA_GUARDIA' | 'AJUSTE'
  cantidad: number
  guardia_nombre: string | null
  proveedor: string | null
  referencia: string | null
  autorizado_por: string | null
  firma_digital_hash: string | null
  estatus: 'PENDIENTE_FIRMA' | 'AUTORIZADO' | 'RECHAZADO'
  created_at: string
}

export function UniformesPanel() {
  const [prendas, setPrendas] = useState<Prenda[]>([])
  const [movimientos, setMovimientos] = useState<Movimiento[]>([])
  const [uniformeId, setUniformeId] = useState('')
  const [tipo, setTipo] = useState<'SALIDA_GUARDIA' | 'ENTRADA_PROVEEDOR'>('SALIDA_GUARDIA')
  const [cantidad, setCantidad] = useState(1)
  const [guardia, setGuardia] = useState('')
  const [proveedor, setProveedor] = useState('')
  const [gerente, setGerente] = useState('Gerencia CEPS')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  const cargar = useCallback(async () => {
    const d = await fetch('/api/v1/uniformes/catalogo').then((r) => r.json())
    if (d.status === 'ok') {
      setPrendas(d.prendas || [])
      setMovimientos(d.movimientos || [])
      if (!uniformeId && d.prendas?.length) setUniformeId(String(d.prendas[0].id))
    }
  }, [uniformeId])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const registrar = async () => {
    setErr('')
    setMsg('')
    const r = await fetch('/api/v1/uniformes/movimientos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uniforme_id: Number(uniformeId),
        tipo,
        cantidad: Number(cantidad),
        guardia_nombre: tipo === 'SALIDA_GUARDIA' ? guardia : null,
        proveedor: tipo === 'ENTRADA_PROVEEDOR' ? proveedor : null,
      }),
    })
    const d = await r.json()
    if (d.status === 'ok') {
      setMsg('Movimiento registrado — pendiente de firma digital gerencial.')
      setGuardia('')
      setProveedor('')
      await cargar()
    } else setErr(d.message)
  }

  const autorizar = async (id: number) => {
    const r = await fetch('/api/v1/uniformes/movimientos/autorizar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ movimiento_id: id, autorizado_por: gerente, accion: 'AUTORIZADO' }),
    })
    const d = await r.json()
    if (d.status === 'ok') {
      setMsg(`Movimiento #${id} autorizado con firma digital (${String(d.firma_digital_hash).slice(0, 14)}...).`)
      await cargar()
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 12, padding: 16 }}>
        <h3 style={{ marginTop: 0, fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Package size={18} color="#38bdf8" /> Almacén de Uniformes y Kardex
        </h3>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 12 }}>
          <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>Prenda / Talla
            <select value={uniformeId} onChange={(e) => setUniformeId(e.target.value)} style={{ width: '100%', padding: 9, borderRadius: 8, background: 'var(--bg-input)', color: '#fff', border: '1px solid var(--border-subtle)', marginTop: 4 }}>
              {prendas.map((p) => <option key={p.id} value={p.id}>{`${p.sku} — ${p.nombre} (${p.talla}) · Stock: ${p.stock_actual}`}</option>)}
            </select>
          </label>
          <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>Tipo Movimiento
            <select value={tipo} onChange={(e) => setTipo(e.target.value as typeof tipo)} style={{ width: '100%', padding: 9, borderRadius: 8, background: 'var(--bg-input)', color: '#fff', border: '1px solid var(--border-subtle)', marginTop: 4 }}>
              <option value="SALIDA_GUARDIA">Entrega a Guardia (Salida)</option>
              <option value="ENTRADA_PROVEEDOR">Entrada de Proveedor</option>
            </select>
          </label>
          <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>Cantidad
            <input type="number" min={1} value={cantidad} onChange={(e) => setCantidad(Number(e.target.value))} style={{ width: '100%', padding: 9, borderRadius: 8, background: 'var(--bg-input)', color: '#fff', border: '1px solid var(--border-subtle)', marginTop: 4 }} />
          </label>
          <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>{tipo === 'SALIDA_GUARDIA' ? 'Guardia' : 'Proveedor'}
            <input value={tipo === 'SALIDA_GUARDIA' ? guardia : proveedor} onChange={(e) => tipo === 'SALIDA_GUARDIA' ? setGuardia(e.target.value) : setProveedor(e.target.value)} placeholder={tipo === 'SALIDA_GUARDIA' ? 'Nombre del guardia' : 'Nombre del proveedor'} style={{ width: '100%', padding: 9, borderRadius: 8, background: 'var(--bg-input)', color: '#fff', border: '1px solid var(--border-subtle)', marginTop: 4 }} />
          </label>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>Firmante Gerencia:
            <input value={gerente} onChange={(e) => setGerente(e.target.value)} style={{ marginLeft: 8, padding: 6, borderRadius: 6, background: 'var(--bg-input)', color: '#fff', border: '1px solid var(--border-subtle)' }} />
          </label>
          <button onClick={() => void registrar()} style={{ padding: '9px 16px', borderRadius: 8, border: 'none', background: '#0ea5e9', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
            Registrar en Kardex
          </button>
        </div>
        {msg && <div style={{ marginTop: 10, color: '#10b981', fontWeight: 700, fontSize: 13 }}>{msg}</div>}
        {err && <div style={{ marginTop: 10, color: '#ef4444', fontWeight: 700, fontSize: 13 }}>{err}</div>}
      </div>

      <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 12, padding: 16 }}>
        <h3 style={{ marginTop: 0, fontSize: 15 }}>Kardex y Autorización con Firma Digital</h3>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', color: 'var(--text-muted)' }}>
              <th style={{ padding: 8 }}>Prenda / Talla</th>
              <th style={{ padding: 8 }}>Tipo</th>
              <th style={{ padding: 8 }}>Cant.</th>
              <th style={{ padding: 8 }}>Guardia / Proveedor</th>
              <th style={{ padding: 8 }}>Estatus / Firma Digital</th>
            </tr>
          </thead>
          <tbody>
            {movimientos.map((m) => (
              <tr key={m.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                <td style={{ padding: 8 }}>{m.prenda_nombre} ({m.talla})</td>
                <td style={{ padding: 8 }}>{m.tipo}</td>
                <td style={{ padding: 8, fontWeight: 700 }}>{m.cantidad}</td>
                <td style={{ padding: 8 }}>{m.guardia_nombre || m.proveedor || '—'}</td>
                <td style={{ padding: 8 }}>
                  {m.estatus === 'PENDIENTE_FIRMA' ? (
                    <button onClick={() => void autorizar(m.id)} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 6, border: 'none', background: '#10b981', color: '#fff', fontWeight: 700, fontSize: 11.5, cursor: 'pointer' }}>
                      <ShieldCheck size={13} /> Autorizar (Firma Digital)
                    </button>
                  ) : (
                    <span style={{ color: '#10b981', fontWeight: 700 }}>
                      <CheckCircle2 size={12} style={{ display: 'inline', marginRight: 4 }} />
                      {m.autorizado_por} ({String(m.firma_digital_hash || '').slice(0, 10)})
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
