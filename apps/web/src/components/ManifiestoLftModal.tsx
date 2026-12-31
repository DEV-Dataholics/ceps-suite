import { useRef, useState } from 'react'
import { FileCheck2, RotateCcw, ShieldCheck, X } from 'lucide-react'
import { apiFetch } from '../lib/api'

interface Props {
  empleadoId: number
  guardiaNombre: string
  plantaId: number
  plantaNombre: string
  coords: { lat: number; lng: number } | null
  onClose: () => void
  onSigned: () => void
}

export function ManifiestoLftModal({ empleadoId, guardiaNombre, plantaId, plantaNombre, coords, onClose, onSigned }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const drawingRef = useRef(false)
  const [hasStroke, setHasStroke] = useState(false)
  const [acepto, setAcepto] = useState(false)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  const getPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current
    if (!c) return { x: 0, y: 0 }
    const r = c.getBoundingClientRect()
    return {
      x: ((e.clientX - r.left) / r.width) * c.width,
      y: ((e.clientY - r.top) / r.height) * c.height,
    }
  }

  const startDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current
    if (!c) return
    c.setPointerCapture(e.pointerId)
    const ctx = c.getContext('2d')
    if (!ctx) return
    const p = getPos(e)
    ctx.strokeStyle = '#0f172a'
    ctx.lineWidth = 2.5
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(p.x, p.y)
    drawingRef.current = true
  }

  const moveDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return
    const ctx = canvasRef.current?.getContext('2d')
    if (!ctx) return
    const p = getPos(e)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    setHasStroke(true)
  }

  const endDraw = () => {
    drawingRef.current = false
  }

  const limpiarFirma = () => {
    const c = canvasRef.current
    const ctx = c?.getContext('2d')
    if (c && ctx) {
      ctx.clearRect(0, 0, c.width, c.height)
    }
    setHasStroke(false)
  }

  const firmar = async () => {
    if (!hasStroke) {
      setErr('Trace su firma autógrafa en el recuadro.')
      return
    }
    if (!acepto) {
      setErr('Marque la casilla de conformidad antes de firmar.')
      return
    }
    const firmaBase64 = canvasRef.current?.toDataURL('image/png') || ''
    setSaving(true)
    setErr('')
    try {
      const devToken = localStorage.getItem('ceps_device_token') || ''
      const r = await apiFetch('/api/v1/manifiestos-lft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          empleado_id: empleadoId,
          planta_id: plantaId,
          device_token: devToken,
          latitud: coords?.lat ?? null,
          longitud: coords?.lng ?? null,
          firma_base64: firmaBase64,
        }),
      })
      const d = await r.json()
      if (!r.ok || d.status !== 'ok') throw new Error(d.message || 'No se pudo guardar el manifiesto')
      onSigned()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error guardando manifiesto')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl border border-[#D4AF37]/30 bg-[#181A1F] p-5 sm:p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-6 h-6 text-[#D4AF37] shrink-0" />
            <div>
              <span className="text-[10px] font-mono uppercase tracking-widest text-[#D4AF37]">Primer Registro · Cumplimiento STPS</span>
              <h3 className="text-base font-extrabold text-white">Manifiesto de Uso de Equipo en Consigna y Registro de Jornada (LFT Arts. 60 y 62)</h3>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-zinc-400 hover:text-white"><X className="w-5 h-5" /></button>
        </div>

        <div className="rounded-xl bg-zinc-950/80 border border-white/10 p-3.5 text-xs text-zinc-300 leading-relaxed space-y-2">
          <p>
            Yo, <strong className="text-white">{guardiaNombre}</strong>, asignado a la planta <strong className="text-[#E5C158]">{plantaNombre}</strong>, manifiesto que el registro de mis entradas, salidas, descansos y permisos laborales conforme a los Artículos 60 y 62 de la Ley Federal del Trabajo se realiza exclusivamente mediante credencial con código QR/barras en equipo móvil propiedad de CEPS entregado en consigna.
          </p>
          <p className="text-emerald-300 font-semibold">
            Declaración de Cero Biometría Facial: Este sistema opera únicamente mediante código QR/barras en equipo en consigna y NO realiza reconocimiento facial ni captura datos biométricos faciales.
          </p>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-bold text-zinc-300">Firma Autógrafa (trace con el dedo o mouse)</label>
            <button type="button" onClick={limpiarFirma} className="inline-flex items-center gap-1 text-[11px] font-bold text-zinc-400 hover:text-white">
              <RotateCcw className="w-3 h-3" /> Limpiar
            </button>
          </div>
          <canvas
            ref={canvasRef}
            width={440}
            height={150}
            onPointerDown={startDraw}
            onPointerMove={moveDraw}
            onPointerUp={endDraw}
            onPointerCancel={endDraw}
            className="w-full h-36 rounded-xl bg-white border-2 border-dashed border-[#D4AF37]/60 touch-none cursor-crosshair"
          />
        </div>

        <label className="flex items-start gap-2.5 text-xs text-zinc-200 cursor-pointer">
          <input
            type="checkbox"
            checked={acepto}
            onChange={(e) => setAcepto(e.target.checked)}
            className="w-4 h-4 mt-0.5 rounded accent-sky-500"
          />
          <span>He leído y acepto el Manifiesto de Uso de Equipo en Consigna y Registro de Jornada (LFT Arts. 60 y 62 — Cero Biometría Facial).</span>
        </label>

        {err && <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs font-bold text-rose-300">{err}</div>}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-zinc-800 text-zinc-300 text-xs font-bold">Cancelar</button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void firmar()}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#D4AF37] text-[#111315] hover:bg-[#E5C158] text-white text-xs font-extrabold disabled:opacity-50"
          >
            <FileCheck2 className="w-4 h-4" />
            {saving ? 'Registrando firma...' : 'Acepto y Firmo'}
          </button>
        </div>
      </div>
    </div>
  )
}
