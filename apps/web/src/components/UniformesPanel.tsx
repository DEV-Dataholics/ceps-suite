import { useCallback, useEffect, useState } from 'react'
import { Package, CheckCircle2, ShieldCheck, AlertTriangle, X } from 'lucide-react'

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
  const [firmaModal, setFirmaModal] = useState<Movimiento | null>(null)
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
      setFirmaModal(null)
      setMsg(`Movimiento #${id} autorizado con firma digital (${String(d.firma_digital_hash).slice(0, 14)}...).`)
      await cargar()
    }
  }

  return (
    <div className="space-y-5">
      {/* Stock Cards Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {prendas.map((p) => {
          const bajo = p.stock_actual <= p.stock_minimo
          return (
            <div key={p.id} className={`p-3.5 rounded-2xl border bg-zinc-900/70 backdrop-blur-md ${bajo ? 'border-red-500/40' : 'border-white/10'}`}>
              <div className="flex items-center justify-between mb-1">
                <span className="font-mono text-[10px] text-[#D4AF37] font-bold">{p.sku}</span>
                {bajo && <AlertTriangle className="w-3.5 h-3.5 text-red-400" />}
              </div>
              <div className="text-xs font-bold text-white line-clamp-1">{p.nombre}</div>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="text-[11px] text-zinc-400">Talla {p.talla}</span>
                <span className={`text-lg font-extrabold font-mono ${bajo ? 'text-red-400' : 'text-emerald-400'}`}>{p.stock_actual}</span>
              </div>
            </div>
          )
        })}
      </section>

      {/* Kardex Movement Form */}
      <section className="rounded-2xl border border-white/10 bg-zinc-900/70 backdrop-blur-md p-4 sm:p-6 shadow-xl">
        <div className="mb-4">
          <span className="text-[11px] font-mono uppercase tracking-widest text-[#D4AF37]">[MOD-03] Control de Almacén</span>
          <h2 className="text-lg sm:text-xl font-extrabold text-white flex items-center gap-2">
            <Package className="w-5 h-5 text-[#D4AF37]" /> Entradas, Salidas y Kardex
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
          <div>
            <label className="block text-xs font-semibold text-zinc-400 mb-1.5">Prenda / Talla</label>
            <select value={uniformeId} onChange={(e) => setUniformeId(e.target.value)} className="w-full px-3 py-2.5 rounded-xl bg-zinc-950/70 border border-white/10 text-sm text-white">
              {prendas.map((p) => <option key={p.id} value={p.id}>{`${p.sku} — ${p.nombre} (${p.talla})`}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-zinc-400 mb-1.5">Tipo Movimiento</label>
            <select value={tipo} onChange={(e) => setTipo(e.target.value as typeof tipo)} className="w-full px-3 py-2.5 rounded-xl bg-zinc-950/70 border border-white/10 text-sm text-white">
              <option value="SALIDA_GUARDIA">Entrega a Guardia (Salida)</option>
              <option value="ENTRADA_PROVEEDOR">Entrada de Proveedor</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-zinc-400 mb-1.5">Cantidad</label>
            <input type="number" min={1} value={cantidad} onChange={(e) => setCantidad(Number(e.target.value))} className="w-full px-3 py-2.5 rounded-xl bg-zinc-950/70 border border-white/10 text-sm text-white" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-zinc-400 mb-1.5">{tipo === 'SALIDA_GUARDIA' ? 'Guardia' : 'Proveedor'}</label>
            <input
              value={tipo === 'SALIDA_GUARDIA' ? guardia : proveedor}
              onChange={(e) => (tipo === 'SALIDA_GUARDIA' ? setGuardia(e.target.value) : setProveedor(e.target.value))}
              placeholder={tipo === 'SALIDA_GUARDIA' ? 'Nombre del guardia' : 'Nombre del proveedor'}
              className="w-full px-3 py-2.5 rounded-xl bg-zinc-950/70 border border-white/10 text-sm text-white"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button onClick={() => void registrar()} className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#D4AF37] text-[#111315] hover:bg-[#E5C158] text-white text-sm font-extrabold shadow-lg shadow-[#D4AF37]/20 transition">
            Registrar en Kardex
          </button>
        </div>

        {msg && <div className="mt-3 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold">{msg}</div>}
        {err && <div className="mt-3 px-3 py-2 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-bold">{err}</div>}
      </section>

      {/* Kardex History */}
      <section className="rounded-2xl border border-white/10 bg-zinc-900/70 backdrop-blur-md p-4 sm:p-6">
        <h3 className="text-sm font-extrabold text-white mb-3">Kardex y Autorizaciones Gerenciales</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/10 text-zinc-400">
                <th className="py-2.5 px-3">Prenda / Talla</th>
                <th className="py-2.5 px-3">Tipo</th>
                <th className="py-2.5 px-3">Cant.</th>
                <th className="py-2.5 px-3">Guardia / Proveedor</th>
                <th className="py-2.5 px-3">Estatus / Firma Digital</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {movimientos.map((m) => (
                <tr key={m.id} className="hover:bg-white/[0.02]">
                  <td className="py-2.5 px-3 font-semibold text-white">{m.prenda_nombre} ({m.talla})</td>
                  <td className="py-2.5 px-3">{m.tipo}</td>
                  <td className="py-2.5 px-3 font-mono font-extrabold">{m.cantidad}</td>
                  <td className="py-2.5 px-3 text-zinc-300">{m.guardia_nombre || m.proveedor || '—'}</td>
                  <td className="py-2.5 px-3">
                    {m.estatus === 'PENDIENTE_FIRMA' ? (
                      <button
                        onClick={() => setFirmaModal(m)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-white font-bold transition"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" /> Autorizar (Firma Digital)
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-emerald-400 font-bold">
                        <CheckCircle2 className="w-3.5 h-3.5" /> {m.autorizado_por} · <code className="font-mono">{String(m.firma_digital_hash || '').slice(0, 10)}</code>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Manager Digital Signature Modal */}
      {firmaModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-zinc-900 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-extrabold text-base text-white flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-400" /> Firma Digital Gerencial
              </h4>
              <button onClick={() => setFirmaModal(null)} className="text-zinc-400 hover:text-white"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-3 rounded-xl bg-zinc-950/80 border border-white/10 text-xs space-y-1 text-zinc-300">
              <div><strong>Prenda:</strong> {firmaModal.prenda_nombre} ({firmaModal.talla})</div>
              <div><strong>Movimiento:</strong> {firmaModal.tipo} · Cantidad: <strong>{firmaModal.cantidad}</strong></div>
              <div><strong>Destino / Origen:</strong> {firmaModal.guardia_nombre || firmaModal.proveedor || '—'}</div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-zinc-400 mb-1.5">Nombre del Gerente Autorizador</label>
              <input value={gerente} onChange={(e) => setGerente(e.target.value)} className="w-full px-3 py-2.5 rounded-xl bg-zinc-950 border border-white/10 text-sm text-white" />
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setFirmaModal(null)} className="px-4 py-2 rounded-xl border border-white/10 text-xs font-bold text-zinc-300">Cancelar</button>
              <button onClick={() => void autorizar(firmaModal.id)} className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-extrabold">
                Firmar y Actualizar Stock
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
