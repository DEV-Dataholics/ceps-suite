import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, FileText, Plus, Search, Smartphone, ShieldCheck } from 'lucide-react'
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
  solo_qr?: number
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

const MANIFIESTOS_PER_PAGE = 25

export function EquiposConsignaPanel({ plantas, readOnly = false }: { plantas: PlantaOption[]; readOnly?: boolean }) {
  const [equipos, setEquipos] = useState<EquipoRow[]>([])
  const [manifiestos, setManifiestos] = useState<ManifiestoRow[]>([])
  const [authorizedToken, setAuthorizedToken] = useState<string>(() => localStorage.getItem('ceps_device_token') || '')
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')

  const [serie, setSerie] = useState('')
  const [marca, setMarca] = useState('')
  const [linea, setLinea] = useState('')
  const [plantaQuery, setPlantaQuery] = useState('')
  const [plantaId, setPlantaId] = useState<string>(plantas[0] ? String(plantas[0].id) : '')
  const [factura, setFactura] = useState('')
  const [estatus] = useState<'Activo' | 'Mantenimiento' | 'Baja'>('Activo')
  const [soloQr, setSoloQr] = useState(false)

  const [equipoPlantaFiltro, setEquipoPlantaFiltro] = useState<string>('TODAS')
  const [equipoPlantaSearch, setEquipoPlantaSearch] = useState('')

  const [manifSearch, setManifSearch] = useState('')
  const [manifPlantaFiltro, setManifPlantaFiltro] = useState<string>('TODAS')
  const [manifPage, setManifPage] = useState(1)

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

  const plantasFormFiltradas = useMemo(() => {
    const q = plantaQuery.trim().toLowerCase()
    if (!q) return plantas
    return plantas.filter(
      (p) =>
        p.codigo_planta.toLowerCase().includes(q) ||
        p.nombre.toLowerCase().includes(q) ||
        p.zona_nombre.toLowerCase().includes(q)
    )
  }, [plantas, plantaQuery])

  useEffect(() => {
    if (plantasFormFiltradas.length > 0 && !plantasFormFiltradas.some((p) => String(p.id) === plantaId)) {
      setPlantaId(String(plantasFormFiltradas[0].id))
    }
  }, [plantasFormFiltradas, plantaId])

  const plantasFiltroTabla = useMemo(() => {
    const q = equipoPlantaSearch.trim().toLowerCase()
    if (!q) return plantas
    return plantas.filter(
      (p) => p.codigo_planta.toLowerCase().includes(q) || p.nombre.toLowerCase().includes(q)
    )
  }, [plantas, equipoPlantaSearch])

  const equiposFiltrados = useMemo(() => {
    return equipos.filter((eq) => {
      if (equipoPlantaFiltro !== 'TODAS') {
        const target = plantas.find((p) => String(p.id) === equipoPlantaFiltro)
        const matchId = eq.planta_id !== null && String(eq.planta_id) === equipoPlantaFiltro
        const matchName = target && eq.planta_nombre === target.nombre
        if (!matchId && !matchName) return false
      }
      const q = equipoPlantaSearch.trim().toLowerCase()
      if (q && equipoPlantaFiltro === 'TODAS') {
        const hay = `${eq.planta_nombre || ''} ${eq.serie_imei} ${eq.marca_modelo}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [equipos, equipoPlantaFiltro, equipoPlantaSearch, plantas])

  const manifiestosFiltrados = useMemo(() => {
    const q = manifSearch.trim().toLowerCase()
    return manifiestos.filter((m) => {
      if (manifPlantaFiltro !== 'TODAS' && (m.planta_nombre || '') !== manifPlantaFiltro) return false
      if (!q) return true
      return (
        m.guardia_nombre.toLowerCase().includes(q) ||
        m.numero_empleado.toLowerCase().includes(q) ||
        (m.planta_nombre || '').toLowerCase().includes(q) ||
        (m.equipo_serie || '').toLowerCase().includes(q)
      )
    })
  }, [manifiestos, manifSearch, manifPlantaFiltro])

  useEffect(() => {
    setManifPage(1)
  }, [manifSearch, manifPlantaFiltro])

  const totalManifPages = Math.max(1, Math.ceil(manifiestosFiltrados.length / MANIFIESTOS_PER_PAGE))
  const safeManifPage = Math.min(manifPage, totalManifPages)
  const manifStart = (safeManifPage - 1) * MANIFIESTOS_PER_PAGE
  const manifPaginados = manifiestosFiltrados.slice(manifStart, manifStart + MANIFIESTOS_PER_PAGE)

  const plantasManifiestos = useMemo(() => {
    const set = new Set<string>()
    manifiestos.forEach((m) => {
      if (m.planta_nombre) set.add(m.planta_nombre)
    })
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [manifiestos])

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
          solo_qr: soloQr ? 1 : 0,
        }),
      })
      const d = await r.json()
      if (!r.ok || d.status !== 'ok') throw new Error(d.message || 'No se pudo registrar equipo')
      setMsg(`Equipo '${serie.trim()}' registrado en consigna.`)
      setSerie('')
      setMarca('')
      setLinea('')
      setFactura('')
      setSoloQr(false)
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

  const actualizarSoloQr = async (id: number, val: boolean) => {
    await apiFetch(`/api/v1/equipos-consigna/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ solo_qr: val ? 1 : 0 }),
    })
    await cargar()
  }

  const autorizarNavegador = (token: string) => {
    localStorage.setItem('ceps_device_token', token)
    setAuthorizedToken(token)
    setMsg('Este dispositivo quedó vinculado como equipo oficial de caseta.')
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
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-5 h-5 text-sky-400" />
            <div>
              <span className="text-[11px] font-mono uppercase tracking-widest text-sky-400">Inspección STPS · Cero Biometría</span>
              <h2 className="text-lg font-extrabold text-white">Equipos Móviles en Consigna ({equiposFiltrados.length})</h2>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={equipoPlantaSearch}
                onChange={(e) => setEquipoPlantaSearch(e.target.value)}
                placeholder="Filtrar planta (Ej. 84.7, BRP, 141...)"
                className="rounded-xl border border-white/10 bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-white w-56"
              />
            </div>
            <select
              value={equipoPlantaFiltro}
              onChange={(e) => setEquipoPlantaFiltro(e.target.value)}
              className="rounded-xl border border-white/10 bg-slate-950 px-3 py-1.5 text-xs text-white max-w-[220px]"
            >
              <option value="TODAS">Todas las plantas</option>
              {plantasFiltroTabla.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {p.codigo_planta} · {p.nombre}
                </option>
              ))}
            </select>
          </div>
        </div>

        {err && <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-300">{err}</div>}
        {msg && <div className="mb-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-300">{msg}</div>}

        {!readOnly && (
        <form onSubmit={(e) => void crearEquipo(e)} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5 mb-5 p-4 rounded-xl bg-slate-950/60 border border-white/10">
          <input type="text" required placeholder="Serie / IMEI *" value={serie} onChange={(e) => setSerie(e.target.value)} className="rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-xs text-white" />
          <input type="text" required placeholder="Marca y Modelo *" value={marca} onChange={(e) => setMarca(e.target.value)} className="rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-xs text-white" />
          <input type="text" placeholder="No. Línea" value={linea} onChange={(e) => setLinea(e.target.value)} className="rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-xs text-white" />
          <input
            type="text"
            placeholder="Buscar planta (Ej. 84.7, BRP...)"
            value={plantaQuery}
            onChange={(e) => setPlantaQuery(e.target.value)}
            className="rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-xs text-white"
          />
          <select value={plantaId} onChange={(e) => setPlantaId(e.target.value)} className="rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-xs text-white">
            {plantasFormFiltradas.map((p) => (
              <option key={p.id} value={p.id}>{p.codigo_planta} · {p.nombre}</option>
            ))}
          </select>
          <input type="text" placeholder="Ref. Factura" value={factura} onChange={(e) => setFactura(e.target.value)} className="rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-xs text-white" />
          <button type="submit" className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 px-3 py-2 text-xs font-bold text-white">
            <Plus className="w-4 h-4" /> Registrar Equipo
          </button>
          <label className="sm:col-span-2 lg:col-span-7 flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={soloQr}
              onChange={(e) => setSoloQr(e.target.checked)}
              className="rounded border-white/20"
            />
            <span>Solo escaneo de gafete QR (oculta búsqueda manual y apoyo en Modo Caseta)</span>
          </label>
        </form>
        )}

        {/* Mobile Cards (< 768px) */}
        <div className="md:hidden space-y-2.5">
          {equiposFiltrados.map((eq) => {
            const isThis = authorizedToken === eq.device_token
            return (
              <div key={eq.id} className="rounded-xl border border-white/10 bg-slate-950/60 p-3.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono font-bold text-xs text-sky-300">{eq.serie_imei}</div>
                    <div className="text-sm font-bold text-white">{eq.marca_modelo}</div>
                  </div>
                  {readOnly ? (
                    <span className="px-2 py-1 rounded-lg bg-white/5 text-slate-300 text-[11px] font-semibold">{eq.estatus}</span>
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
                </div>
                <div className="text-xs text-slate-300">Planta: <span className="text-white font-semibold">{eq.planta_nombre || '—'}</span></div>
                <div className="text-[11px] text-slate-400">Línea / Factura: {eq.numero_linea || '—'} · {eq.referencia_factura || '—'}</div>
                {!readOnly && (
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Number(eq.solo_qr) === 1}
                      onChange={(e) => void actualizarSoloQr(eq.id, e.target.checked)}
                      className="rounded border-white/20"
                    />
                    <span>Solo escaneo de gafete QR</span>
                  </label>
                )}
                {!readOnly && (
                  <div className="pt-1">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">Dispositivo de Caseta</div>
                    <button
                      type="button"
                      onClick={() => autorizarNavegador(eq.device_token)}
                      className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border ${
                        isThis ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300' : 'border-sky-500/30 text-sky-300 hover:bg-sky-500/15'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {isThis ? 'Vinculado en este equipo' : 'Vincular este dispositivo'}
                    </button>
                  </div>
                )}
              </div>
            )
          })}
          {equiposFiltrados.length === 0 && (
            <div className="text-center py-6 text-xs text-slate-400">No hay equipos registrados para este filtro.</div>
          )}
        </div>

        {/* Desktop Table (>= 768px) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-white/10 text-slate-400">
                <th className="py-2 px-3">Serie / IMEI</th>
                <th className="py-2 px-3">Marca y Modelo</th>
                <th className="py-2 px-3">Planta</th>
                <th className="py-2 px-3">Línea / Factura</th>
                <th className="py-2 px-3">Estatus</th>
                <th className="py-2 px-3">Solo QR</th>
                {!readOnly && <th className="py-2 px-3">Dispositivo de Caseta</th>}
              </tr>
            </thead>
            <tbody>
              {equiposFiltrados.map((eq) => {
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
                    <td className="py-2 px-3">
                      {readOnly ? (
                        <span className="text-slate-300 font-semibold">{Number(eq.solo_qr) === 1 ? 'Solo QR' : 'Completo'}</span>
                      ) : (
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Number(eq.solo_qr) === 1}
                            onChange={(e) => void actualizarSoloQr(eq.id, e.target.checked)}
                            className="rounded border-white/20"
                          />
                          <span>Solo escaneo de gafete QR</span>
                        </label>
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
                        {isThis ? 'Vinculado en este equipo' : 'Vincular este dispositivo'}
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
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <h3 className="text-base font-extrabold text-white">Manifiestos Legales LFT Firmados ({manifiestosFiltrados.length})</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:flex-initial">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={manifSearch}
                onChange={(e) => setManifSearch(e.target.value)}
                placeholder="Buscar por guardia, No. empleado, planta o serie..."
                className="w-full sm:w-72 rounded-xl border border-white/10 bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-white"
              />
            </div>
            <select
              value={manifPlantaFiltro}
              onChange={(e) => setManifPlantaFiltro(e.target.value)}
              className="rounded-xl border border-white/10 bg-slate-950 px-3 py-1.5 text-xs text-white max-w-[220px]"
            >
              <option value="TODAS">Todas las plantas</option>
              {plantasManifiestos.map((pl) => (
                <option key={pl} value={pl}>{pl}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Mobile Cards (< 768px) */}
        <div className="md:hidden space-y-2.5">
          {manifPaginados.map((m) => (
            <div key={m.id} className="rounded-xl border border-white/10 bg-slate-950/60 p-3.5 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-white">{m.guardia_nombre}</div>
                  <div className="text-[11px] font-mono text-sky-300">No. {m.numero_empleado}</div>
                </div>
                <span className="text-[10px] font-mono text-slate-400">{m.firmado_at}</span>
              </div>
              <div className="text-xs text-slate-300">Planta: <span className="text-white font-semibold">{m.planta_nombre || '—'}</span></div>
              <div className="text-[11px] font-mono text-slate-400">Serie: {m.equipo_serie || '—'} · SHA: {m.hash_integridad.slice(0, 14)}…</div>
              <button
                type="button"
                onClick={() => void descargarAcusePdf(m)}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-orange-500/15 border border-orange-500/30 text-orange-300 hover:bg-orange-500/25 text-xs font-bold"
              >
                <FileText className="w-4 h-4" /> Acuse PDF
              </button>
            </div>
          ))}
          {manifPaginados.length === 0 && (
            <div className="text-center py-6 text-xs text-slate-400">Sin manifiestos que coincidan con el filtro.</div>
          )}
        </div>

        {/* Desktop Table (>= 768px) */}
        <div className="hidden md:block overflow-x-auto">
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
              {manifPaginados.map((m) => (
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

        {/* Pagination */}
        <div className="mt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-slate-400">
          <div>
            {manifiestosFiltrados.length === 0
              ? 'Mostrando 0–0 de 0 manifiestos'
              : `Mostrando ${manifStart + 1}–${Math.min(manifStart + MANIFIESTOS_PER_PAGE, manifiestosFiltrados.length)} de ${manifiestosFiltrados.length} manifiestos`}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safeManifPage <= 1}
              onClick={() => setManifPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg border border-white/10 bg-slate-950 text-white disabled:opacity-40"
            >
              Anterior
            </button>
            <span className="font-mono text-slate-300">Página {safeManifPage} / {totalManifPages}</span>
            <button
              type="button"
              disabled={safeManifPage >= totalManifPages}
              onClick={() => setManifPage((p) => Math.min(totalManifPages, p + 1))}
              className="px-3 py-1.5 rounded-lg border border-white/10 bg-slate-950 text-white disabled:opacity-40"
            >
              Siguiente
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
