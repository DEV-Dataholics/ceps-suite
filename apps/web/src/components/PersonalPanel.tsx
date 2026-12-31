import { UserCheck } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Edit2, FileSpreadsheet, Plus, Printer, QrCode, Search, Upload, Users, X } from 'lucide-react'
import QRCode from 'qrcode'
import { apiFetch } from '../lib/api'

interface PlantaOption {
  id: number
  codigo_planta: string
  codigo_matutino?: string | null
  codigo_nocturno?: string | null
  nombre: string
  zona_nombre: string
}

interface PuestoOption {
  id: number
  codigo_sufijo: string
  nombre: string
}

interface EmpleadoRow {
  id: number
  numero_empleado: string
  folio_rh: string | null
  nombre_completo: string
  puesto_id: number | null
  planta_base_id: number | null
  qr_token: string
  turno: 'MATUTINO' | 'NOCTURNO' | 'MIXTO'
  estatus: 'Activo' | 'Incapacidad' | 'Suspendido' | 'Baja'
  puesto_nombre: string | null
  codigo_sufijo: string | null
  planta_nombre: string | null
}

interface ImportPreviewRow {
  numero_empleado: string
  folio_rh: string
  nombre_completo: string
  punto_base: string
  turno: string
  puesto: string
  estatus: 'Activo' | 'Incapacidad' | 'Suspendido' | 'Baja'
  planta_label?: string
  unrecognized?: boolean
}

interface Props {
  plantas: PlantaOption[]
  puestos: PuestoOption[]
  onCatalogRefresh: () => void
  readOnly?: boolean
}

export function PersonalPanel({ plantas, puestos, onCatalogRefresh, readOnly = false }: Props) {
  const [empleados, setEmpleados] = useState<EmpleadoRow[]>([])
  const [loading, setLoading] = useState(true)
  const [busqueda, setBusqueda] = useState('')
  const [filtroEstatus, setFiltroEstatus] = useState<'TODOS' | 'Activo' | 'Incapacidad' | 'Suspendido' | 'Baja' | 'Nuevos Ingresos'>('TODOS')
  const [filtroZona, setFiltroZona] = useState('TODAS')
  const [filtroPlantaId, setFiltroPlantaId] = useState('TODAS')
  const [filtroPlantaQ, setFiltroPlantaQ] = useState('')
  const [pagina, setPagina] = useState(1)
  const [modalPlantaQ, setModalPlantaQ] = useState('')
  const [asigPlantaQ, setAsigPlantaQ] = useState('')
  const POR_PAGINA = 25
  const [asignarEmp, setAsignarEmp] = useState<EmpleadoRow | null>(null)
  const [asigNum, setAsigNum] = useState('')
  const [asigPlanta, setAsigPlanta] = useState('')
  const [asigTurno, setAsigTurno] = useState<'MATUTINO' | 'NOCTURNO' | 'MIXTO'>('MATUTINO')
  const [asigPuesto, setAsigPuesto] = useState('')
  const [asigErr, setAsigErr] = useState('')
  const [asigSaving, setAsigSaving] = useState(false)

  const esNuevoIngreso = (e: EmpleadoRow) => {
    const num = (e.numero_empleado || '').trim().toUpperCase()
    const sinNumOficial = !num || num.startsWith('RH-')
    const tieneFolio = Boolean((e.folio_rh || '').trim())
    const enOtros = !e.planta_base_id || (e.planta_nombre || '').toUpperCase().includes('OTRO')
    return sinNumOficial || (tieneFolio && enOtros)
  }
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')

  // Form modal state (null = closed, 0 = new, >0 = edit id)
  const [editId, setEditId] = useState<number | null>(null)
  const [fNum, setFNum] = useState('')
  const [fFolio, setFFolio] = useState('')
  const [fNombre, setFNombre] = useState('')
  const [fPlanta, setFPlanta] = useState<string>('')
  const [fTurno, setFTurno] = useState<'MATUTINO' | 'NOCTURNO' | 'MIXTO'>('MATUTINO')
  const [fPuesto, setFPuesto] = useState<string>('')
  const [fEstatus, setFEstatus] = useState<'Activo' | 'Incapacidad' | 'Suspendido' | 'Baja'>('Activo')
  const [saving, setSaving] = useState(false)

  // Excel/CSV import preview
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [importRows, setImportRows] = useState<ImportPreviewRow[]>([])
  const [markMissingBaja, setMarkMissingBaja] = useState(false)
  const [importing, setImporting] = useState(false)

  // QR credential modal
  const [qrEmp, setQrEmp] = useState<EmpleadoRow | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState('')

  const cargar = async () => {
    setLoading(true)
    setErr('')
    try {
      const r = await apiFetch('/api/v1/empleados')
      const d = await r.json()
      if (!r.ok || d.status !== 'ok') throw new Error(d.message || 'Error cargando padrón')
      setEmpleados(d.data || [])
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando padrón')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void cargar()
  }, [])

  useEffect(() => {
    if (!qrEmp) {
      setQrDataUrl('')
      return
    }
    QRCode.toDataURL(qrEmp.qr_token, { width: 260, margin: 2 })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(''))
  }, [qrEmp])

  const nuevosIngresosCount = useMemo(
    () => empleados.filter((e) => esNuevoIngreso(e)).length,
    [empleados]
  )

  const zonasUnicas = useMemo(() => {
    const s = new Set<string>()
    plantas.forEach((p) => { if (p.zona_nombre) s.add(p.zona_nombre) })
    return Array.from(s).sort()
  }, [plantas])

  const plantasFiltro = useMemo(() => {
    const pq = filtroPlantaQ.trim().toLowerCase()
    return plantas.filter((p) => {
      if (filtroZona !== 'TODAS' && p.zona_nombre !== filtroZona) return false
      if (!pq) return true
      const cod = String((p as any).codigo_planta || '').toLowerCase()
      return cod.includes(pq) || p.nombre.toLowerCase().includes(pq)
    })
  }, [plantas, filtroZona, filtroPlantaQ])

  const plantaZonaMap = useMemo(() => {
    const m = new Map<number, string>()
    plantas.forEach((p) => m.set(Number(p.id), p.zona_nombre))
    return m
  }, [plantas])

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return empleados.filter((e) => {
      if (filtroEstatus === 'Nuevos Ingresos') {
        if (!esNuevoIngreso(e)) return false
      } else if (filtroEstatus !== 'TODOS' && e.estatus !== filtroEstatus) {
        return false
      }
      if (filtroZona !== 'TODAS') {
        const z = e.planta_base_id ? plantaZonaMap.get(Number(e.planta_base_id)) : ''
        if (z !== filtroZona) return false
      }
      if (filtroPlantaId !== 'TODAS' && String(e.planta_base_id || '') !== filtroPlantaId) {
        return false
      }
      if (!q) return true
      const hay = `${e.nombre_completo} ${e.numero_empleado} ${e.folio_rh || ''} ${e.planta_nombre || ''} ${e.estatus}`.toLowerCase()
      return hay.includes(q)
    })
  }, [empleados, busqueda, filtroEstatus, filtroZona, filtroPlantaId, plantaZonaMap])

  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / POR_PAGINA))
  const paginaActual = Math.min(pagina, totalPaginas)
  const inicioIdx = (paginaActual - 1) * POR_PAGINA
  const filtradosPaginados = filtrados.slice(inicioIdx, inicioIdx + POR_PAGINA)

  const openAsignarModal = (e: EmpleadoRow) => {
    setAsigPlantaQ('')
    setAsignarEmp(e)
    setAsigNum('')
    setAsigPlanta(e.planta_base_id ? String(e.planta_base_id) : (plantas[0] ? String(plantas[0].id) : ''))
    setAsigTurno(e.turno || 'MATUTINO')
    setAsigPuesto(e.puesto_id ? String(e.puesto_id) : (puestos[0] ? String(puestos[0].id) : ''))
    setAsigErr('')
  }

  const guardarAsignacionDefinitiva = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (!asignarEmp) return
    const numClean = asigNum.trim()
    if (!numClean || numClean.toUpperCase().startsWith('RH-')) {
      setAsigErr('Ingresa un No. Empleado definitivo válido.')
      return
    }
    setAsigSaving(true)
    setAsigErr('')
    setErr('')
    try {
      const r = await apiFetch(`/api/v1/empleados/${asignarEmp.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          numero_empleado: numClean,
          planta_base_id: asigPlanta ? Number(asigPlanta) : null,
          turno: asigTurno,
          puesto_id: asigPuesto ? Number(asigPuesto) : null,
          estatus: 'Activo',
        }),
      })
      const d = await r.json()
      if (!r.ok || d.status !== 'ok') throw new Error(d.message || 'No se pudo asignar el No. Empleado')
      setAsignarEmp(null)
      setMsg(`No. Empleado definitivo ${numClean} asignado a ${asignarEmp.nombre_completo} conservando todo su historial.`)
      await cargar()
      onCatalogRefresh()
    } catch (ex) {
      setAsigErr(ex instanceof Error ? ex.message : 'Error validando No. Empleado')
    } finally {
      setAsigSaving(false)
    }
  }

  const openNew = () => {
    setEditId(0)
    setFNum('')
    setFFolio('')
    setFNombre('')
    setFPlanta(plantas[0] ? String(plantas[0].id) : '')
    setFTurno('MATUTINO')
    setFPuesto(puestos[0] ? String(puestos[0].id) : '')
    setFEstatus('Activo')
  }

  const openEdit = (e: EmpleadoRow) => {
    setEditId(e.id)
    setFNum(e.numero_empleado)
    setFFolio(e.folio_rh || '')
    setFNombre(e.nombre_completo)
    setFPlanta(e.planta_base_id ? String(e.planta_base_id) : '')
    setFTurno(e.turno || 'MATUTINO')
    setFPuesto(e.puesto_id ? String(e.puesto_id) : '')
    setFEstatus(e.estatus || 'Activo')
  }

  const guardarEmpleado = async (ev: React.FormEvent) => {
    ev.preventDefault()
    setErr('')
    setMsg('')
    setSaving(true)
    try {
      const payload = {
        numero_empleado: fNum.trim(),
        folio_rh: fFolio.trim(),
        nombre_completo: fNombre.trim(),
        planta_base_id: fPlanta ? Number(fPlanta) : null,
        puesto_id: fPuesto ? Number(fPuesto) : null,
        turno: fTurno,
        estatus: fEstatus,
      }
      const r = await apiFetch(editId === 0 ? '/api/v1/empleados' : `/api/v1/empleados/${editId}`, {
        method: editId === 0 ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const d = await r.json()
      if (!r.ok || d.status !== 'ok') throw new Error(d.message || 'No se pudo guardar')
      setMsg(editId === 0 ? 'Guardia registrado con credencial QR.' : 'Datos del guardia actualizados.')
      setEditId(null)
      await cargar()
      onCatalogRefresh()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error guardando empleado')
    } finally {
      setSaving(false)
    }
  }

  const handleExcelFile = async (file: File | undefined) => {
    if (!file) return
    setErr('')
    setMsg('')
    try {
      const XLSX = await import('xlsx')
      const buf = await file.arrayBuffer()
      const wb = XLSX.read(buf, { type: 'array' })
      const sheet = wb.Sheets[wb.SheetNames[0]]
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { raw: false, defval: '' })

      const norm = (s: string) =>
        s.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim()

      const stripZeros = (c: string) => {
        const up = norm(c)
        if (!up) return ''
        if (up === '01' || up === '1') return '01'
        const s = up.replace(/^0+/, '')
        return s.startsWith('.') ? `0${s}` : (s || '0')
      }

      const plantaLookup = new Map<string, PlantaOption>()
      const addPlantaKey = (rawKey: string | null | undefined, pl: PlantaOption) => {
        if (!rawKey) return
        const nk = norm(rawKey)
        if (!nk) return
        plantaLookup.set(nk, pl)
        plantaLookup.set(stripZeros(nk), pl)
      }
      plantas.forEach((pl) => {
        plantaLookup.set(norm(pl.nombre), pl)
        addPlantaKey(pl.codigo_planta, pl)
        addPlantaKey(pl.codigo_matutino, pl)
        addPlantaKey(pl.codigo_nocturno, pl)
      })

      const pick = (row: Record<string, unknown>, keys: string[]): string => {
        for (const k of Object.keys(row)) {
          const nk = k.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
          if (keys.some((target) => nk === target || nk.includes(target))) {
            const v = String(row[k] ?? '').replace(/\s+/g, ' ').trim()
            if (v !== '') return v
          }
        }
        return ''
      }

      const mapPuestoNomina = (rawPuesto: string): string => {
        const pNorm = norm(rawPuesto)
        if (!pNorm) return 'Oficial'
        if (pNorm.includes('JEFE DE GRUPO')) return 'Jefe de Grupo'
        if (pNorm.includes('MONITORISTA')) return 'Monitorista'
        if (pNorm.includes('SUPERVISOR')) return 'Supervisor'
        if (pNorm.includes('K-9') || pNorm === 'K9' || pNorm.includes('UNIDAD K-9')) return 'K9'
        if (pNorm.includes('ASISTENTE')) return 'Asistente'
        return 'Oficial'
      }

      const mapEstatusNomina = (rawEst: string): 'Activo' | 'Incapacidad' | 'Suspendido' | 'Baja' => {
        const eNorm = norm(rawEst)
        if (eNorm.includes('INCAP')) return 'Incapacidad'
        if (eNorm.includes('BAJA')) return 'Baja'
        if (eNorm.includes('SUSP')) return 'Suspendido'
        return 'Activo'
      }

      const parsed: ImportPreviewRow[] = []
      for (const r of rawRows) {
        const nombre = pick(r, ['nombre completo', 'nombre de empleado', 'nombre_completo', 'nombre'])
        const clave = pick(r, ['clave'])
        const numLegacy = pick(r, ['no. empleado', 'numero_empleado', 'no.', 'num'])
        const num = clave || numLegacy
        const folio = pick(r, ['folio rh', 'folio_rh', 'folio']) || clave
        const depto = pick(r, ['departamento'])
        const pbLegacy = pick(r, ['punto base', 'planta', 'punto'])

        let pbCode = pbLegacy || 'OTROS'
        let turno = pick(r, ['turno']) || 'MATUTINO'
        let matchedPlanta: PlantaOption | undefined
        let unrecognized = false

        if (depto) {
          const dNorm = norm(depto)
          const tokens = dNorm.split(' ')
          const rawCode = tokens[0] || ''
          const codeKey = stripZeros(rawCode)
          pbCode = codeKey === '01' ? 'CEPS PASO DEL NORTE' : codeKey

          const shiftMatch = dNorm.match(/^\S+(?:\s+[A-Z]+\d*)?\s+(01|02)\b/)
          if (shiftMatch) {
            turno = shiftMatch[1] === '02' ? 'NOCTURNO' : 'MATUTINO'
          }

          matchedPlanta = plantaLookup.get(codeKey) || plantaLookup.get(norm(rawCode)) || (codeKey === '01' ? plantaLookup.get('CEPS PASO DEL NORTE') : undefined)
          if (!matchedPlanta && !dNorm.includes('ADMINISTRACION')) {
            unrecognized = true
          }
        } else if (pbLegacy) {
          matchedPlanta = plantaLookup.get(norm(pbLegacy)) || plantaLookup.get(stripZeros(pbLegacy))
          if (!matchedPlanta && norm(pbLegacy) !== 'OTROS') {
            unrecognized = true
          }
        }

        const puesto = mapPuestoNomina(pick(r, ['puesto', 'cargo']))
        const estatus = mapEstatusNomina(pick(r, ['estatus']))

        if (nombre && (num || folio)) {
          parsed.push({
            numero_empleado: num,
            folio_rh: folio,
            nombre_completo: nombre,
            punto_base: matchedPlanta ? matchedPlanta.codigo_planta : pbCode,
            turno: norm(turno).includes('NOC') ? 'NOCTURNO' : (norm(turno).includes('MIX') ? 'MIXTO' : 'MATUTINO'),
            puesto,
            estatus,
            planta_label: matchedPlanta ? `${matchedPlanta.codigo_planta} · ${matchedPlanta.nombre}` : pbCode,
            unrecognized,
          })
        }
      }
      if (parsed.length === 0) {
        throw new Error('No se detectaron filas válidas. Verifique las columnas Clave/No. Empleado, Nombre completo, Departamento/Punto Base, Puesto y Estatus.')
      }
      setMarkMissingBaja(false)
      setImportRows(parsed)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error leyendo archivo Excel/CSV')
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const confirmarImportacion = async () => {
    if (importRows.length === 0) return
    setImporting(true)
    setErr('')
    setMsg('')
    try {
      const r = await apiFetch('/api/v1/empleados/importar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows: importRows, mark_missing_baja: markMissingBaja }),
      })
      const d = await r.json()
      if (!r.ok || d.status !== 'ok') throw new Error(d.message || 'Error importando padrón')
      const bajasTxt = d.bajas_marcadas ? ` y ${d.bajas_marcadas} marcados como Baja` : ''
      setMsg(`Importación completada: ${d.inserted} nuevos, ${d.updated} actualizados${bajasTxt} sin duplicados.`)
      setImportRows([])
      setMarkMissingBaja(false)
      await cargar()
      onCatalogRefresh()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error importando padrón')
    } finally {
      setImporting(false)
    }
  }

  const imprimirCredencial = () => {
    if (!qrEmp || !qrDataUrl) return
    const esProv = esNuevoIngreso(qrEmp)
    const bandaProvisional = esProv
      ? `<div style="background:#15803D;color:#ffffff;font-weight:900;font-size:13px;letter-spacing:0.8px;padding:8px 12px;text-transform:uppercase;">NUEVO INGRESO — PROVISIONAL</div>`
      : ''
    const detalleNumero = esProv
      ? `<p style="margin:0;font-size:13px;color:#18181B;"><strong>Folio RH:</strong> ${qrEmp.folio_rh || qrEmp.numero_empleado} · <strong>Turno:</strong> ${qrEmp.turno}</p><p style="margin:4px 0;font-size:11px;font-weight:700;color:#15803D;">Pendiente de No. Empleado definitivo</p>`
      : `<p style="margin:0;font-size:13px;color:#18181B;"><strong>No.:</strong> ${qrEmp.numero_empleado} · <strong>Turno:</strong> ${qrEmp.turno}</p><p style="margin:5px 0;font-size:12px;color:#334155;"><strong>Punto Base:</strong> ${qrEmp.planta_nombre || 'OTROS'}</p>`
    const w = window.open('', '_blank', 'width=420,height=560')
    if (!w) return
    w.document.write(`
      <html><head><title>Credencial ${qrEmp.numero_empleado}</title></head>
      <body style="font-family:Arial,sans-serif;text-align:center;padding:20px;background:#f8fafc;color:#18181B;">
        <div style="max-width:340px;margin:0 auto;border:2px solid #18181B;border-radius:14px;overflow:hidden;background:#ffffff;box-shadow:0 4px 16px rgba(10,22,43,0.12);">
          ${bandaProvisional}
          <div style="background:#18181B;border-bottom:3px solid #D4AF37;padding:14px 16px;display:flex;align-items:center;justify-content:center;gap:12px;text-align:left;">
            <img src="${window.location.origin}/ceps-logo.png" style="width:46px;height:46px;object-fit:contain;" />
            <div>
              <div style="color:#ffffff;font-weight:800;font-size:13px;letter-spacing:0.3px;">CEPS PASO DEL NORTE</div>
              <div style="color:#D4AF37;font-weight:700;font-size:9.5px;letter-spacing:0.8px;">SEGURIDAD PRIVADA Y CUSTODIA</div>
              <div style="color:#cbd5e1;font-size:9px;margin-top:2px;">Credencial Oficial de Asistencia QR</div>
            </div>
          </div>
          <div style="padding:18px 16px;">
            <img src="${qrDataUrl}" style="width:205px;height:205px;border:1px solid #cbd5e1;border-radius:10px;" />
            <h3 style="margin:14px 0 4px;color:#18181B;font-size:16px;">${qrEmp.nombre_completo}</h3>
            ${detalleNumero}
            <p style="margin:10px 0 0;font-family:monospace;font-size:10px;color:#64748b;">${qrEmp.qr_token}</p>
          </div>
          <div style="background:#18181B;color:#cbd5e1;font-size:9px;padding:6px 10px;">
            CEPS PASO DEL NORTE S. DE R.L. DE C.V. · RFC: CPN110524SLA
          </div>
        </div>
        <script>window.onload=function(){window.print();}</script>
      </body></html>
    `)
    w.document.close()
  }

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-white/10 bg-zinc-900/70 backdrop-blur-md p-4 sm:p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-[#D4AF37]" />
            <div>
              <span className="text-[11px] font-mono uppercase tracking-widest text-[#D4AF37]">Recursos Humanos y Operación</span>
              <h2 className="text-lg sm:text-xl font-extrabold text-white">Padrón de Personal ({empleados.length})</h2>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => void handleExcelFile(e.target.files?.[0])}
            />
            {!readOnly && (
              <>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25 text-xs font-bold transition"
                >
                  <FileSpreadsheet className="w-4 h-4" /> Importar Padrón Excel / CSV
                </button>
                <button
                  type="button"
                  onClick={openNew}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#D4AF37] text-[#111315] hover:bg-[#E5C158] text-white text-xs font-bold transition"
                >
                  <Plus className="w-4 h-4" /> Alta Guardia
                </button>
              </>
            )}
          </div>
        </div>

        {err && <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-semibold text-rose-300">{err}</div>}
        {msg && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-semibold text-emerald-300">{msg}</div>}

        {/* Search, Zone, Plant & Status Filters */}
        <div className="space-y-2.5 mb-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={busqueda}
                onChange={(e) => { setBusqueda(e.target.value); setPagina(1) }}
                placeholder="Buscar por nombre, No. Empleado, Folio RH o Punto Base..."
                className="w-full h-9 rounded-xl border border-white/10 bg-zinc-950/70 pl-9 pr-3 text-xs text-white placeholder-slate-500"
              />
            </div>
            <select
              value={filtroZona}
              onChange={(e) => { setFiltroZona(e.target.value); setFiltroPlantaId('TODAS'); setPagina(1) }}
              className="h-9 rounded-xl border border-white/10 bg-zinc-950/70 px-3 text-xs font-semibold text-white lg:w-44 shrink-0"
            >
              <option value="TODAS">Todas las Zonas</option>
              {zonasUnicas.map((z) => (
                <option key={z} value={z}>{z}</option>
              ))}
            </select>
            <div className="flex items-center gap-1.5 lg:w-72 shrink-0">
              <input
                type="text"
                value={filtroPlantaQ}
                onChange={(e) => setFiltroPlantaQ(e.target.value)}
                placeholder="Filtrar planta..."
                className="w-28 h-9 rounded-xl border border-white/10 bg-zinc-950/70 px-2.5 text-xs text-white placeholder-slate-500 shrink-0"
              />
              <select
                value={filtroPlantaId}
                onChange={(e) => { setFiltroPlantaId(e.target.value); setPagina(1) }}
                className="flex-1 min-w-0 h-9 rounded-xl border border-white/10 bg-zinc-950/70 px-2.5 text-xs font-semibold text-white"
              >
                <option value="TODAS">Todas las Plantas ({plantasFiltro.length})</option>
                {plantasFiltro.map((p) => (
                  <option key={p.id} value={p.id}>
                    {(p as any).codigo_planta ? `${(p as any).codigo_planta} · ` : ''}{p.nombre}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex gap-1.5 flex-wrap">
            {(['TODOS', 'Activo', 'Incapacidad', 'Suspendido', 'Baja', 'Nuevos Ingresos'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => { setFiltroEstatus(st); setPagina(1) }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition inline-flex items-center gap-1.5 ${
                  filtroEstatus === st
                    ? st === 'Nuevos Ingresos'
                      ? 'bg-[#15803D] border-[#16A34A] text-white'
                      : 'bg-[#D4AF37]/20 border-[#D4AF37] text-[#E5C158]'
                    : st === 'Nuevos Ingresos'
                    ? 'bg-[#15803D]/20 border-[#16A34A]/50 text-emerald-300 hover:bg-[#15803D]/35'
                    : 'bg-zinc-950/50 border-white/10 text-zinc-400 hover:text-white'
                }`}
              >
                <span>{st}</span>
                {st === 'Nuevos Ingresos' && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-black/30 text-white">
                    {nuevosIngresosCount}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Excel Import Preview Box */}
        {importRows.length > 0 && (() => {
          const totalActivos = importRows.filter((r) => r.estatus === 'Activo').length
          const totalIncap = importRows.filter((r) => r.estatus === 'Incapacidad').length
          const plantasSet = new Set(importRows.filter((r) => !r.unrecognized).map((r) => r.punto_base))
          const unknownCodes = Array.from(new Set(importRows.filter((r) => r.unrecognized).map((r) => r.punto_base)))
          return (
          <div className="mb-5 rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-1">
                <div className="text-xs font-bold text-emerald-300">
                  Vista previa lista para importar: {importRows.length} registros detectados
                </div>
                <div className="flex flex-wrap gap-2 text-[11px] text-zinc-300">
                  <span className="px-2 py-0.5 rounded bg-white/5">Total filas: <strong className="text-white">{importRows.length}</strong></span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">Activos: <strong>{totalActivos}</strong></span>
                  <span className="px-2 py-0.5 rounded bg-[#D4AF37]/15 text-[#E5C158]">Incapacidad: <strong>{totalIncap}</strong></span>
                  <span className="px-2 py-0.5 rounded bg-white/5">Plantas identificadas: <strong className="text-white">{plantasSet.size}</strong></span>
                  {unknownCodes.length > 0 && (
                    <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">
                      Códigos no reconocidos: <strong>{unknownCodes.join(', ')}</strong>
                    </span>
                  )}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => { setImportRows([]); setMarkMissingBaja(false) }}
                  className="px-3 py-1.5 rounded-lg bg-zinc-800 text-zinc-300 text-xs font-bold"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => void confirmarImportacion()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-bold"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {importing ? 'Importando...' : `Confirmar Importación (${importRows.length})`}
                </button>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-amber-200 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={markMissingBaja}
                onChange={(e) => setMarkMissingBaja(e.target.checked)}
                className="rounded border-white/20"
              />
              <span>Marcar como Baja a empleados activos previos que no aparezcan en este archivo</span>
            </label>
            <div className="max-h-48 overflow-y-auto text-[11px]">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/10 text-zinc-400">
                    <th className="py-1.5 px-2">Clave / No.</th>
                    <th className="py-1.5 px-2">Nombre</th>
                    <th className="py-1.5 px-2">Punto Base</th>
                    <th className="py-1.5 px-2">Turno</th>
                    <th className="py-1.5 px-2">Puesto</th>
                    <th className="py-1.5 px-2">Estatus</th>
                  </tr>
                </thead>
                <tbody>
                  {importRows.slice(0, 50).map((r, i) => (
                    <tr key={i} className="border-b border-white/5 text-zinc-200">
                      <td className="py-1 px-2 font-mono">{r.numero_empleado || r.folio_rh}</td>
                      <td className="py-1 px-2">{r.nombre_completo}</td>
                      <td className="py-1 px-2">{r.planta_label || r.punto_base}</td>
                      <td className="py-1 px-2">{r.turno}</td>
                      <td className="py-1 px-2">{r.puesto}</td>
                      <td className="py-1 px-2">{r.estatus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          )
        })()}

        {loading ? (
          <div className="py-8 text-center text-xs text-zinc-400">Cargando padrón de personal...</div>
        ) : filtrados.length === 0 ? (
          <div className="py-8 text-center text-xs text-zinc-400">
            No hay guardias registrados que coincidan con el filtro. Use "Alta Guardia" o "Importar Padrón Excel / CSV".
          </div>
        ) : (
          <>
          {/* Tarjetas Móviles (<768px) */}
          <div className="md:hidden space-y-2.5">
            {filtradosPaginados.map((e) => (
              <div key={e.id} className="rounded-xl border border-white/10 bg-zinc-950/80 p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate">{e.nombre_completo}</div>
                    <div className="text-[11px] font-mono text-[#E5C158]">
                      #{e.numero_empleado}{e.folio_rh ? ` · RH: ${e.folio_rh}` : ''}
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                    e.estatus === 'Activo'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : e.estatus === 'Incapacidad'
                      ? 'bg-[#D4AF37]/15 text-[#E5C158]'
                      : e.estatus === 'Suspendido'
                      ? 'bg-amber-500/15 text-amber-300'
                      : 'bg-rose-500/15 text-rose-300'
                  }`}>
                    {e.estatus}
                  </span>
                </div>
                <div className="text-xs text-zinc-300">
                  <div>{e.planta_nombre || 'OTROS'}</div>
                  <div className="text-[11px] text-zinc-400">{e.turno} · {e.puesto_nombre || 'Oficial'} {e.codigo_sufijo ? `(${e.codigo_sufijo})` : ''}</div>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  {!readOnly && (
                    <button type="button" onClick={() => openEdit(e)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-white/15 text-zinc-200 hover:bg-white/10 text-xs font-bold">
                      <Edit2 className="w-3.5 h-3.5" /> Editar
                    </button>
                  )}
                  {!readOnly && esNuevoIngreso(e) && (
                    <button type="button" onClick={() => openAsignarModal(e)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#15803D] text-white text-xs font-bold">
                      <UserCheck className="w-3.5 h-3.5" /> Asignar No. Empleado
                    </button>
                  )}
                  <button type="button" onClick={() => setQrEmp(e)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#D4AF37]/30 bg-[#D4AF37]/10 text-[#E5C158] text-xs font-bold">
                    <QrCode className="w-3.5 h-3.5" /> Credencial QR
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-white/10 text-zinc-400">
                  <th className="py-2.5 px-3">No. Empleado / Folio</th>
                  <th className="py-2.5 px-3">Nombre Completo</th>
                  <th className="py-2.5 px-3">Punto Base</th>
                  <th className="py-2.5 px-3">Turno / Puesto</th>
                  <th className="py-2.5 px-3">Estatus</th>
                  <th className="py-2.5 px-3">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filtradosPaginados.map((e) => (
                  <tr key={e.id} className="border-b border-white/5 hover:bg-white/[0.02]">
                    <td className="py-2.5 px-3 font-mono font-bold text-[#E5C158]">
                      {e.numero_empleado}
                      {e.folio_rh && <div className="text-[10px] text-zinc-400">RH: {e.folio_rh}</div>}
                    </td>
                    <td className="py-2.5 px-3 text-white font-semibold">{e.nombre_completo}</td>
                    <td className="py-2.5 px-3 text-zinc-300">{e.planta_nombre || 'OTROS'}</td>
                    <td className="py-2.5 px-3 text-zinc-300">
                      {e.turno} · {e.puesto_nombre || 'Oficial'} {e.codigo_sufijo ? `(${e.codigo_sufijo})` : ''}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          e.estatus === 'Activo'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : e.estatus === 'Suspendido'
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-rose-500/15 text-rose-300'
                        }`}>
                          {e.estatus}
                        </span>
                        {esNuevoIngreso(e) && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#15803D] text-white">
                            Nuevo Ingreso
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex gap-2">
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() => openEdit(e)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/15 text-zinc-200 hover:bg-white/10 text-[11px] font-bold"
                          >
                            <Edit2 className="w-3 h-3" /> Editar
                          </button>
                        )}
                        {!readOnly && esNuevoIngreso(e) && (
                          <button
                            type="button"
                            onClick={() => openAsignarModal(e)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#15803D] hover:bg-[#16A34A] text-white text-[11px] font-bold cursor-pointer"
                          >
                            <UserCheck className="w-3 h-3" /> Asignar No. Empleado
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setQrEmp(e)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#D4AF37]/30 bg-[#D4AF37]/10 text-[#E5C158] hover:bg-[#D4AF37]/20 text-[11px] font-bold"
                        >
                          <QrCode className="w-3 h-3" /> Credencial QR
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 pt-3 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-zinc-400">
            <span>
              Mostrando <strong className="text-white">{inicioIdx + 1}–{Math.min(inicioIdx + POR_PAGINA, filtrados.length)}</strong> de <strong className="text-white">{filtrados.length}</strong> guardias
            </span>
            {totalPaginas > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={paginaActual <= 1}
                  onClick={() => setPagina((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded-lg border border-white/10 bg-zinc-950 text-zinc-300 hover:text-white disabled:opacity-40 cursor-pointer"
                >
                  ‹ Anterior
                </button>
                <span className="px-2 font-mono text-white">{paginaActual} / {totalPaginas}</span>
                <button
                  type="button"
                  disabled={paginaActual >= totalPaginas}
                  onClick={() => setPagina((p) => Math.min(totalPaginas, p + 1))}
                  className="px-2.5 py-1 rounded-lg border border-white/10 bg-zinc-950 text-zinc-300 hover:text-white disabled:opacity-40 cursor-pointer"
                >
                  Siguiente ›
                </button>
              </div>
            )}
          </div>
          </>
        )}
      </section>

      {/* Create / Edit Modal */}
      {editId !== null && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form onSubmit={(ev) => void guardarEmpleado(ev)} className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#181A1F] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-white">{editId === 0 ? 'Alta de Guardia' : 'Editar Guardia'}</h3>
              <button type="button" onClick={() => setEditId(null)} className="text-zinc-400 hover:text-white"><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-zinc-400 mb-1">No. Empleado</label>
                <input type="text" value={fNum} onChange={(e) => setFNum(e.target.value)} placeholder="Ej. 10452" className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-white" />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-400 mb-1">Folio RH (Recién ingreso)</label>
                <input type="text" value={fFolio} onChange={(e) => setFFolio(e.target.value)} placeholder="Opcional" className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-white" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-zinc-400 mb-1">Nombre Completo *</label>
                <input type="text" required value={fNombre} onChange={(e) => setFNombre(e.target.value)} className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-white" />
              </div>
              <div className="sm:col-span-2 space-y-1.5">
                <label className="block text-[11px] font-bold text-zinc-400">Punto Base</label>
                <input
                  type="text"
                  value={modalPlantaQ}
                  onChange={(e) => setModalPlantaQ(e.target.value)}
                  placeholder="Buscar planta por código o nombre (ej. 84.7, Yazaki)..."
                  className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-1.5 text-xs text-white placeholder-slate-500"
                />
                <select value={fPlanta} onChange={(e) => setFPlanta(e.target.value)} className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-white">
                  {plantas.filter((p) => {
                    const q = modalPlantaQ.trim().toLowerCase()
                    if (!q) return true
                    return `${(p as any).codigo_planta || ''} ${p.nombre} ${p.zona_nombre}`.toLowerCase().includes(q)
                  }).map((p) => (
                    <option key={p.id} value={p.id}>
                      {(p as any).codigo_planta ? `${(p as any).codigo_planta} · ` : ''}{p.nombre} ({p.zona_nombre})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-400 mb-1">Turno</label>
                <select value={fTurno} onChange={(e) => setFTurno(e.target.value as 'MATUTINO' | 'NOCTURNO' | 'MIXTO')} className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-white">
                  <option value="MATUTINO">MATUTINO</option>
                  <option value="NOCTURNO">NOCTURNO</option>
                  <option value="MIXTO">MIXTO</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-400 mb-1">Puesto</label>
                <select value={fPuesto} onChange={(e) => setFPuesto(e.target.value)} className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-white">
                  {puestos.map((p) => (
                    <option key={p.id} value={p.id}>{p.nombre} {p.codigo_sufijo ? `(${p.codigo_sufijo})` : ''}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-zinc-400 mb-1">Estatus</label>
                <select value={fEstatus} onChange={(e) => setFEstatus(e.target.value as 'Activo' | 'Incapacidad' | 'Suspendido' | 'Baja')} className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-white">
                  <option value="Activo">Activo</option>
                  <option value="Incapacidad">Incapacidad</option>
                  <option value="Suspendido">Suspendido</option>
                  <option value="Baja">Baja</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditId(null)} className="px-4 py-2 rounded-xl bg-zinc-800 text-zinc-300 text-xs font-bold">Cancelar</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-[#D4AF37] text-[#111315] hover:bg-[#E5C158] text-white text-xs font-bold">
                {saving ? 'Guardando...' : 'Guardar'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* QR Credential Modal */}
      {qrEmp && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#18181B] overflow-hidden text-center shadow-2xl">
            {esNuevoIngreso(qrEmp) && (
              <div className="bg-[#15803D] text-white font-black text-xs tracking-wider py-2.5 px-4 uppercase">
                NUEVO INGRESO — PROVISIONAL
              </div>
            )}
            <div className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <img src="/ceps-logo.png" alt="CEPS" className="w-7 h-7 object-contain" />
                  <span className="text-xs font-bold text-[#D4AF37] uppercase tracking-wider">Credencial QR</span>
                </div>
                <button type="button" onClick={() => setQrEmp(null)} className="text-zinc-400 hover:text-white"><X className="w-5 h-5" /></button>
              </div>
              {qrDataUrl && <img src={qrDataUrl} alt={qrEmp.qr_token} className="w-52 h-52 mx-auto rounded-xl border border-white/15 bg-white p-2" />}
              <div>
                <div className="text-base font-extrabold text-white">{qrEmp.nombre_completo}</div>
                {esNuevoIngreso(qrEmp) ? (
                  <>
                    <div className="text-xs text-zinc-200 mt-1">
                      Folio RH: <span className="font-mono font-bold text-emerald-300">{qrEmp.folio_rh || qrEmp.numero_empleado}</span> · {qrEmp.turno}
                    </div>
                    <div className="text-[11px] font-bold text-emerald-300 mt-1">
                      Pendiente de No. Empleado definitivo
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-xs text-zinc-300 mt-0.5">No.: {qrEmp.numero_empleado} · {qrEmp.turno}</div>
                    <div className="text-xs text-zinc-400">{qrEmp.planta_nombre || 'OTROS'}</div>
                  </>
                )}
                <div className="text-[11px] font-mono text-[#D4AF37] mt-1">{qrEmp.qr_token}</div>
              </div>
              <button
                type="button"
                onClick={imprimirCredencial}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#D4AF37] text-[#111315] hover:bg-[#E5C158] px-4 py-2.5 text-xs font-bold text-white cursor-pointer"
              >
                <Printer className="w-4 h-4" /> Imprimir Credencial QR
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Assign Definitive Employee Number Modal */}
      {asignarEmp && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form onSubmit={(ev) => void guardarAsignacionDefinitiva(ev)} className="w-full max-w-md rounded-2xl border border-white/15 bg-[#181A1F] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[11px] font-mono uppercase text-emerald-400">Conversión sin pérdida de historial</div>
                <h3 className="text-base font-extrabold text-white">Asignar No. Empleado Definitivo</h3>
              </div>
              <button type="button" onClick={() => setAsignarEmp(null)} className="text-zinc-400 hover:text-white"><X className="w-5 h-5" /></button>
            </div>
            <div className="rounded-xl bg-zinc-900/80 border border-white/10 p-3 text-xs">
              <div className="font-bold text-white">{asignarEmp.nombre_completo}</div>
              <div className="text-zinc-400">Folio RH actual: {asignarEmp.folio_rh || asignarEmp.numero_empleado}</div>
            </div>
            {asigErr && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-bold text-rose-200">{asigErr}</div>
            )}
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-zinc-300 mb-1">No. Empleado Definitivo *</label>
                <input
                  type="text"
                  required
                  value={asigNum}
                  onChange={(e) => setAsigNum(e.target.value)}
                  placeholder="Ej. 10452"
                  className="w-full rounded-xl border border-white/15 bg-zinc-950 px-3 py-2 text-xs text-white font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-zinc-300">Punto Base Definitivo *</label>
                <input
                  type="text"
                  value={asigPlantaQ}
                  onChange={(e) => setAsigPlantaQ(e.target.value)}
                  placeholder="Buscar planta por código o nombre (ej. 84.7, Yazaki)..."
                  className="w-full rounded-xl border border-white/15 bg-zinc-900 px-3 py-1.5 text-xs text-white placeholder-slate-500"
                />
                <select
                  required
                  value={asigPlanta}
                  onChange={(e) => setAsigPlanta(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-zinc-950 px-3 py-2 text-xs text-white"
                >
                  {plantas.filter((p) => {
                    const q = asigPlantaQ.trim().toLowerCase()
                    if (!q) return true
                    return `${(p as any).codigo_planta || ''} ${p.nombre} ${p.zona_nombre}`.toLowerCase().includes(q)
                  }).map((p) => (
                    <option key={p.id} value={p.id}>
                      {(p as any).codigo_planta ? `${(p as any).codigo_planta} · ` : ''}{p.nombre}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-zinc-300 mb-1">Turno</label>
                  <select
                    value={asigTurno}
                    onChange={(e) => setAsigTurno(e.target.value as 'MATUTINO' | 'NOCTURNO' | 'MIXTO')}
                    className="w-full rounded-xl border border-white/15 bg-zinc-950 px-3 py-2 text-xs text-white"
                  >
                    <option value="MATUTINO">MATUTINO</option>
                    <option value="NOCTURNO">NOCTURNO</option>
                    <option value="MIXTO">MIXTO</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-300 mb-1">Puesto</label>
                  <select
                    value={asigPuesto}
                    onChange={(e) => setAsigPuesto(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-zinc-950 px-3 py-2 text-xs text-white"
                  >
                    {puestos.map((ps) => (
                      <option key={ps.id} value={ps.id}>{ps.nombre}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAsignarEmp(null)} className="px-4 py-2 rounded-xl bg-zinc-800 text-zinc-300 text-xs font-bold">Cancelar</button>
              <button type="submit" disabled={asigSaving} className="px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#16A34A] text-white text-xs font-bold cursor-pointer">
                {asigSaving ? 'Guardando...' : 'Guardar Definitivo'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
