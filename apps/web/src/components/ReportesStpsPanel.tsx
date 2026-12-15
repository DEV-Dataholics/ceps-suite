import { useEffect, useState } from 'react'
import { jsPDF } from 'jspdf'
import { ShieldCheck, FileSpreadsheet, FileText, AlertTriangle, Download, Filter } from 'lucide-react'
import { apiFetch } from '../lib/api'

interface Props {
  zonas: Array<{ id: number; codigo: string; nombre: string }>
  plantas: Array<{ id: number; zona_id?: number; codigo_planta: string; nombre: string }>
  perfil: string
}

interface Jornada {
  fecha: string
  planta: string
  turno: string
  entrada: string
  comida_30_min: string
  permisos_min: number
  salida: string
  horas_formato: string
  es_festivo_lft: boolean
}

interface EmpleadoR1 {
  empleado_id: number
  folio_rh: string
  nombre_completo: string
  punto_base: string
  jornadas: Jornada[]
  horas_ordinarias: string
  horas_festivo_lft: string
  horas_adicionales: string
  horas_totales: string
}

interface AnexoA {
  id: number
  serie_imei: string
  modelo: string
  linea_telefonica: string
  planta_asignada: string
  referencia_factura: string
}

interface AnexoB {
  id: number
  folio_rh: string
  trabajador: string
  firmado_at: string
  equipo_consigna: string
  codigo_verificacion: string
}

interface EmpleadoR2 {
  empleado_id: number
  folio_rh: string
  nombre_completo: string
  punto_base: string
  total_horas_reales: string
  horas_excedentes_59: string
  turnos_excedentes: Array<{
    fecha: string
    planta_cubierta: string
    clave_desglose: string
    tipo_excedente: string
    horas_turno: string
    horas_post_59: string
  }>
}

function getIsoWeek(): number {
  const now = new Date()
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
  const dayNum = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  return Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7)
}

export default function ReportesStpsPanel({ zonas, plantas, perfil }: Props) {
  const puedeVerR2 = perfil === 'NOMINAS_STPS' || perfil === 'ADMIN'
  const [subTab, setSubTab] = useState<'reporte1' | 'reporte2'>('reporte1')
  const [semana, setSemana] = useState<number>(getIsoWeek())
  const [anio, setAnio] = useState<number>(new Date().getFullYear())
  const [fechaInicio, setFechaInicio] = useState<string>('')
  const [fechaFin, setFechaFin] = useState<string>('')
  const [zonaId, setZonaId] = useState<string>('')
  const [plantaId, setPlantaId] = useState<string>('')
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState('')

  const [r1Data, setR1Data] = useState<{
    periodo: { semana: number; anio: number; fecha_inicio: string; fecha_fin: string }
    total_registros: number
    total_empleados: number
    empleados: EmpleadoR1[]
    anexo_a: AnexoA[]
    anexo_b: AnexoB[]
  } | null>(null)

  const [r2Data, setR2Data] = useState<{
    periodo: { semana: number; anio: number; fecha_inicio: string; fecha_fin: string }
    total_excedidos: number
    empleados: EmpleadoR2[]
  } | null>(null)

  useEffect(() => {
    if (!puedeVerR2 && subTab === 'reporte2') {
      setSubTab('reporte1')
    }
  }, [puedeVerR2, subTab])

  const buildQuery = () => {
    const p = new URLSearchParams()
    p.set('semana', String(semana))
    p.set('anio', String(anio))
    if (fechaInicio && fechaFin) {
      p.set('fecha_inicio', fechaInicio)
      p.set('fecha_fin', fechaFin)
    }
    if (zonaId) p.set('zona_id', zonaId)
    if (plantaId) p.set('planta_id', plantaId)
    return p.toString()
  }

  const cargarDatos = async () => {
    setCargando(true)
    setError('')
    try {
      const qs = buildQuery()
      const headers = { 'X-Ceps-Perfil': perfil }
      if (subTab === 'reporte1') {
        const res = await apiFetch(`/api/v1/reportes-stps/reporte1?${qs}`, { headers })
        const json = await res.json()
        if (!res.ok || !json.ok) throw new Error(json.error || 'Error cargando Reporte 1')
        setR1Data(json.data)
      } else if (puedeVerR2) {
        const res = await apiFetch(`/api/v1/reportes-stps/reporte2?${qs}`, { headers })
        const json = await res.json()
        if (!res.ok || !json.ok) throw new Error(json.error || 'Error cargando Reporte 2')
        setR2Data(json.data)
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error al consultar reportes STPS')
    } finally {
      setCargando(false)
    }
  }

  useEffect(() => {
    cargarDatos()
  }, [subTab, perfil])

  const descargarExcel = async (tipo: 'reporte1' | 'reporte2') => {
    try {
      const qs = buildQuery()
      const res = await apiFetch(`/api/v1/reportes-stps/export-excel?tipo=${tipo}&${qs}`, {
        headers: { 'X-Ceps-Perfil': perfil },
      })
      if (!res.ok) throw new Error('Error generando Excel')
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download =
        tipo === 'reporte2'
          ? `CEPS_Reporte2_Excedentes59h_Sem${semana}_${anio}.xlsx`
          : `CEPS_Reporte1_Oficial_STPS_Sem${semana}_${anio}.xlsx`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error al descargar Excel')
    }
  }

  const descargarPdfReporte1 = () => {
    if (!r1Data) return
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' })
    let y = 20
    const addHeader = () => {
      doc.setFillColor(15, 23, 42)
      doc.rect(0, 0, 279, 14, 'F')
      doc.setTextColor(255, 255, 255)
      doc.setFontSize(10)
      doc.text('CEPS CORPORATIVO · BITACORA OFICIAL LFT / STPS (REPORTE 1 INTEGRO)', 10, 9)
      doc.setFontSize(8)
      doc.text(
        `Semana ${r1Data.periodo.semana} (${r1Data.periodo.fecha_inicio} al ${r1Data.periodo.fecha_fin})`,
        210,
        9
      )
      doc.setTextColor(15, 23, 42)
      y = 22
    }
    const checkPage = (need = 10) => {
      if (y + need > 202) {
        doc.addPage()
        addHeader()
      }
    }

    addHeader()
    doc.setFontSize(9)
    doc.text(`Registros reales auditados: ${r1Data.total_registros} | Empleados: ${r1Data.total_empleados}`, 10, y)
    y += 7

    for (const emp of r1Data.empleados) {
      checkPage(16)
      doc.setFillColor(241, 245, 249)
      doc.rect(10, y - 4, 259, 7, 'F')
      doc.setFontSize(8.5)
      doc.text(
        `${emp.folio_rh} | ${emp.nombre_completo} (${emp.punto_base})  —  Ord: ${emp.horas_ordinarias} | Festivo LFT: ${emp.horas_festivo_lft} | Adic: ${emp.horas_adicionales}`,
        12,
        y
      )
      y += 6
      doc.setFontSize(7.5)
      for (const j of emp.jornadas) {
        checkPage(6)
        doc.text(
          `  ${j.fecha} | ${j.planta.slice(0, 28)} | ${j.turno} | Ent: ${j.entrada || '--'} | Com: ${j.comida_30_min} | Perm: ${j.permisos_min}m | Sal: ${j.salida || '--'} | Hrs: ${j.horas_formato}`,
          12,
          y
        )
        y += 4.5
      }
      y += 2
    }

    // Anexo A
    checkPage(20)
    y += 3
    doc.setFontSize(10)
    doc.text('ANEXO A — INVENTARIO DE EQUIPOS MOVILES EN CONSIGNA ACTIVOS', 10, y)
    y += 6
    doc.setFontSize(7.5)
    for (const a of r1Data.anexo_a) {
      checkPage(6)
      doc.text(
        `• Serie/IMEI: ${a.serie_imei} | Modelo: ${a.modelo} | Linea: ${a.linea_telefonica} | Planta: ${a.planta_asignada} | Factura: ${a.referencia_factura}`,
        12,
        y
      )
      y += 5
    }

    // Anexo B
    checkPage(20)
    y += 4
    doc.setFontSize(10)
    doc.text('ANEXO B — RELACION DE MANIFIESTOS LEGALES LFT FIRMADOS', 10, y)
    y += 6
    doc.setFontSize(7.5)
    if (r1Data.anexo_b.length === 0) {
      doc.text('Sin manifiestos firmados registrados en este corte.', 12, y)
    } else {
      for (const b of r1Data.anexo_b) {
        checkPage(6)
        doc.text(
          `• [${b.folio_rh}] ${b.trabajador} | Firma: ${b.firmado_at} | Equipo: ${b.equipo_consigna} | Hash: ${b.codigo_verificacion}`,
          12,
          y
        )
        y += 5
      }
    }

    const pages = doc.getNumberOfPages()
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i)
      doc.setFontSize(7)
      doc.setTextColor(100, 116, 139)
      doc.text(`Pagina ${i} de ${pages} · Documento Oficial LFT / STPS`, 10, 210)
    }
    doc.save(`CEPS_Reporte1_Oficial_STPS_Sem${r1Data.periodo.semana}_${r1Data.periodo.anio}.pdf`)
  }

  const descargarPdfReporte2 = () => {
    if (!r2Data || !puedeVerR2) return
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' })
    let y = 22
    doc.setFillColor(127, 29, 29)
    doc.rect(0, 0, 279, 14, 'F')
    doc.setTextColor(255, 255, 255)
    doc.setFontSize(10)
    doc.text('CEPS CORPORATIVO · EXTRACTO ADMINISTRATIVO DE EXCEDENTES (>59 HORAS) — REPORTE 2', 10, 9)
    doc.setTextColor(15, 23, 42)
    doc.setFontSize(9)
    doc.text(
      `Semana ${r2Data.periodo.semana} (${r2Data.periodo.fecha_inicio} al ${r2Data.periodo.fecha_fin}) | Personal excedido (>59h): ${r2Data.total_excedidos}`,
      10,
      y
    )
    y += 8

    for (const emp of r2Data.empleados) {
      if (y > 190) {
        doc.addPage()
        y = 20
      }
      doc.setFillColor(254, 242, 242)
      doc.rect(10, y - 4, 259, 7, 'F')
      doc.setFontSize(8.5)
      doc.text(
        `${emp.folio_rh} | ${emp.nombre_completo} (${emp.punto_base}) — Total Sem: ${emp.total_horas_reales}h | Excedente >59h: ${emp.horas_excedentes_59}h`,
        12,
        y
      )
      y += 6
      doc.setFontSize(7.5)
      for (const t of emp.turnos_excedentes) {
        if (y > 200) {
          doc.addPage()
          y = 20
        }
        doc.text(
          `  ${t.fecha} | ${t.planta_cubierta} | Clave: ${t.clave_desglose} | ${t.tipo_excedente} | Turno: ${t.horas_turno}h | Post-59h: ${t.horas_post_59}h`,
          12,
          y
        )
        y += 4.5
      }
      y += 2
    }
    doc.save(`CEPS_Reporte2_Excedentes59h_Sem${r2Data.periodo.semana}_${r2Data.periodo.anio}.pdf`)
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-slate-900" />
            <div>
              <h2 className="text-base font-bold text-slate-900">Reportes STPS y Cumplimiento LFT</h2>
              <p className="text-xs text-slate-500">
                Bitácora oficial íntegra LFT / STPS y extracto administrativo de excedentes (&gt;59h)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSubTab('reporte1')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                subTab === 'reporte1'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Reporte 1 — Bitácora Oficial LFT / STPS
            </button>
            {puedeVerR2 && (
              <button
                type="button"
                onClick={() => setSubTab('reporte2')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  subTab === 'reporte2'
                    ? 'bg-red-700 text-white'
                    : 'bg-red-50 text-red-700 hover:bg-red-100'
                }`}
              >
                Reporte 2 — Extracto Excedentes (&gt;59h)
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-6 gap-2 items-end bg-slate-50 p-3 rounded-lg border border-slate-200">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Semana Operativa</label>
            <select
              value={semana}
              onChange={(e) => setSemana(Number(e.target.value))}
              className="w-full rounded border border-slate-300 px-2 py-1.5 text-xs bg-white"
            >
              {Array.from({ length: 52 }, (_, i) => i + 1).map((w) => (
                <option key={w} value={w}>
                  Semana {w}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Fecha Inicio</label>
            <input
              type="date"
              value={fechaInicio}
              onChange={(e) => setFechaInicio(e.target.value)}
              className="w-full rounded border border-slate-300 px-2 py-1.5 text-xs bg-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Fecha Fin</label>
            <input
              type="date"
              value={fechaFin}
              onChange={(e) => setFechaFin(e.target.value)}
              className="w-full rounded border border-slate-300 px-2 py-1.5 text-xs bg-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Zona</label>
            <select
              value={zonaId}
              onChange={(e) => setZonaId(e.target.value)}
              className="w-full rounded border border-slate-300 px-2 py-1.5 text-xs bg-white"
            >
              <option value="">Todas las Zonas</option>
              {zonas.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.codigo} - {z.nombre}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Planta</label>
            <select
              value={plantaId}
              onChange={(e) => setPlantaId(e.target.value)}
              className="w-full rounded border border-slate-300 px-2 py-1.5 text-xs bg-white"
            >
              <option value="">Todas las Plantas</option>
              {plantas.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.codigo_planta} - {p.nombre}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={cargarDatos}
            className="flex items-center justify-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white px-3 py-1.5 rounded text-xs font-semibold"
          >
            <Filter className="w-3.5 h-3.5" />
            {cargando ? 'Cargando...' : 'Consultar'}
          </button>
        </div>

        {error && (
          <div className="mt-3 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{error}</div>
        )}
      </div>

      {subTab === 'reporte1' && r1Data && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="text-xs text-slate-600">
                <span className="font-bold text-slate-900">100% Íntegro LFT / STPS</span> · Semana {r1Data.periodo.semana} ({r1Data.periodo.fecha_inicio} al {r1Data.periodo.fecha_fin}) · {r1Data.total_empleados} trabajadores · {r1Data.total_registros} checadas reales
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => descargarExcel('reporte1')}
                  className="inline-flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white px-3 py-1.5 rounded-lg text-xs font-semibold"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" /> Descargar Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={descargarPdfReporte1}
                  className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white px-3 py-1.5 rounded-lg text-xs font-semibold"
                >
                  <FileText className="w-3.5 h-3.5" /> Descargar PDF Oficial Multipágina
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 text-left border-b border-slate-200">
                    <th className="p-2">Folio RH</th>
                    <th className="p-2">Nombre Completo</th>
                    <th className="p-2">Punto Base</th>
                    <th className="p-2">Fecha</th>
                    <th className="p-2">Planta</th>
                    <th className="p-2">Turno</th>
                    <th className="p-2">Entrada</th>
                    <th className="p-2">Comida 30m</th>
                    <th className="p-2">Permisos</th>
                    <th className="p-2">Salida</th>
                    <th className="p-2">Ord Sem</th>
                    <th className="p-2">Festivo LFT</th>
                    <th className="p-2">Adicionales</th>
                  </tr>
                </thead>
                <tbody>
                  {r1Data.empleados.length === 0 ? (
                    <tr>
                      <td colSpan={13} className="p-4 text-center text-slate-500">
                        No se encontraron asistencias en el periodo seleccionado.
                      </td>
                    </tr>
                  ) : (
                    r1Data.empleados.flatMap((emp) =>
                      emp.jornadas.map((j, idx) => (
                        <tr key={`${emp.empleado_id}-${idx}`} className="border-b border-slate-100 hover:bg-slate-50">
                          <td className="p-2 font-mono">{emp.folio_rh}</td>
                          <td className="p-2 font-medium text-slate-900">{emp.nombre_completo}</td>
                          <td className="p-2 text-slate-600">{emp.punto_base}</td>
                          <td className="p-2 font-mono">{j.fecha}</td>
                          <td className="p-2">{j.planta}</td>
                          <td className="p-2">{j.turno}</td>
                          <td className="p-2 font-mono">{j.entrada || '--'}</td>
                          <td className="p-2">{j.comida_30_min}</td>
                          <td className="p-2">{j.permisos_min} min</td>
                          <td className="p-2 font-mono">{j.salida || '--'}</td>
                          <td className="p-2 font-semibold">{emp.horas_ordinarias}</td>
                          <td className="p-2 font-semibold text-amber-700">{emp.horas_festivo_lft}</td>
                          <td className="p-2 font-semibold text-blue-700">{emp.horas_adicionales}</td>
                        </tr>
                      ))
                    )
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Anexo A */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900 mb-2">
              Anexo A — Inventario de Equipos Móviles en Consigna Activos ({r1Data.anexo_a.length})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-left border-b border-slate-200">
                    <th className="p-2">Serie / IMEI</th>
                    <th className="p-2">Modelo</th>
                    <th className="p-2">Línea</th>
                    <th className="p-2">Planta Asignada</th>
                    <th className="p-2">Referencia Factura</th>
                  </tr>
                </thead>
                <tbody>
                  {r1Data.anexo_a.map((a) => (
                    <tr key={a.id} className="border-b border-slate-100">
                      <td className="p-2 font-mono">{a.serie_imei}</td>
                      <td className="p-2">{a.modelo}</td>
                      <td className="p-2">{a.linea_telefonica}</td>
                      <td className="p-2">{a.planta_asignada}</td>
                      <td className="p-2">{a.referencia_factura}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Anexo B */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900 mb-2">
              Anexo B — Relación de Manifiestos Legales LFT Firmados ({r1Data.anexo_b.length})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-left border-b border-slate-200">
                    <th className="p-2">Folio RH</th>
                    <th className="p-2">Trabajador</th>
                    <th className="p-2">Fecha y Hora de Firma</th>
                    <th className="p-2">Equipo en Consigna</th>
                    <th className="p-2">Código Único de Verificación</th>
                  </tr>
                </thead>
                <tbody>
                  {r1Data.anexo_b.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-3 text-center text-slate-500">
                        Sin manifiestos legales firmados registrados en este corte.
                      </td>
                    </tr>
                  ) : (
                    r1Data.anexo_b.map((b) => (
                      <tr key={b.id} className="border-b border-slate-100">
                        <td className="p-2 font-mono">{b.folio_rh}</td>
                        <td className="p-2 font-medium">{b.trabajador}</td>
                        <td className="p-2 font-mono">{b.firmado_at}</td>
                        <td className="p-2">{b.equipo_consigna}</td>
                        <td className="p-2 font-mono text-[11px]">{b.codigo_verificacion}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {subTab === 'reporte2' && puedeVerR2 && r2Data && (
        <div className="bg-white rounded-xl border border-red-200 p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-red-900">
              <AlertTriangle className="w-4 h-4 text-red-600" />
              <span>
                <strong>Extracto Administrativo (&gt;59:00h)</strong> · {r2Data.total_excedidos} empleados con acumulado semanal mayor a 59 horas
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => descargarExcel('reporte2')}
                className="inline-flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white px-3 py-1.5 rounded-lg text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" /> Descargar Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={descargarPdfReporte2}
                className="inline-flex items-center gap-1.5 bg-red-700 hover:bg-red-800 text-white px-3 py-1.5 rounded-lg text-xs font-semibold"
              >
                <FileText className="w-3.5 h-3.5" /> Descargar PDF Ejecutivo
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-red-50 text-red-900 text-left border-b border-red-200">
                  <th className="p-2">Folio RH</th>
                  <th className="p-2">Nombre Completo</th>
                  <th className="p-2">Punto Base</th>
                  <th className="p-2">Total Horas Reales</th>
                  <th className="p-2">Horas Excedentes (&gt;59h)</th>
                  <th className="p-2">Desglose Turnos Post-59h (Fecha · Planta · Clave · DT / /)</th>
                </tr>
              </thead>
              <tbody>
                {r2Data.empleados.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-4 text-center text-slate-500">
                      Ningún trabajador superó las 59:00 horas en el periodo seleccionado.
                    </td>
                  </tr>
                ) : (
                  r2Data.empleados.map((emp) => (
                    <tr key={emp.empleado_id} className="border-b border-slate-100 align-top">
                      <td className="p-2 font-mono">{emp.folio_rh}</td>
                      <td className="p-2 font-semibold text-slate-900">{emp.nombre_completo}</td>
                      <td className="p-2">{emp.punto_base}</td>
                      <td className="p-2 font-bold text-red-700">{emp.total_horas_reales}</td>
                      <td className="p-2 font-bold text-red-800">{emp.horas_excedentes_59}</td>
                      <td className="p-2 space-y-1">
                        {emp.turnos_excedentes.map((t, i) => (
                          <div key={i} className="text-[11px] bg-slate-50 px-2 py-1 rounded border border-slate-200">
                            <span className="font-mono font-semibold">{t.fecha}</span> · {t.planta_cubierta} ·{' '}
                            <span className="font-mono font-bold text-slate-900">{t.clave_desglose}</span> ·{' '}
                            <span className="font-semibold text-red-700">{t.tipo_excedente}</span> ({t.horas_post_59}h)
                          </div>
                        ))}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
