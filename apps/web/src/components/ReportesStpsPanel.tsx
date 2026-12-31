import { getJuarezIsoWeekAndYear, getIsoWeeksInYear } from '../lib/juarezDate'
import { useEffect, useState } from 'react'
import { jsPDF } from 'jspdf'
import { ShieldCheck, FileSpreadsheet, FileText, AlertTriangle, Download, Filter } from 'lucide-react'
import { apiFetch } from '../lib/api'
import {
  loadCepsLogoDataUrl,
  drawCepsLetterhead,
  drawKpiStrip,
  drawAlignedTable,
  drawSignatureBlock,
  addPageFooters,
  formatJuarezTimestamp,
} from '../lib/cepsPdf'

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
  planta_nombre?: string
  latitud?: string | null
  longitud?: string | null
  firma_base64?: string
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
  const [semana, setSemana] = useState<number>(() => getJuarezIsoWeekAndYear().semana)
  const [anio, setAnio] = useState<number>(() => getJuarezIsoWeekAndYear().anio)
  const [fechaInicio, setFechaInicio] = useState<string>('')
  const [fechaFin, setFechaFin] = useState<string>('')
  const [zonaId, setZonaId] = useState<string>('')
  const [plantaId, setPlantaId] = useState<string>('')
  const [plantaSearch, setPlantaSearch] = useState<string>('')
  const [r1Search, setR1Search] = useState('')
  const [r1Pagina, setR1Pagina] = useState(1)
  const [anexoBSearch, setAnexoBSearch] = useState('')
  const [anexoBPagina, setAnexoBPagina] = useState(1)
  const [generandoAcuses, setGenerandoAcuses] = useState(false)
  const STPS_POR_PAGINA = 25
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState('')

  const plantasFiltradas = plantas.filter((pl) => {
    if (zonaId && String(pl.zona_id || '') !== zonaId) return false
    const q = plantaSearch.trim().toLowerCase()
    if (!q) return true
    return `${pl.codigo_planta} ${pl.nombre}`.toLowerCase().includes(q)
  })

  const [r1Data, setR1Data] = useState<{
    periodo: { semana: number; anio: number; fecha_inicio: string; fecha_fin: string; planta_label?: string }
    total_registros: number
    total_empleados: number
    empleados: EmpleadoR1[]
    anexo_a: AnexoA[]
    anexo_b: AnexoB[]
  } | null>(null)

  const [r2Data, setR2Data] = useState<{
    periodo: { semana: number; anio: number; fecha_inicio: string; fecha_fin: string; planta_label?: string }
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

  const cargarDatos = async (targetTab: 'reporte1' | 'reporte2' = subTab) => {
    setCargando(true)
    setError('')
    try {
      const qs = buildQuery()
      if (targetTab === 'reporte1') {
        const res = await apiFetch(`/api/v1/reportes-stps/reporte1?${qs}`)
        const json = await res.json()
        if (!res.ok || !json.ok) throw new Error(json.error || 'Error cargando Reporte 1')
        setR1Data(json.data)
        return json.data
      } else if (puedeVerR2) {
        const res = await apiFetch(`/api/v1/reportes-stps/reporte2?${qs}`)
        const json = await res.json()
        if (!res.ok || !json.ok) throw new Error(json.error || 'Error cargando Reporte 2')
        setR2Data(json.data)
        return json.data
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error al consultar reportes STPS')
    } finally {
      setCargando(false)
    }
    return null
  }

  useEffect(() => {
    if ((fechaInicio && !fechaFin) || (!fechaInicio && fechaFin)) return
    void cargarDatos()
  }, [subTab, perfil, anio, semana, fechaInicio, fechaFin, zonaId, plantaId])

  const descargarExcel = async (tipo: 'reporte1' | 'reporte2') => {
    try {
      const qs = buildQuery()
      const res = await apiFetch(`/api/v1/reportes-stps/export-excel?tipo=${tipo}&${qs}`)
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


  const drawAcusePage = (
    doc: any,
    logo: string | null,
    b: AnexoB,
    helpers: {
      drawCepsLetterhead: any
      drawAlignedTable: any
      drawSignatureBlock: any
      formatJuarezTimestamp: any
    }
  ) => {
    const addHeader = () =>
      helpers.drawCepsLetterhead(doc, logo, {
        title: 'ACUSE INDIVIDUAL DE MANIFIESTO LEGAL LFT',
        subtitle: 'Inspección STPS · Uso de Equipo Móvil en Consigna (Cero Biometría)',
        rightLines: [
          `Folio RH: ${b.folio_rh}`,
          `Firma: ${b.firmado_at}`,
          `Emitido: ${helpers.formatJuarezTimestamp()}`,
        ],
      })

    let y = addHeader()
    y = helpers.drawAlignedTable(
      doc,
      y,
      [
        { header: 'Concepto', width: 58 },
        { header: 'Detalle Oficial Registrado', width: 138 },
      ],
      [
        ['Guardia / Trabajador', `${b.trabajador} (${b.folio_rh})`],
        ['Planta Asignada', b.planta_nombre || 'Sin asignar'],
        ['Fecha y Hora Oficial (Cd. Juárez)', b.firmado_at],
        ['Equipo en Consigna (Serie/IMEI)', b.equipo_consigna || 'N/A'],
        ['Coordenadas GPS', b.latitud && b.longitud ? `${b.latitud}, ${b.longitud}` : 'No capturadas'],
        ['Código de Verificación SHA-256', b.codigo_verificacion],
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
    if (b.firma_base64?.startsWith('data:image/')) {
      doc.addImage(b.firma_base64, 'PNG', 14, y + 8, 82, 26)
    }

    y += 45
    helpers.drawSignatureBlock(doc, y, addHeader)
  }

  const descargarAcuseIndividual = async (b: AnexoB) => {
    setGenerandoAcuses(true)
    try {
      const { jsPDF } = await import('jspdf')
      const helpers = await import('../lib/cepsPdf')
      const logo = await helpers.loadCepsLogoDataUrl()
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' })
      drawAcusePage(doc, logo, b, helpers)
      helpers.addPageFooters(doc)
      doc.save(`Acuse_LFT_${b.folio_rh}.pdf`)
    } finally {
      setGenerandoAcuses(false)
    }
  }

  const descargarAcusesLote = async (items: AnexoB[]) => {
    if (items.length === 0) return
    setGenerandoAcuses(true)
    try {
      const { jsPDF } = await import('jspdf')
      const helpers = await import('../lib/cepsPdf')
      const logo = await helpers.loadCepsLogoDataUrl()
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' })
      items.forEach((b, idx) => {
        if (idx > 0) doc.addPage()
        drawAcusePage(doc, logo, b, helpers)
      })
      helpers.addPageFooters(doc)
      doc.save(`Acuses_LFT_Lote_Sem${r1Data?.periodo.semana || ''}_${r1Data?.periodo.anio || ''}.pdf`)
    } finally {
      setGenerandoAcuses(false)
    }
  }

  const descargarPdfReporte1 = async () => {
    const fresh = (await cargarDatos('reporte1')) || r1Data
    if (!fresh) return
    const r1 = fresh as NonNullable<typeof r1Data>
    const plSel = plantas.find((pl) => String(pl.id) === plantaId)
    const plantaTxt = r1.periodo.planta_label || (plSel ? `${plSel.codigo_planta} - ${plSel.nombre}` : 'Todas las Plantas')
    const logo = await loadCepsLogoDataUrl()
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' })
    const emitido = formatJuarezTimestamp()

    const addHeader = () =>
      drawCepsLetterhead(doc, logo, {
        title: 'REPORTE 1 — BITÁCORA OFICIAL LFT / STPS',
        subtitle: `Planta: ${plantaTxt} · Periodo: ${r1.periodo.fecha_inicio} al ${r1.periodo.fecha_fin}`,
        rightLines: [
          `Planta: ${plantaTxt}`,
          `Semana Operativa: ${r1.periodo.semana} (${r1.periodo.anio})`,
          `Periodo: ${r1.periodo.fecha_inicio} al ${r1.periodo.fecha_fin}`,
          `Emitido Cd. Juárez: ${emitido}`,
        ],
      })

    let y = addHeader()

    // Executive KPI Strip
    const sumMinutes = (vals: string[]) => {
      let mins = 0
      for (const v of vals) {
        const parts = (v || '0:0').split(':')
        mins += (parseInt(parts[0] || '0', 10) || 0) * 60 + (parseInt(parts[1] || '0', 10) || 0)
      }
      return `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}h`
    }
    const ordTotal = sumMinutes(r1.empleados.map((e) => e.horas_ordinarias))
    const festTotal = sumMinutes(r1.empleados.map((e) => e.horas_festivo_lft))
    const adicTotal = sumMinutes(r1.empleados.map((e) => e.horas_adicionales))

    y = drawKpiStrip(doc, y, [
      { label: 'Empleados Auditados', value: String(r1.total_empleados), accent: [10, 22, 43] },
      { label: 'Jornadas Reales', value: String(r1.total_registros), accent: [14, 165, 233] },
      { label: 'Horas Ordinarias', value: ordTotal, accent: [16, 185, 129] },
      { label: 'Horas Festivo LFT', value: festTotal, accent: [212, 175, 55] },
      { label: 'Horas Adicionales', value: adicTotal, accent: [59, 130, 246] },
    ])

    const r1Cols = [
      { header: 'Folio RH', width: 20 },
      { header: 'Trabajador', width: 46 },
      { header: 'Punto Base', width: 30 },
      { header: 'Fecha', width: 21 },
      { header: 'Planta', width: 36 },
      { header: 'Turno', width: 24 },
      { header: 'Ent.', width: 14, align: 'center' as const },
      { header: 'Com.', width: 13, align: 'center' as const },
      { header: 'Perm.', width: 13, align: 'center' as const },
      { header: 'Sal.', width: 14, align: 'center' as const },
      { header: 'Ord / Fest / Adic', width: 28, align: 'right' as const },
    ]
    const r1Rows: string[][] = []
    for (const emp of r1.empleados) {
      if (emp.jornadas.length === 0) {
        r1Rows.push([
          emp.folio_rh,
          emp.nombre_completo,
          emp.punto_base,
          '--',
          '--',
          '--',
          '--',
          '--',
          '0m',
          '--',
          `${emp.horas_ordinarias} / ${emp.horas_festivo_lft} / ${emp.horas_adicionales}`,
        ])
      } else {
        emp.jornadas.forEach((j, idx) => {
          r1Rows.push([
            idx === 0 ? emp.folio_rh : '',
            idx === 0 ? emp.nombre_completo : '',
            idx === 0 ? emp.punto_base : '',
            j.fecha,
            j.planta,
            j.turno,
            j.entrada || '--',
            j.comida_30_min || '--',
            `${j.permisos_min}m`,
            j.salida || '--',
            idx === 0 ? `${emp.horas_ordinarias} / ${emp.horas_festivo_lft} / ${emp.horas_adicionales}` : j.horas_formato,
          ])
        })
      }
    }
    y = drawAlignedTable(doc, y, r1Cols, r1Rows.length ? r1Rows : [['--', 'Sin asistencias registradas', '', '', '', '', '', '', '', '', '']], addHeader)

    // Anexo A
    if (y > 175) {
      doc.addPage()
      y = addHeader()
    }
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9.5)
    doc.setTextColor(10, 22, 43)
    doc.text('ANEXO A — INVENTARIO DE EQUIPOS MÓVILES EN CONSIGNA ACTIVOS', 10, y + 2)
    y += 5
    y = drawAlignedTable(
      doc,
      y,
      [
        { header: 'Serie / IMEI', width: 52 },
        { header: 'Modelo', width: 54 },
        { header: 'Línea Telefónica', width: 38 },
        { header: 'Planta Asignada', width: 65 },
        { header: 'Referencia Factura', width: 50 },
      ],
      r1.anexo_a.length
        ? r1.anexo_a.map((a) => [a.serie_imei, a.modelo, a.linea_telefonica, a.planta_asignada, a.referencia_factura])
        : [['--', 'Sin equipos en consigna activos', '--', '--', '--']],
      addHeader
    )

    // Anexo B
    if (y > 175) {
      doc.addPage()
      y = addHeader()
    }
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9.5)
    doc.setTextColor(10, 22, 43)
    doc.text('ANEXO B — RELACIÓN DE MANIFIESTOS LEGALES LFT FIRMADOS', 10, y + 2)
    y += 5
    y = drawAlignedTable(
      doc,
      y,
      [
        { header: 'Folio RH', width: 26 },
        { header: 'Trabajador', width: 66 },
        { header: 'Fecha y Hora de Firma', width: 42 },
        { header: 'Equipo en Consigna', width: 56 },
        { header: 'Código de Verificación SHA-256', width: 69 },
      ],
      r1.anexo_b.length
        ? r1.anexo_b.map((b) => [b.folio_rh, b.trabajador, b.firmado_at, b.equipo_consigna, b.codigo_verificacion])
        : [['--', 'Sin manifiestos legales firmados en este corte', '--', '--', '--']],
      addHeader
    )

    drawSignatureBlock(doc, y, addHeader)
    addPageFooters(doc)
    doc.save(`CEPS_Reporte1_Oficial_STPS_Sem${r1.periodo.semana}_${r1.periodo.anio}.pdf`)
  }

  const descargarPdfReporte2 = async () => {
    if (!puedeVerR2) return
    const fresh2 = (await cargarDatos('reporte2')) || r2Data
    if (!fresh2) return
    const r2 = fresh2 as NonNullable<typeof r2Data>
    const plSel = plantas.find((pl) => String(pl.id) === plantaId)
    const plantaTxt = r2.periodo.planta_label || (plSel ? `${plSel.codigo_planta} - ${plSel.nombre}` : 'Todas las Plantas')
    const logo = await loadCepsLogoDataUrl()
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' })
    const emitido = formatJuarezTimestamp()

    const addHeader = () =>
      drawCepsLetterhead(doc, logo, {
        title: 'REPORTE 2 — EXTRACTO ADMINISTRATIVO DE EXCEDENTES (>59 HORAS)',
        internalBadge: 'USO INTERNO EXCLUSIVO — NÓMINAS Y DIRECCIÓN',
        rightLines: [
          `Planta: ${plantaTxt}`,
          `Semana Operativa: ${r2.periodo.semana} (${r2.periodo.anio})`,
          `Periodo: ${r2.periodo.fecha_inicio} al ${r2.periodo.fecha_fin}`,
          `Emitido Cd. Juárez: ${emitido}`,
        ],
      })

    let y = addHeader()

    const totalExcMins = r2.empleados.reduce((acc, emp) => {
      const parts = (emp.horas_excedentes_59 || '0:0').split(':')
      return acc + (parseInt(parts[0] || '0', 10) || 0) * 60 + (parseInt(parts[1] || '0', 10) || 0)
    }, 0)
    const totalExcFmt = `${Math.floor(totalExcMins / 60)}:${String(totalExcMins % 60).padStart(2, '0')}h`

    y = drawKpiStrip(doc, y, [
      { label: 'Personal Excedido (>59h)', value: String(r2.total_excedidos), accent: [185, 28, 28] },
      { label: 'Total Horas Excedentes', value: totalExcFmt, accent: [212, 175, 55] },
    ])

    const r2Cols = [
      { header: 'Folio RH', width: 22 },
      { header: 'Nombre Completo', width: 52 },
      { header: 'Punto Base', width: 32 },
      { header: 'Total Sem.', width: 22, align: 'right' as const },
      { header: 'Exc. >59h', width: 22, align: 'right' as const },
      { header: 'Fecha', width: 22 },
      { header: 'Planta Cubierta', width: 38 },
      { header: 'Clave / Tipo', width: 31 },
      { header: 'Post-59h', width: 18, align: 'right' as const },
    ]
    const r2Rows: string[][] = []
    for (const emp of r2.empleados) {
      if (emp.turnos_excedentes.length === 0) {
        r2Rows.push([
          emp.folio_rh,
          emp.nombre_completo,
          emp.punto_base,
          `${emp.total_horas_reales}h`,
          `${emp.horas_excedentes_59}h`,
          '--',
          '--',
          '--',
          '--',
        ])
      } else {
        emp.turnos_excedentes.forEach((t, idx) => {
          r2Rows.push([
            idx === 0 ? emp.folio_rh : '',
            idx === 0 ? emp.nombre_completo : '',
            idx === 0 ? emp.punto_base : '',
            idx === 0 ? `${emp.total_horas_reales}h` : '',
            idx === 0 ? `${emp.horas_excedentes_59}h` : '',
            t.fecha,
            t.planta_cubierta,
            `${t.clave_desglose} · ${t.tipo_excedente}`,
            `${t.horas_post_59}h`,
          ])
        })
      }
    }

    y = drawAlignedTable(
      doc,
      y,
      r2Cols,
      r2Rows.length ? r2Rows : [['--', 'Ningún trabajador superó 59 horas en este periodo', '', '', '', '', '', '', '']],
      addHeader
    )

    drawSignatureBlock(doc, y, addHeader)
    addPageFooters(doc)
    doc.save(`CEPS_Reporte2_Excedentes59h_Sem${r2.periodo.semana}_${r2.periodo.anio}.pdf`)
  }

  return (
    <div className="space-y-4 text-slate-100">
      <div className="rounded-2xl border border-white/10 bg-slate-900/70 backdrop-blur-md p-4 sm:p-5 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#0A162B] border border-[#D4AF37]/40 flex items-center justify-center p-1">
              <ShieldCheck className="w-5 h-5 text-[#D4AF37]" />
            </div>
            <div>
              <span className="text-[11px] font-mono uppercase tracking-widest text-[#D4AF37]">
                CEPS Paso del Norte · LFT / STPS
              </span>
              <h2 className="text-base sm:text-lg font-extrabold text-white">Reportes STPS y Cumplimiento LFT</h2>
              <p className="text-xs text-slate-400">
                Bitácora oficial íntegra LFT / STPS y extracto administrativo de excedentes (&gt;59h)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setSubTab('reporte1')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                subTab === 'reporte1'
                  ? 'bg-[#0A162B] text-white border border-[#D4AF37]/60 shadow-md shadow-sky-950/50'
                  : 'bg-slate-800/80 text-slate-300 border border-white/10 hover:bg-slate-800'
              }`}
            >
              Reporte 1 — Bitácora Oficial LFT / STPS
            </button>
            {puedeVerR2 && (
              <button
                type="button"
                onClick={() => setSubTab('reporte2')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  subTab === 'reporte2'
                    ? 'bg-rose-700 text-white border border-rose-400/50'
                    : 'bg-rose-500/15 text-rose-300 border border-rose-500/30 hover:bg-rose-500/25'
                }`}
              >
                Reporte 2 — Extracto Excedentes (&gt;59h)
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:flex lg:items-end gap-2 bg-slate-950/60 p-3 rounded-xl border border-white/10">
          <div className="lg:w-20 shrink-0">
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">Año</label>
            <select
              value={anio}
              onChange={(e) => {
                const ny = Number(e.target.value)
                setAnio(ny)
                const maxW = getIsoWeeksInYear(ny)
                if (semana > maxW) setSemana(maxW)
              }}
              className="w-full h-9 rounded-lg border border-white/15 px-2 text-xs bg-slate-900 text-white focus:outline-none focus:border-sky-400"
            >
              {[2025, 2026, 2027].map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>
          <div className="lg:w-32 shrink-0">
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">Semana Operativa</label>
            <select
              value={semana}
              onChange={(e) => setSemana(Number(e.target.value))}
              className="w-full h-9 rounded-lg border border-white/15 px-2 text-xs bg-slate-900 text-white focus:outline-none focus:border-sky-400"
            >
              {Array.from({ length: getIsoWeeksInYear(anio) }, (_, i) => i + 1).map((w) => (
                <option key={w} value={w}>
                  Semana {w}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:w-36 shrink-0">
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">Fecha Inicio</label>
            <input
              type="date"
              value={fechaInicio}
              onChange={(e) => setFechaInicio(e.target.value)}
              className="w-full h-9 rounded-lg border border-white/15 px-2 text-xs bg-slate-900 text-white focus:outline-none focus:border-sky-400"
            />
          </div>
          <div className="lg:w-36 shrink-0">
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">Fecha Fin</label>
            <input
              type="date"
              value={fechaFin}
              onChange={(e) => setFechaFin(e.target.value)}
              className="w-full h-9 rounded-lg border border-white/15 px-2 text-xs bg-slate-900 text-white focus:outline-none focus:border-sky-400"
            />
          </div>
          <div className="lg:w-40 shrink-0">
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">Zona</label>
            <select
              value={zonaId}
              onChange={(e) => {
                const nz = e.target.value
                setZonaId(nz)
                if (nz && plantaId) {
                  const match = plantas.find((pl) => String(pl.id) === plantaId)
                  if (match && String(match.zona_id || '') !== nz) setPlantaId('')
                }
              }}
              className="w-full h-9 rounded-lg border border-white/15 px-2 text-xs bg-slate-900 text-white focus:outline-none focus:border-sky-400"
            >
              <option value="">Todas las Zonas</option>
              {zonas.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.codigo} - {z.nombre}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:flex-1 min-w-0">
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">Planta</label>
            <input
              type="text"
              list="stps-plantas-datalist"
              value={plantaSearch}
              onChange={(e) => {
                const val = e.target.value
                setPlantaSearch(val)
                const match = plantasFiltradas.find((pl) => `${pl.codigo_planta} - ${pl.nombre}` === val)
                setPlantaId(match ? String(match.id) : '')
              }}
              placeholder={`Todas las Plantas (${plantasFiltradas.length}) — escribir para buscar...`}
              className="w-full h-9 rounded-lg border border-white/15 px-2.5 text-xs bg-slate-900 text-white placeholder-slate-400 focus:outline-none focus:border-sky-400"
            />
            <datalist id="stps-plantas-datalist">
              {plantasFiltradas.map((pl) => (
                <option key={pl.id} value={`${pl.codigo_planta} - ${pl.nombre}`} />
              ))}
            </datalist>
          </div>
          <button
            type="button"
            onClick={() => { setR1Pagina(1); setAnexoBPagina(1); void cargarDatos() }}
            className="h-9 flex items-center justify-center gap-1.5 bg-sky-600 hover:bg-sky-500 text-white px-4 rounded-lg text-xs font-semibold cursor-pointer shadow whitespace-nowrap shrink-0"
          >
            <Filter className="w-3.5 h-3.5" />
            {cargando ? 'Cargando...' : 'Consultar'}
          </button>
        </div>

        {error && (
          <div className="mt-3 p-3 rounded-lg bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300">{error}</div>
        )}
      </div>

      {subTab === 'reporte1' && r1Data && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-white/10 bg-slate-900/70 backdrop-blur-md p-4 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="text-xs text-slate-300">
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-bold mr-2">
                  100% Íntegro LFT / STPS
                </span>
                Semana {r1Data.periodo.semana} ({r1Data.periodo.fecha_inicio} al {r1Data.periodo.fecha_fin}) · {r1Data.total_empleados} trabajadores · {r1Data.total_registros} checadas reales
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => descargarExcel('reporte1')}
                  className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" /> Descargar Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() => void descargarPdfReporte1()}
                  className="inline-flex items-center gap-1.5 bg-[#0A162B] hover:bg-slate-800 border border-[#D4AF37]/50 text-white px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-[#D4AF37]" /> Descargar PDF Oficial Multipágina
                </button>
              </div>
            </div>

            {(() => {
              const qR1 = r1Search.trim().toLowerCase()
              const empsFiltrados = r1Data.empleados.filter((emp) => {
                if (!qR1) return true
                return `${emp.nombre_completo} ${emp.folio_rh} ${emp.punto_base}`.toLowerCase().includes(qR1)
              })
              const flatRows = empsFiltrados.flatMap((emp) =>
                emp.jornadas.map((j, idx) => ({ emp, j, idx }))
              )
              const totalR1 = flatRows.length
              const totalPagsR1 = Math.max(1, Math.ceil(totalR1 / STPS_POR_PAGINA))
              const pagActR1 = Math.min(r1Pagina, totalPagsR1)
              const iniR1 = (pagActR1 - 1) * STPS_POR_PAGINA
              const pageRowsR1 = flatRows.slice(iniR1, iniR1 + STPS_POR_PAGINA)
              const seenEmpOnPage = new Set<number>()

              return (
                <>
                  <div className="mb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <input
                      type="text"
                      value={r1Search}
                      onChange={(e) => { setR1Search(e.target.value); setR1Pagina(1) }}
                      placeholder="Buscar trabajador o Folio RH..."
                      className="w-full sm:w-80 h-9 rounded-lg border border-white/15 bg-slate-950 px-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
                    />
                    <span className="text-xs text-slate-400">
                      Mostrando <strong className="text-white">{totalR1 === 0 ? 0 : iniR1 + 1}–{Math.min(iniR1 + STPS_POR_PAGINA, totalR1)}</strong> de <strong className="text-white">{totalR1}</strong> registros
                    </span>
                  </div>
                  <div className="overflow-x-auto rounded-xl border border-white/10">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-[#0A162B] text-slate-200 text-left border-b border-[#D4AF37]/40">
                          <th className="p-2.5">Folio RH</th>
                          <th className="p-2.5">Nombre Completo</th>
                          <th className="p-2.5">Punto Base</th>
                          <th className="p-2.5">Fecha</th>
                          <th className="p-2.5">Planta</th>
                          <th className="p-2.5">Turno</th>
                          <th className="p-2.5">Entrada</th>
                          <th className="p-2.5">Comida 30m</th>
                          <th className="p-2.5">Permisos</th>
                          <th className="p-2.5">Salida</th>
                          <th className="p-2.5">Ord. Sem.</th>
                          <th className="p-2.5">Festivo Sem.</th>
                          <th className="p-2.5">Adic. Sem.</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pageRowsR1.length === 0 ? (
                          <tr>
                            <td colSpan={13} className="p-4 text-center text-slate-400">
                              No se encontraron asistencias en el periodo o búsqueda seleccionada.
                            </td>
                          </tr>
                        ) : (
                          pageRowsR1.map(({ emp, j, idx }) => {
                            const esPrimeraVisible = !seenEmpOnPage.has(emp.empleado_id)
                            seenEmpOnPage.add(emp.empleado_id)
                            return (
                              <tr key={`${emp.empleado_id}-${idx}`} className="border-b border-white/5 hover:bg-white/5">
                                <td className="p-2 font-mono text-sky-300">{emp.folio_rh}</td>
                                <td className="p-2 font-medium text-white">{emp.nombre_completo}</td>
                                <td className="p-2 text-slate-400">{emp.punto_base}</td>
                                <td className="p-2 font-mono text-slate-200">{j.fecha}</td>
                                <td className="p-2 text-slate-300">{j.planta}</td>
                                <td className="p-2 text-slate-300">{j.turno}</td>
                                <td className="p-2 font-mono text-emerald-300">{j.entrada || '--'}</td>
                                <td className="p-2 text-slate-300">{j.comida_30_min}</td>
                                <td className="p-2 text-slate-300">{j.permisos_min} min</td>
                                <td className="p-2 font-mono text-sky-300">{j.salida || '--'}</td>
                                <td className="p-2 font-semibold text-white">{esPrimeraVisible ? emp.horas_ordinarias : '—'}</td>
                                <td className="p-2 font-semibold text-amber-300">{esPrimeraVisible ? emp.horas_festivo_lft : '—'}</td>
                                <td className="p-2 font-semibold text-sky-300">{esPrimeraVisible ? emp.horas_adicionales : '—'}</td>
                              </tr>
                            )
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                  {totalPagsR1 > 1 && (
                    <div className="mt-3 flex items-center justify-end gap-1.5 text-xs">
                      <button
                        type="button"
                        disabled={pagActR1 <= 1}
                        onClick={() => setR1Pagina((p) => Math.max(1, p - 1))}
                        className="px-2.5 py-1 rounded-lg border border-white/10 bg-slate-950 text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer"
                      >
                        ‹ Anterior
                      </button>
                      <span className="px-2 font-mono text-white">{pagActR1} / {totalPagsR1}</span>
                      <button
                        type="button"
                        disabled={pagActR1 >= totalPagsR1}
                        onClick={() => setR1Pagina((p) => Math.min(totalPagsR1, p + 1))}
                        className="px-2.5 py-1 rounded-lg border border-white/10 bg-slate-950 text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer"
                      >
                        Siguiente ›
                      </button>
                    </div>
                  )}
                </>
              )
            })()}
          </div>

          {/* Anexo A */}
          <div className="rounded-2xl border border-white/10 bg-slate-900/70 backdrop-blur-md p-4 shadow-xl">
            <h3 className="text-sm font-bold text-white mb-2.5">
              Anexo A — Inventario de Equipos Móviles en Consigna Activos ({r1Data.anexo_a.length})
            </h3>
            <div className="overflow-x-auto rounded-xl border border-white/10">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#0A162B] text-slate-200 text-left border-b border-[#D4AF37]/40">
                    <th className="p-2.5">Serie / IMEI</th>
                    <th className="p-2.5">Modelo</th>
                    <th className="p-2.5">Línea</th>
                    <th className="p-2.5">Planta Asignada</th>
                    <th className="p-2.5">Referencia Factura</th>
                  </tr>
                </thead>
                <tbody>
                  {r1Data.anexo_a.map((a) => (
                    <tr key={a.id} className="border-b border-white/5 hover:bg-white/5">
                      <td className="p-2 font-mono text-sky-300">{a.serie_imei}</td>
                      <td className="p-2 text-white">{a.modelo}</td>
                      <td className="p-2 text-slate-300">{a.linea_telefonica}</td>
                      <td className="p-2 text-slate-300">{a.planta_asignada}</td>
                      <td className="p-2 text-slate-400">{a.referencia_factura}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Anexo B */}
          <div className="rounded-2xl border border-white/10 bg-slate-900/70 backdrop-blur-md p-4 shadow-xl">
            {(() => {
              const qB = anexoBSearch.trim().toLowerCase()
              const filtradosB = r1Data.anexo_b.filter((b) => {
                if (!qB) return true
                return `${b.trabajador} ${b.folio_rh} ${b.equipo_consigna}`.toLowerCase().includes(qB)
              })
              const totalB = filtradosB.length
              const totalPagsB = Math.max(1, Math.ceil(totalB / STPS_POR_PAGINA))
              const pagActB = Math.min(anexoBPagina, totalPagsB)
              const iniB = (pagActB - 1) * STPS_POR_PAGINA
              const pageRowsB = filtradosB.slice(iniB, iniB + STPS_POR_PAGINA)

              return (
                <>
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 mb-3">
                    <h3 className="text-sm font-bold text-white">
                      Anexo B — Relación de Manifiestos Legales LFT Firmados ({totalB})
                    </h3>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={anexoBSearch}
                        onChange={(e) => { setAnexoBSearch(e.target.value); setAnexoBPagina(1) }}
                        placeholder="Buscar trabajador o Folio RH..."
                        className="w-full sm:w-60 h-8 rounded-lg border border-white/15 bg-slate-950 px-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
                      />
                      <button
                        type="button"
                        disabled={filtradosB.length === 0 || generandoAcuses}
                        onClick={() => void descargarAcusesLote(filtradosB)}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-orange-500/20 border border-orange-500/40 text-orange-300 hover:bg-orange-500/30 disabled:opacity-40 text-xs font-bold whitespace-nowrap cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Descargar Acuses Filtrados (PDF)
                      </button>
                      <span className="text-xs text-slate-400 whitespace-nowrap">
                        {totalB === 0 ? '0' : `${iniB + 1}–${Math.min(iniB + STPS_POR_PAGINA, totalB)}`} de {totalB}
                      </span>
                    </div>
                  </div>
                  {/* Mobile Cards (<768px) */}
                  <div className="md:hidden space-y-2.5 mb-3">
                    {pageRowsB.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-400 rounded-xl border border-white/10">
                        Sin manifiestos legales firmados registrados en este corte.
                      </div>
                    ) : (
                      pageRowsB.map((b) => (
                        <div key={b.id} className="rounded-xl border border-white/10 bg-slate-950/60 p-3 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-xs font-bold text-white">{b.trabajador}</div>
                              <div className="text-[11px] font-mono text-sky-300">Folio: {b.folio_rh}</div>
                            </div>
                            <span className="text-[10px] font-mono text-slate-400">{b.firmado_at}</span>
                          </div>
                          <div className="text-[11px] text-slate-300">Equipo: {b.equipo_consigna}</div>
                          <div className="text-[10px] font-mono text-slate-400 truncate">Código: {b.codigo_verificacion}</div>
                          <button
                            type="button"
                            disabled={generandoAcuses}
                            onClick={() => void descargarAcuseIndividual(b)}
                            className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-orange-500/15 border border-orange-500/30 text-orange-300 text-xs font-bold"
                          >
                            <FileText className="w-3.5 h-3.5" /> Acuse PDF
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Desktop & Tablet Table (>=768px) */}
                  <div className="hidden md:block overflow-x-auto rounded-xl border border-white/10">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-[#0A162B] text-slate-200 text-left border-b border-[#D4AF37]/40">
                          <th className="p-2.5">Folio RH</th>
                          <th className="p-2.5">Trabajador</th>
                          <th className="p-2.5">Fecha y Hora de Firma</th>
                          <th className="p-2.5">Equipo en Consigna</th>
                          <th className="p-2.5">Código Único de Verificación</th>
                          <th className="p-2.5">Acuse</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pageRowsB.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="p-3 text-center text-slate-400">
                              Sin manifiestos legales firmados registrados en este corte.
                            </td>
                          </tr>
                        ) : (
                          pageRowsB.map((b) => (
                            <tr key={b.id} className="border-b border-white/5 hover:bg-white/5">
                              <td className="p-2 font-mono text-sky-300">{b.folio_rh}</td>
                              <td className="p-2 font-medium text-white">{b.trabajador}</td>
                              <td className="p-2 font-mono text-slate-300">{b.firmado_at}</td>
                              <td className="p-2 text-slate-300">{b.equipo_consigna}</td>
                              <td className="p-2 font-mono text-[11px] text-slate-400">{b.codigo_verificacion}</td>
                              <td className="p-2">
                                <button
                                  type="button"
                                  disabled={generandoAcuses}
                                  onClick={() => void descargarAcuseIndividual(b)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-500/15 border border-orange-500/30 text-orange-300 hover:bg-orange-500/25 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                                >
                                  <FileText className="w-3.5 h-3.5" /> Acuse PDF
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  {totalPagsB > 1 && (
                    <div className="mt-3 flex items-center justify-end gap-1.5 text-xs">
                      <button
                        type="button"
                        disabled={pagActB <= 1}
                        onClick={() => setAnexoBPagina((p) => Math.max(1, p - 1))}
                        className="px-2.5 py-1 rounded-lg border border-white/10 bg-slate-950 text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer"
                      >
                        ‹ Anterior
                      </button>
                      <span className="px-2 font-mono text-white">{pagActB} / {totalPagsB}</span>
                      <button
                        type="button"
                        disabled={pagActB >= totalPagsB}
                        onClick={() => setAnexoBPagina((p) => Math.min(totalPagsB, p + 1))}
                        className="px-2.5 py-1 rounded-lg border border-white/10 bg-slate-950 text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer"
                      >
                        Siguiente ›
                      </button>
                    </div>
                  )}
                </>
              )
            })()}
          </div>
        </div>
      )}

      {subTab === 'reporte2' && puedeVerR2 && r2Data && (
        <div className="rounded-2xl border border-rose-500/30 bg-slate-900/70 backdrop-blur-md p-4 shadow-xl space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-400" />
              <span>
                <strong className="text-white">Extracto Administrativo (&gt;59:00h)</strong> · {r2Data.total_excedidos} empleados con acumulado semanal mayor a 59 horas
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => descargarExcel('reporte2')}
                className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Descargar Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => void descargarPdfReporte2()}
                className="inline-flex items-center gap-1.5 bg-rose-700 hover:bg-rose-600 text-white px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" /> Descargar PDF Ejecutivo
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-white/10">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[#0A162B] text-rose-200 text-left border-b border-rose-500/40">
                  <th className="p-2.5">Folio RH</th>
                  <th className="p-2.5">Nombre Completo</th>
                  <th className="p-2.5">Punto Base</th>
                  <th className="p-2.5">Total Horas Reales</th>
                  <th className="p-2.5">Horas Excedentes (&gt;59h)</th>
                  <th className="p-2.5">Desglose Turnos Post-59h (Fecha · Planta · Clave · DT / /)</th>
                </tr>
              </thead>
              <tbody>
                {r2Data.empleados.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-4 text-center text-slate-400">
                      Ningún trabajador superó las 59:00 horas en el periodo seleccionado.
                    </td>
                  </tr>
                ) : (
                  r2Data.empleados.map((emp) => (
                    <tr key={emp.empleado_id} className="border-b border-white/5 align-top hover:bg-white/5">
                      <td className="p-2 font-mono text-sky-300">{emp.folio_rh}</td>
                      <td className="p-2 font-semibold text-white">{emp.nombre_completo}</td>
                      <td className="p-2 text-slate-300">{emp.punto_base}</td>
                      <td className="p-2 font-bold text-rose-300">{emp.total_horas_reales}</td>
                      <td className="p-2 font-bold text-amber-300">{emp.horas_excedentes_59}</td>
                      <td className="p-2 space-y-1">
                        {emp.turnos_excedentes.map((t, i) => (
                          <div key={i} className="text-[11px] bg-slate-950/70 px-2 py-1 rounded border border-white/10 text-slate-200">
                            <span className="font-mono font-semibold text-sky-300">{t.fecha}</span> · {t.planta_cubierta} ·{' '}
                            <span className="font-mono font-bold text-white">{t.clave_desglose}</span> ·{' '}
                            <span className="font-semibold text-rose-300">{t.tipo_excedente}</span> ({t.horas_post_59}h)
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
