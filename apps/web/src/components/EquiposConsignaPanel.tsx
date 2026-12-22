import { useEffect, useState } from 'react'
import { CheckCircle2, FileText, Plus, Smartphone, ShieldCheck } from 'lucide-react'
import { apiFetch } from '../lib/api'

interface PlantaOption {
  id: number
  codigo_planta: string
  nombre: string
  zona_nombre: string
}

interface EquipoRow {
  id: number
  serie_imei: string
  marca_modelo: string
  numero_linea: string | null
  planta_id: number | null
  planta_nombre: string | null
  referencia_factura: string | null
  device_token: string
  estatus: 'Activo' | 'Mantenimiento' | 'Baja'
}

interface ManifiestoRow {
  id: number
  empleado_id: number
  numero_empleado: string
  guardia_nombre: string
  planta_nombre: string | null
  equipo_serie: string | null
  equipo_marca_modelo: string | null
  latitud: string | null
  longitud: string | null
  firma_base64: string
  hash_integridad: string
  firmado_at: string
}

export function EquiposConsignaPanel({ plantas, readOnly = false }: { plantas: PlantaOption[]; readOnly?: boolean }) {
  const [equipos, setEquipos] = useState<EquipoRow[]>([])
  const [manifiestos, setManifiestos] = useState<ManifiestoRow[]>([])
  const [authorizedToken, setAuthorizedToken] = useState<string>(() => localStorage.getItem('ceps_device_token') || '')
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')

  const [serie, setSerie] = useState('')
  const [marca, setMarca] = useState('')
  const [linea, setLinea] = useState('')
  const [plantaId, setPlantaId] = useState<string>(plantas[0] ? String(plantas[0].id) : '')
  const [factura, setFactura] = useState('')
  const [estatus, setEstatus] = useState<'Activo' | 'Mantenimiento' | 'Baja'>('Activo')

  const cargar = async () => {
    setErr('')
    try {
      const [rEq, rMan] = await Promise.all([
        apiFetch('/api/v1/equipos-consigna').then((r) => r.json()),
        apiFetch('/api/v1/manifiestos-lft').then((r) => r.json()),
      ])
      if (rEq.status === 'ok') setEquipos(rEq.data || [])
      if (rMan.status === 'ok') setManifiestos(rMan.data || [])
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando equipos en consigna')
    }
  }

  useEffect(() => {
    void cargar()
  }, [])

  const crearEquipo = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr('')
    setMsg('')
    try {
      const r = await apiFetch('/api/v1/equipos-consigna', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serie_imei: serie.trim(),
          marca_modelo: marca.trim(),
          numero_linea: linea.trim(),
          planta_id: plantaId ? Number(plantaId) : null,
          referencia_factura: factura.trim(),
          estatus,
        }),
      })
      const d = await r.json()
      if (!r.ok || d.status !== 'ok') throw new Error(d.message || 'No se pudo registrar equipo')
      setMsg(`Equipo '${serie.trim()}' registrado en consigna.`)
      setSerie('')
      setMarca('')
      setLinea('')
      setFactura('')
      await cargar()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error registrando equipo')
    }
  }

  const actualizarEstatus = async (id: number, nuevo: 'Activo' | 'Mantenimiento' | 'Baja') => {
    await apiFetch(`/api/v1/equipos-consigna/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ estatus: nuevo }),
    })
    await cargar()
  }

  const autorizarNavegador = (token: string) => {
    localStorage.setItem('ceps_device_token', token)
    setAuthorizedToken(token)
    setMsg('Este navegador quedó autorizado como equipo oficial en consigna.')
  }

  const descargarAcusePdf = async (m: ManifiestoRow) => {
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
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' })

    const addHeader = () =>
      drawCepsLetterhead(doc, logo, {
        title: 'ACUSE INDIVIDUAL DE MANIFIESTO LEGAL LFT',
        subtitle: 'Inspección STPS · Uso de Equipo Móvil en Consigna (Cero Biometría)',
        rightLines: [
          `Folio RH: ${m.numero_empleado}`,
          `Firma: ${m.firmado_at}`,
          `Emitido: ${formatJuarezTimestamp()}`,
        ],
      })

    let y = addHeader()

    y = drawAlignedTable(
      doc,
      y,
      [
        { header: 'Concepto', width: 58 },
        { header: 'Detalle Oficial Registrado', width: 138 },
      ],
      [
        ['Guardia / Trabajador', `${m.guardia_nombre} (${m.numero_empleado})`],
        ['Planta Asignada', m.planta_nombre || 'Sin asignar'],
        ['Fecha y Hora Oficial (Cd. Juárez)', m.firmado_at],
        ['Equipo en Consigna (Serie/IMEI)', `${m.equipo_serie || 'N/A'}${m.equipo_marca_modelo ? ` (${m.equipo_marca_modelo})` : ''}`],
        ['Coordenadas GPS', m.latitud && m.longitud ? `${m.latitud}, ${m.longitud}` : 'No capturadas'],
        ['Código de Verificación SHA-256', m.hash_integridad],
      ],
      addHeader
    )

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.5)
    doc.setTextColor(10, 22, 43)
    doc.text('DECLARACIÓN DE CUMPLIMIENTO LEGAL (LFT ARTS. 60 Y 62)', 10, y + 3)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    const declLines = doc.splitTextToSize(
      'Uso exclusivo de lectura QR / código de barras en equipo móvil en consigna asignado al servicio, cumpliendo con los artículos 60 y 62 de la Ley Federal del Trabajo y política de cero biometría facial.',
      195
    )
    doc.text(declLines, 10, y + 8.5)
    y += 10 + declLines.length * 4

    // Signature box
    doc.setFillColor(248, 250, 252)
    doc.setDrawColor(10, 22, 43)
    doc.setLineWidth(0.35)
    doc.roundedRect(10, y, 92, 38, 1.5, 1.5, 'FD')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.5)
    doc.text('FIRMA AUTÓGRAFA DIGITAL DEL TRABAJADOR', 14, y + 5.5)
    if (m.firma_base64?.startsWith('data:image/')) {
      doc.addImage(m.firma_base64, 'PNG', 14, y + 8, 82, 26)
    }

    y += 45
    drawSignatureBlock(doc, y, addHeader)
    addPageFooters(doc)
    doc.save(`Acuse_LFT_${m.numero_empleado}.pdf`)
  }

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-white/10 bg-slate-900/70 backdrop-blur-md p-4 sm:p-6 shadow-xl">
        <div className="flex items-center gap-2.5 mb-4">
          <Smartphone className="w-5 h-5 text-sky-400" />
          <div>
            <span className="text-[11px] font-mono uppercase tracking-widest text-sky-400">[MOD-01] Inspección STPS · Cero Biometría</span>
            <h2 className="text-lg font-extrabold text-white">Equipos Móviles en Consigna ({equipos.length})</h2>
          </div>
        </div>

        {err && <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-300">{err}</div>}
        {msg && <div className="mb-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-300">{msg}</div>}

        {!readOnly && (
        <form onSubmit={(e) => void crearEquipo(e)} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 mb-5 p-4 rounded-xl bg-slate-950/60 border border-white/10">
          <input type="text" required placeholder="Serie / IMEI *" value={serie} onChange={(e) => setSerie(e.target.value)} className="rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-xs text-white" />
          <input type="text" required placeholder="Marca y Modelo *" value={marca} onChange={(e) => setMarca(e.target.value)} className="rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-xs text-white" />
          <input type="text" placeholder="No. Línea" value={linea} onChange={(e) => setLinea(e.target.value)} className="rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-xs text-white" />
          <select value={plantaId} onChange={(e) => setPlantaId(e.target.value)} className="rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-xs text-white">
            {plantas.map((p) => (
              <option key={p.id} value={p.id}>{p.nombre}</option>
            ))}
          </select>
          <input type="text" placeholder="Ref. Factura" value={factura} onChange={(e) => setFactura(e.target.value)} className="rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-xs text-white" />
          <button type="submit" className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 px-3 py-2 text-xs font-bold text-white">
            <Plus className="w-4 h-4" /> Registrar Equipo
          </button>
        </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-white/10 text-slate-400">
                <th className="py-2 px-3">Serie / IMEI</th>
                <th className="py-2 px-3">Marca y Modelo</th>
                <th className="py-2 px-3">Planta</th>
                <th className="py-2 px-3">Línea / Factura</th>
                <th className="py-2 px-3">Estatus</th>
                {!readOnly && <th className="py-2 px-3">Navegador Actual</th>}
              </tr>
            </thead>
            <tbody>
              {equipos.map((eq) => {
                const isThis = authorizedToken === eq.device_token
                return (
                  <tr key={eq.id} className="border-b border-white/5">
                    <td className="py-2 px-3 font-mono font-bold text-sky-300">{eq.serie_imei}</td>
                    <td className="py-2 px-3 text-white">{eq.marca_modelo}</td>
                    <td className="py-2 px-3 text-slate-300">{eq.planta_nombre || '—'}</td>
                    <td className="py-2 px-3 text-slate-400">{eq.numero_linea || '—'} · {eq.referencia_factura || '—'}</td>
                    <td className="py-2 px-3">
                      {readOnly ? (
                        <span className="px-2 py-1 rounded-lg bg-white/5 text-slate-300 font-semibold">{eq.estatus}</span>
                      ) : (
                        <select
                          value={eq.estatus}
                          onChange={(e) => void actualizarEstatus(eq.id, e.target.value as 'Activo' | 'Mantenimiento' | 'Baja')}
                          className="rounded-lg border border-white/10 bg-slate-950 px-2 py-1 text-xs text-white"
                        >
                          <option value="Activo">Activo</option>
                          <option value="Mantenimiento">Mantenimiento</option>
                          <option value="Baja">Baja</option>
                        </select>
                      )}
                    </td>
                    {!readOnly && (
                    <td className="py-2 px-3">
                      <button
                        type="button"
                        onClick={() => autorizarNavegador(eq.device_token)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                          isThis ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300' : 'border-sky-500/30 text-sky-300 hover:bg-sky-500/15'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {isThis ? 'Autorizado aquí' : 'Autorizar este navegador'}
                      </button>
                    </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-2xl border border-white/10 bg-slate-900/70 backdrop-blur-md p-4 sm:p-6 shadow-xl">
        <div className="flex items-center gap-2.5 mb-4">
          <ShieldCheck className="w-5 h-5 text-emerald-400" />
          <h3 className="text-base font-extrabold text-white">Manifiestos Legales LFT Firmados ({manifiestos.length})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-white/10 text-slate-400">
                <th className="py-2 px-3">Guardia</th>
                <th className="py-2 px-3">Planta</th>
                <th className="py-2 px-3">Equipo Serie</th>
                <th className="py-2 px-3">Firmado (Cd. Juárez)</th>
                <th className="py-2 px-3">Hash SHA-256</th>
                <th className="py-2 px-3">Acuse</th>
              </tr>
            </thead>
            <tbody>
              {manifiestos.map((m) => (
                <tr key={m.id} className="border-b border-white/5">
                  <td className="py-2 px-3 font-semibold text-white">{m.guardia_nombre} ({m.numero_empleado})</td>
                  <td className="py-2 px-3 text-slate-300">{m.planta_nombre || '—'}</td>
                  <td className="py-2 px-3 font-mono text-sky-300">{m.equipo_serie || '—'}</td>
                  <td className="py-2 px-3 font-mono text-slate-300">{m.firmado_at}</td>
                  <td className="py-2 px-3 font-mono text-[10px] text-slate-400">{m.hash_integridad.slice(0, 16)}…</td>
                  <td className="py-2 px-3">
                    <button
                      type="button"
                      onClick={() => void descargarAcusePdf(m)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-500/15 border border-orange-500/30 text-orange-300 hover:bg-orange-500/25 text-[11px] font-bold"
                    >
                      <FileText className="w-3.5 h-3.5" /> Acuse PDF
                    </button>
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
