import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, MapPin, QrCode, FileSpreadsheet, FileText, CheckCircle2 } from 'lucide-react'
import { Html5Qrcode } from 'html5-qrcode'
import { jsPDF } from 'jspdf'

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

export function ChecadorPanel({ plantas, empleados, incidencias }: Props) {
  const [registros, setRegistros] = useState<ChecadaRow[]>([])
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
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const scannerRef = useRef<Html5Qrcode | null>(null)

  const cargar = useCallback(async () => {
    const r = await fetch('/api/v1/checadas')
    const d = await r.json()
    if (d.status === 'ok') setRegistros(d.data || [])
  }, [])

  useEffect(() => {
    void cargar()
    if (!plantaId && plantas.length > 0) setPlantaId(String(plantas[0].id))
  }, [cargar, plantaId, plantas])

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
    }
  }

  const exportarPdf = () => {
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 12, padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>Registro de Asistencia en Campo (QR / GPS / Selfie)</h3>
          <div style={{ display: 'flex', gap: 8 }}>
            <a href="/api/v1/checadas/export-excel" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 8, background: 'rgba(16,185,129,0.15)', color: '#10b981', textDecoration: 'none', fontWeight: 700, fontSize: 12.5 }}>
              <FileSpreadsheet size={15} /> Excel Nómina (B–U)
            </a>
            <button onClick={exportarPdf} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 8, background: 'rgba(242,98,15,0.15)', color: '#F2620F', border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: 12.5 }}>
              <FileText size={15} /> Exportar PDF
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginBottom: 12 }}>
          <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>Planta / Punto (121 precargadas)
            <select value={plantaId} onChange={(e) => setPlantaId(e.target.value)} style={{ width: '100%', padding: 9, borderRadius: 8, background: 'var(--bg-input)', color: '#fff', border: '1px solid var(--border-subtle)', marginTop: 4 }}>
              {plantas.map((p) => (
                <option key={p.id} value={p.id}>{`[${p.zona_nombre}] ${p.codigo_planta} — ${p.nombre}`}</option>
              ))}
            </select>
          </label>

          <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>Guardia / Padrón
            <select disabled={esOtros} value={empleadoId} onChange={(e) => setEmpleadoId(e.target.value)} style={{ width: '100%', padding: 9, borderRadius: 8, background: 'var(--bg-input)', color: '#fff', border: '1px solid var(--border-subtle)', marginTop: 4 }}>
              <option value="">— Escanear QR o seleccionar —</option>
              {empleados.map((e) => (
                <option key={e.id} value={e.id}>{`${e.numero_empleado} — ${e.nombre_completo}`}</option>
              ))}
            </select>
          </label>

          <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>Turno &amp; Evento
            <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
              <select value={turno} onChange={(e) => setTurno(e.target.value as 'MATUTINO' | 'NOCTURNO')} style={{ flex: 1, padding: 9, borderRadius: 8, background: 'var(--bg-input)', color: '#fff', border: '1px solid var(--border-subtle)' }}>
                <option value="MATUTINO">Matutino</option>
                <option value="NOCTURNO">Nocturno (12h)</option>
              </select>
              <select value={tipoEvento} onChange={(e) => setTipoEvento(e.target.value as typeof tipoEvento)} style={{ flex: 1, padding: 9, borderRadius: 8, background: 'var(--bg-input)', color: '#fff', border: '1px solid var(--border-subtle)' }}>
                <option value="ENTRADA">ENTRADA</option>
                <option value="SALIDA">SALIDA</option>
                <option value="SALIDA_PERMISO">SALIDA PERMISO</option>
                <option value="ENTRADA_PERMISO">ENTRADA PERMISO</option>
              </select>
            </div>
          </label>

          <label style={{ fontSize: 12, color: 'var(--text-muted)' }}>Incidencia (15 siglas)
            <select value={incidencia} onChange={(e) => setIncidencia(e.target.value)} style={{ width: '100%', padding: 9, borderRadius: 8, background: 'var(--bg-input)', color: '#fff', border: '1px solid var(--border-subtle)', marginTop: 4 }}>
              {incidencias.map((i) => (
                <option key={i.codigo} value={i.codigo}>{`${i.codigo} — ${i.nombre}`}</option>
              ))}
            </select>
          </label>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
            <input type="checkbox" checked={esOtros} onChange={(e) => setEsOtros(e.target.checked)} />
            Otros (Guardia Cubre-Descanso)
          </label>
          {esOtros && (
            <input value={nombreExterno} onChange={(e) => setNombreExterno(e.target.value)} placeholder="Nombre completo del cubre-descanso" style={{ flex: 1, minWidth: 220, padding: 8, borderRadius: 8, background: 'var(--bg-input)', color: '#fff', border: '1px solid var(--border-subtle)' }} />
          )}
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" onClick={() => void toggleScanner()} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 14px', borderRadius: 8, border: '1px solid var(--border-subtle)', background: 'var(--bg-input)', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
            <QrCode size={16} /> {scanning ? 'Detener Cámara' : 'Escanear QR / Barras'}
          </button>
          <button type="button" onClick={capturarGps} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 14px', borderRadius: 8, border: '1px solid var(--border-subtle)', background: 'var(--bg-input)', color: coords ? '#10b981' : '#fff', fontWeight: 700, cursor: 'pointer' }}>
            <MapPin size={16} /> {coords ? `GPS: ${coords.lat}, ${coords.lng}` : 'Capturar GPS'}
          </button>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 14px', borderRadius: 8, border: '1px solid var(--border-subtle)', background: 'var(--bg-input)', color: selfieB64 ? '#10b981' : '#fff', fontWeight: 700, cursor: 'pointer', fontSize: 13 }}>
            <Camera size={16} /> {selfieB64 ? 'Selfie Lista ✓' : 'Tomar Selfie'}
            <input type="file" accept="image/*" capture="user" style={{ display: 'none' }} onChange={(e) => handleSelfie(e.target.files?.[0])} />
          </label>
          <button type="button" onClick={() => void registrar()} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 18px', borderRadius: 8, border: 'none', background: '#0ea5e9', color: '#fff', fontWeight: 800, cursor: 'pointer', marginLeft: 'auto' }}>
            <CheckCircle2 size={16} /> Registrar Checada
          </button>
        </div>

        {scanning && <div id="ceps-qr-reader" style={{ maxWidth: 320, marginTop: 12 }} />}
        {msg && <div style={{ marginTop: 10, color: '#10b981', fontWeight: 700, fontSize: 13 }}>{msg}</div>}
        {err && <div style={{ marginTop: 10, color: '#ef4444', fontWeight: 700, fontSize: 13 }}>{err}</div>}
      </div>

      <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 12, padding: 16, overflowX: 'auto' }}>
        <h3 style={{ marginTop: 0, fontSize: 15 }}>Bitácora Reciente</h3>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', color: 'var(--text-muted)' }}>
              <th style={{ padding: 8 }}>Fecha / Hora</th>
              <th style={{ padding: 8 }}>Desglose</th>
              <th style={{ padding: 8 }}>Guardia</th>
              <th style={{ padding: 8 }}>Planta Cubierta</th>
              <th style={{ padding: 8 }}>Evento</th>
              <th style={{ padding: 8 }}>Inc.</th>
            </tr>
          </thead>
          <tbody>
            {registros.map((r) => (
              <tr key={r.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                <td style={{ padding: 8 }}>{r.fecha_operativa} {r.hora_registro.slice(11, 16)}</td>
                <td style={{ padding: 8, fontWeight: 800 }}>{r.codigo_desglose}</td>
                <td style={{ padding: 8 }}>{r.guardia_nombre}</td>
                <td style={{ padding: 8 }}>{r.planta_cubierta_nombre}</td>
                <td style={{ padding: 8 }}>{r.tipo_evento} ({r.turno})</td>
                <td style={{ padding: 8 }}>{r.incidencia_codigo}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
