import { enqueueOffline } from '../lib/offlineQueue'
import { useEffect, useMemo, useRef, useState } from 'react'
import { QrCode, Search, Users, Clock, CheckCircle2, ArrowLeft, Camera, AlertTriangle, RefreshCw } from 'lucide-react'
import { Html5Qrcode } from 'html5-qrcode'
import { startSafeQrScanner, stopSafeQrScanner, formatCameraErrorMessage } from '../lib/qrScannerHelper'
import { apiFetch, type AuthUser } from '../lib/api'
import { ManifiestoLftModal } from './ManifiestoLftModal'

export interface WizardPlanta {
  id: number
  codigo_planta: string
  nombre: string
  zona_nombre: string
  cruza_medianoche: number
  codigo_matutino?: string | null
  codigo_nocturno?: string | null
  requiere_selfie?: number
  requiere_evidencia_foto?: number
}

export interface WizardEmpleado {
  id: number
  numero_empleado: string
  folio_rh?: string | null
  nombre_completo: string
  qr_token: string
  planta_base_id: number | null
  codigo_sufijo?: string | null
}

export interface WizardChecadaRow {
  id: number
  fecha_operativa: string
  hora_registro: string
  guardia_nombre: string
  empleado_id?: number
  planta_cubierta_nombre: string
  codigo_desglose: string
  tipo_evento: string
  turno: string
}

interface Props {
  user: AuthUser
  plantas: WizardPlanta[]
  empleados: WizardEmpleado[]
  registros: WizardChecadaRow[]
  onRegistered: () => Promise<void> | void
}

function getJuarezNow(): { dateStr: string; timeStr: string; hour: number; display: string } {
  const now = new Date()
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Ciudad_Juarez',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now)
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00'
  const hour = Number(get('hour')) % 24
  const dateStr = `${get('year')}-${get('month')}-${get('day')}`
  const timeStr = `${String(hour).padStart(2, '0')}:${get('minute')}:${get('second')}`
  const display = `${dateStr} · ${String(hour).padStart(2, '0')}:${get('minute')}:${get('second')}`
  return { dateStr, timeStr, hour, display }
}

function suggestTurno(hour: number): 'MATUTINO' | 'NOCTURNO' {
  return hour >= 4 && hour <= 14 ? 'MATUTINO' : 'NOCTURNO'
}

export function ChecadorCasetaWizard({ user, plantas, empleados, registros, onRegistered }: Props) {
  const [step, setStep] = useState<'IDENTIFY' | 'ACTION' | 'RECEIPT'>('IDENTIFY')
  const [subMode, setSubMode] = useState<'MENU' | 'QR' | 'BUSCAR' | 'APOYO'>('MENU')
  const [juarez, setJuarez] = useState(getJuarezNow)
  const [turno, setTurno] = useState<'MATUTINO' | 'NOCTURNO'>(() => suggestTurno(getJuarezNow().hour))
  const [turnoManual, setTurnoManual] = useState(false)
  const [showTurnoEdit, setShowTurnoEdit] = useState(false)

  const [consignaPlantaId, setConsignaPlantaId] = useState<number | null>(null)
  const [consignaChecking, setConsignaChecking] = useState<boolean>(() => Boolean(localStorage.getItem('ceps_device_token')))
  const [soloQrModo, setSoloQrModo] = useState<boolean>(false)
  const [plantaId, setPlantaId] = useState<string>('')
  const [plantaFiltro, setPlantaFiltro] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [selectedEmp, setSelectedEmp] = useState<WizardEmpleado | null>(null)
  const [esApoyo, setEsApoyo] = useState(false)
  const [qrToken, setQrToken] = useState('')

  const [horasSemana, setHorasSemana] = useState<{ horas: number; alerta58: boolean } | null>(null)
  const [manifestEmp, setManifestEmp] = useState<{ id: number; nombre: string } | null>(null)
  const [pendingEvento, setPendingEvento] = useState<'ENTRADA' | 'COMIDA' | 'SALIDA_PERMISO' | 'ENTRADA_PERMISO' | 'SALIDA' | null>(null)

  const [evidenciaB64, setEvidenciaB64] = useState('')
  const [necesitaFotoStep, setNecesitaFotoStep] = useState<'ENTRADA' | 'COMIDA' | 'SALIDA_PERMISO' | 'ENTRADA_PERMISO' | 'SALIDA' | null>(null)

  const [guardando, setGuardando] = useState(false)
  const [err, setErr] = useState('')
  const [receipt, setReceipt] = useState<{
    eventoLabel: string
    tipoEvento: string
    guardia: string
    numEmpleado: string
    planta: string
    codigoDesglose: string
    horaJuarez: string
    retornoComida?: string
    horasTexto?: string
  } | null>(null)
  const [countdown, setCountdown] = useState(4)
  const scannerRef = useRef<Html5Qrcode | null>(null)
  const [camLoading, setCamLoading] = useState(false)
  const [camUsbInput, setCamUsbInput] = useState('')

  // Live Ciudad Juarez clock
  useEffect(() => {
    const id = window.setInterval(() => {
      const next = getJuarezNow()
      setJuarez(next)
      if (!turnoManual) {
        setTurno(suggestTurno(next.hour))
      }
    }, 1000)
    return () => window.clearInterval(id)
  }, [turnoManual])

  // Check Equipos en Consigna binding for this browser (works for all authenticated roles)
  useEffect(() => {
    const devTok = localStorage.getItem('ceps_device_token')
    if (!devTok) {
      setConsignaChecking(false)
      return
    }
    setConsignaChecking(true)
    apiFetch(`/api/v1/equipos-consigna/dispositivo?token=${encodeURIComponent(devTok)}`)
      .then((r) => r.json())
      .then((d) => {
        if (d?.status === 'ok' && d?.autorizado && d?.equipo?.planta_id) {
          setConsignaPlantaId(Number(d.equipo.planta_id))
          setPlantaId(String(d.equipo.planta_id))
          setSoloQrModo(Number(d.equipo.solo_qr) === 1)
        } else {
          setConsignaPlantaId(null)
          setSoloQrModo(false)
        }
      })
      .catch(() => {
        setConsignaPlantaId(null)
        setSoloQrModo(false)
      })
      .finally(() => setConsignaChecking(false))
  }, [])

  useEffect(() => {
    if (!plantaId && plantas.length > 0 && !consignaPlantaId) {
      setPlantaId(String(plantas[0].id))
    }
  }, [plantas, plantaId, consignaPlantaId])

  const plantaActiva = useMemo(
    () => plantas.find((p) => String(p.id) === String(plantaId)) || null,
    [plantas, plantaId]
  )

  const requiereEvidencia = Boolean(plantaActiva && Number(plantaActiva.requiere_selfie ?? plantaActiva.requiere_evidencia_foto ?? 0) === 1)

  // Fetch weekly hours when guard is selected
  useEffect(() => {
    if (!selectedEmp) {
      setHorasSemana(null)
      return
    }
    apiFetch(`/api/v1/checadas/horas-semana?empleado_id=${selectedEmp.id}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.status === 'ok') {
          setHorasSemana({ horas: Number(d.horas_semana || 0), alerta58: Boolean(d.alerta_58h) })
        }
      })
      .catch(() => setHorasSemana(null))
  }, [selectedEmp])

  const procesarQrLeido = (decoded: string) => {
    const clean = (decoded || '').trim()
    if (!clean) return
    const emp = empleados.find((e) => e.qr_token === clean || e.numero_empleado === clean)
    if (emp) {
      void stopSafeQrScanner(scannerRef.current)
      scannerRef.current = null
      setQrToken(clean)
      setSelectedEmp(emp)
      setEsApoyo(Boolean(plantaActiva && emp.planta_base_id !== plantaActiva.id))
      setSubMode('MENU')
      setStep('ACTION')
      setErr('')
    } else {
      setErr(`Código QR no reconocido (${clean}).`)
    }
  }

  const handleQrImageCaseta = async (file: File | undefined) => {
    if (!file) return
    setErr('')
    try {
      const qr = new Html5Qrcode('ceps-caseta-qr-file-tmp')
      const decoded = await qr.scanFile(file, false)
      procesarQrLeido(decoded)
    } catch {
      setErr('No se detectó un código QR válido en la imagen seleccionada.')
    }
  }

  // QR Scanner lifecycle
  useEffect(() => {
    if (subMode !== 'QR') return
    let active = true
    setCamLoading(true)
    setErr('')
    const timer = window.setTimeout(() => {
      startSafeQrScanner('ceps-caseta-qr-reader', (decoded) => {
        if (!active) return
        procesarQrLeido(decoded)
      })
        .then(({ qr }) => {
          if (!active) {
            void stopSafeQrScanner(qr)
            return
          }
          scannerRef.current = qr
        })
        .catch((e) => {
          if (active) setErr(formatCameraErrorMessage(e))
        })
        .finally(() => {
          if (active) setCamLoading(false)
        })
    }, 80)

    return () => {
      active = false
      window.clearTimeout(timer)
      setCamLoading(false)
      void stopSafeQrScanner(scannerRef.current)
      scannerRef.current = null
    }
  }, [subMode, empleados, plantaActiva])

  // Auto-reset 4-second countdown on RECEIPT
  useEffect(() => {
    if (step !== 'RECEIPT') return
    setCountdown(4)
    const timer = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer)
          resetWizard()
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [step])

  const resetWizard = () => {
    setStep('IDENTIFY')
    setSubMode('MENU')
    setBusqueda('')
    setSelectedEmp(null)
    setEsApoyo(false)
    setQrToken('')
    setEvidenciaB64('')
    setNecesitaFotoStep(null)
    setPendingEvento(null)
    setReceipt(null)
    setErr('')
  }

  const plantaNombrePorId = useMemo(() => {
    const m = new Map<number, string>()
    plantas.forEach((pl) => m.set(pl.id, `${pl.codigo_planta} · ${pl.nombre}`))
    return m
  }, [plantas])

  const guardiasFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return empleados
      .filter((e) => {
        if (subMode === 'BUSCAR' && plantaActiva && e.planta_base_id !== plantaActiva.id) return false
        if (!q) return true
        return e.nombre_completo.toLowerCase().includes(q) || e.numero_empleado.toLowerCase().includes(q)
      })
      .sort((a, b) => a.nombre_completo.localeCompare(b.nombre_completo, 'es'))
  }, [empleados, subMode, plantaActiva, busqueda])

  const guardiasRespaldo = useMemo(() => {
    if (subMode !== 'BUSCAR') return []
    const q = busqueda.trim().toLowerCase()
    if (!q) return []
    return empleados
      .filter((e) => {
        if (plantaActiva && e.planta_base_id === plantaActiva.id) return false
        return e.nombre_completo.toLowerCase().includes(q) || e.numero_empleado.toLowerCase().includes(q)
      })
      .sort((a, b) => a.nombre_completo.localeCompare(b.nombre_completo, 'es'))
  }, [empleados, subMode, plantaActiva, busqueda])

  // Smart action deduction from latest guard event
  const accionesInteligentes = useMemo(() => {
    if (!selectedEmp) return { primary: 'ENTRADA' as const, hasEntrada: false, hasComida: false, enPermiso: false }
    const hoyRegistros = registros.filter(
      (r) =>
        (r.empleado_id ? r.empleado_id === selectedEmp.id : r.guardia_nombre === selectedEmp.nombre_completo) &&
        r.fecha_operativa === juarez.dateStr
    )
    const ultimo = hoyRegistros[0]
    const hasEntrada = hoyRegistros.some((r) => r.tipo_evento === 'ENTRADA')
    const hasComida = hoyRegistros.some((r) => r.tipo_evento === 'COMIDA')
    const enPermiso = ultimo?.tipo_evento === 'SALIDA_PERMISO'
    return {
      hasEntrada,
      hasComida,
      enPermiso,
      primary: enPermiso ? ('ENTRADA_PERMISO' as const) : !hasEntrada ? ('ENTRADA' as const) : ('SALIDA' as const),
    }
  }, [selectedEmp, registros, juarez.dateStr])

  const capturarGpsRapido = (): Promise<{ lat: number; lng: number } | null> =>
    new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null)
      const timer = window.setTimeout(() => resolve(null), 2200)
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          window.clearTimeout(timer)
          resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude })
        },
        () => {
          window.clearTimeout(timer)
          resolve(null)
        },
        { enableHighAccuracy: false, timeout: 2000, maximumAge: 60000 }
      )
    })

  const ejecutarRegistro = async (
    evento: 'ENTRADA' | 'COMIDA' | 'SALIDA_PERMISO' | 'ENTRADA_PERMISO' | 'SALIDA',
    fotoOverride?: string
  ) => {
    if (!selectedEmp || !plantaActiva || guardando) return
    if (requiereEvidencia && !(fotoOverride ?? evidenciaB64)) {
      setNecesitaFotoStep(evento)
      return
    }
    setGuardando(true)
    setErr('')
    try {
      const gps = await capturarGpsRapido()
      const payload = {
        planta_cubierta_id: plantaActiva.id,
        empleado_id: selectedEmp.id,
        es_cubre_descanso: esApoyo,
        qr_token: qrToken || undefined,
        tipo_evento: evento,
        turno,
        incidencia_codigo: 'A',
        latitud: gps?.lat ?? null,
        longitud: gps?.lng ?? null,
        selfie_base64: (fotoOverride ?? evidenciaB64) || null,
        metodo_escaneo: qrToken ? 'QR' : 'MANUAL',
      }
      if (!navigator.onLine) {
        const queued = enqueueOffline('CHECADA', payload)
        setReceipt({
          eventoLabel: `${evento} (Guardado local sin conexión)`,
          tipoEvento: evento,
          guardia: selectedEmp.nombre_completo,
          numEmpleado: selectedEmp.numero_empleado,
          planta: `${plantaActiva.nombre} · Pendiente de sincronizar`,
          codigoDesglose: plantaActiva.codigo_planta,
          horaJuarez: queued.captured_at.slice(11, 16),
        })
        setStep('RECEIPT')
        setNecesitaFotoStep(null)
        setEvidenciaB64('')
        return
      }
      let res: Response
      try {
        res = await apiFetch('/api/v1/checadas', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
      } catch {
        const queued = enqueueOffline('CHECADA', payload)
        setReceipt({
          eventoLabel: `${evento} (Guardado local sin conexión)`,
          tipoEvento: evento,
          guardia: selectedEmp.nombre_completo,
          numEmpleado: selectedEmp.numero_empleado,
          planta: `${plantaActiva.nombre} · Pendiente de sincronizar`,
          codigoDesglose: plantaActiva.codigo_planta,
          horaJuarez: queued.captured_at.slice(11, 16),
        })
        setStep('RECEIPT')
        setNecesitaFotoStep(null)
        setEvidenciaB64('')
        return
      }
      const d = await res.json()
      if (res.status === 428 && d.requires_manifest && d.empleado_id) {
        setPendingEvento(evento)
        setManifestEmp({ id: Number(d.empleado_id), nombre: selectedEmp.nombre_completo })
        return
      }
      if (!res.ok || d.status !== 'ok') throw new Error(d.message || 'No se pudo guardar el registro')

      const labels: Record<string, string> = {
        ENTRADA: 'Entrada de Turno',
        COMIDA: 'Salir a Comer (30 min)',
        SALIDA_PERMISO: 'Salir con Permiso',
        ENTRADA_PERMISO: 'Regresar de Permiso',
        SALIDA: 'Salida de Turno',
      }
      let retornoComida: string | undefined
      if (evento === 'COMIDA') {
        const retDate = new Date(Date.now() + 30 * 60000)
        retornoComida = new Intl.DateTimeFormat('en-GB', {
          timeZone: 'America/Ciudad_Juarez',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).format(retDate)
      }
      const hrsTexto = d.horas_laboradas_min
        ? `${Math.floor(d.horas_laboradas_min / 60)}h ${String(d.horas_laboradas_min % 60).padStart(2, '0')}m`
        : undefined

      setReceipt({
        eventoLabel: labels[evento] || evento,
        tipoEvento: evento,
        guardia: selectedEmp.nombre_completo,
        numEmpleado: selectedEmp.numero_empleado,
        planta: plantaActiva.nombre,
        codigoDesglose: d.codigo_desglose || plantaActiva.codigo_planta,
        horaJuarez: juarez.display,
        retornoComida,
        horasTexto: hrsTexto,
      })
      setStep('RECEIPT')
      setNecesitaFotoStep(null)
      setEvidenciaB64('')
      await onRegistered()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error registrando checada')
    } finally {
      setGuardando(false)
    }
  }

  const handleFotoEvidencia = (file: File | undefined) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const b64 = String(reader.result || '')
      setEvidenciaB64(b64)
      if (necesitaFotoStep) {
        void ejecutarRegistro(necesitaFotoStep, b64)
      }
    }
    reader.readAsDataURL(file)
  }

  const esCasetaGuardia = user?.perfil === 'Caseta / Guardia'
  if (esCasetaGuardia && consignaChecking) {
    return (
      <div className="min-h-[50dvh] flex items-center justify-center text-sm text-zinc-300">
        Verificando autorización del dispositivo de caseta...
      </div>
    )
  }
  if (esCasetaGuardia && !consignaPlantaId) {
    return (
      <div className="min-h-[55dvh] flex items-center justify-center px-4">
        <div className="max-w-lg w-full rounded-2xl border border-rose-500/40 bg-rose-950/30 p-6 sm:p-8 text-center space-y-3 shadow-2xl">
          <AlertTriangle className="w-10 h-10 text-rose-400 mx-auto" />
          <h2 className="text-xl font-extrabold text-white">Dispositivo no autorizado para caseta</h2>
          <p className="text-sm text-rose-100/90 leading-relaxed">
            Este equipo no está vinculado como dispositivo oficial activo. Solicite a Administración o Sistemas vincular este equipo desde Equipos en Consigna para poder registrar asistencias.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-[calc(100dvh-110px)] flex flex-col justify-between pb-[env(safe-area-inset-bottom)]">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1 items-stretch">
        {/* Columna Izquierda (Fija en iPad Horizontal 1024+, compacta arriba en móvil/iPad vertical) */}
        <aside className="lg:col-span-4 rounded-2xl border border-white/10 bg-zinc-900/80 p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono uppercase tracking-widest text-[#D4AF37]">Terminal Caseta</span>
              {consignaPlantaId && (
                <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                  Equipo Autorizado
                </span>
              )}
            </div>

            {consignaPlantaId && plantaActiva ? (
              <div>
                <div className="text-xs text-zinc-400 font-semibold">{plantaActiva.codigo_planta}</div>
                <div className="text-xl sm:text-2xl font-extrabold text-white leading-tight">{plantaActiva.nombre}</div>
              </div>
            ) : (
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
                  Planta de Caseta
                </label>
                <input
                  type="text"
                  value={plantaFiltro}
                  onChange={(e) => {
                    const val = e.target.value
                    setPlantaFiltro(val)
                    const q = val.trim().toLowerCase()
                    const matches = q
                      ? plantas.filter((p) => p.codigo_planta.toLowerCase().includes(q) || p.nombre.toLowerCase().includes(q))
                      : plantas
                    if (matches.length > 0 && !matches.some((p) => String(p.id) === plantaId)) {
                      setPlantaId(String(matches[0].id))
                    }
                  }}
                  placeholder="Buscar planta por código o nombre, ej. 84.7, 141, BRP..."
                  className="w-full min-h-[44px] rounded-xl bg-zinc-950 border border-white/15 px-3 py-2 text-xs text-white placeholder-slate-500 mb-2"
                />
                <select
                  value={plantaId}
                  onChange={(e) => setPlantaId(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl bg-zinc-950 border border-white/15 px-3 py-2.5 text-base font-bold text-white"
                >
                  {(plantaFiltro.trim()
                    ? plantas.filter((p) => {
                        const q = plantaFiltro.trim().toLowerCase()
                        return p.codigo_planta.toLowerCase().includes(q) || p.nombre.toLowerCase().includes(q)
                      })
                    : plantas
                  ).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.codigo_planta} · {p.nombre}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="rounded-xl bg-zinc-950/90 border border-white/10 p-3.5 space-y-2">
            <div className="flex items-center gap-2 text-[#D4AF37] text-xs font-semibold">
              <Clock className="w-4 h-4" />
              <span>Hora Oficial Ciudad Juárez</span>
            </div>
            <div className="font-mono text-xl sm:text-2xl font-extrabold text-white tracking-tight">
              {juarez.timeStr}
            </div>
            <div className="text-xs text-zinc-400">{juarez.dateStr}</div>

            <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-zinc-200">
                Turno: <span className="text-[#D4AF37]">{turno === 'MATUTINO' ? 'Matutino' : 'Nocturno (12h)'}</span>
              </span>
              <button
                type="button"
                onClick={() => setShowTurnoEdit((v) => !v)}
                className="text-[11px] font-semibold text-zinc-400 underline hover:text-white cursor-pointer"
              >
                Cambiar turno
              </button>
            </div>
            {showTurnoEdit && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => { setTurno('MATUTINO'); setTurnoManual(true); setShowTurnoEdit(false) }}
                  className={`py-2 rounded-lg text-xs font-bold border ${turno === 'MATUTINO' ? 'bg-[#D4AF37] text-[#111315] text-white border-[#D4AF37]' : 'bg-zinc-900 text-zinc-300 border-white/10'}`}
                >
                  Matutino
                </button>
                <button
                  type="button"
                  onClick={() => { setTurno('NOCTURNO'); setTurnoManual(true); setShowTurnoEdit(false) }}
                  className={`py-2 rounded-lg text-xs font-bold border ${turno === 'NOCTURNO' ? 'bg-indigo-500 text-white border-indigo-400' : 'bg-zinc-900 text-zinc-300 border-white/10'}`}
                >
                  Nocturno (12h)
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* Columna Derecha: 1 sola pregunta grande por pantalla */}
        <section className="lg:col-span-8 rounded-2xl border border-white/10 bg-zinc-900/75 p-5 sm:p-7 flex flex-col justify-between">
          {err && (
            <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-3 text-sm font-semibold text-rose-200">
              {err}
            </div>
          )}

          {step === 'IDENTIFY' && (
            <div className="flex-1 flex flex-col justify-between gap-5">
              <div>
                <div className="text-xs font-mono uppercase tracking-widest text-[#D4AF37]">Paso 1 de 2</div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-white mt-1">¿Quién eres?</h1>
              </div>

              {subMode === 'MENU' && (
                <div className="grid grid-cols-1 gap-3.5 mt-auto">
                  <button
                    type="button"
                    onClick={() => { setErr(''); setSubMode('QR') }}
                    className="w-full py-5 px-5 rounded-2xl bg-[#D4AF37] text-[#111315] hover:bg-[#E5C158] text-white font-extrabold text-lg sm:text-xl flex items-center justify-center gap-3 shadow-lg shadow-[#D4AF37]/20 cursor-pointer"
                  >
                    <QrCode className="w-7 h-7" />
                    <span>Escanear mi gafete (QR)</span>
                  </button>
                  {!soloQrModo && (
                    <>
                      <button
                        type="button"
                        onClick={() => { setErr(''); setBusqueda(''); setSubMode('BUSCAR') }}
                        className="w-full py-5 px-5 rounded-2xl bg-zinc-800 hover:bg-slate-700 border border-white/15 text-white font-extrabold text-lg sm:text-xl flex items-center justify-center gap-3 cursor-pointer"
                      >
                        <Search className="w-7 h-7 text-[#D4AF37]" />
                        <span>Buscar mi nombre</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => { setErr(''); setBusqueda(''); setSubMode('APOYO') }}
                        className="w-full py-4 px-5 rounded-2xl bg-zinc-950 hover:bg-zinc-800 border border-white/10 text-zinc-200 font-bold text-base sm:text-lg flex items-center justify-center gap-3 cursor-pointer"
                      >
                        <Users className="w-6 h-6 text-amber-400" />
                        <span>Soy apoyo / Otro punto</span>
                      </button>
                    </>
                  )}
                </div>
              )}

              {subMode === 'QR' && (
                <div className="space-y-3">
                  {camLoading && (
                    <div className="text-center text-xs font-bold text-[#E5C158] py-2">
                      Activando cámara...
                    </div>
                  )}
                  <div id="ceps-caseta-qr-reader" className="w-full max-w-sm mx-auto overflow-hidden rounded-2xl border border-[#D4AF37]/40 bg-zinc-950 min-h-[180px]" />
                  <div className="flex flex-col sm:flex-row gap-2">
                    <label className="flex-1 py-3 px-4 rounded-xl border border-[#D4AF37]/40 bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 text-sky-200 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer">
                      <Camera className="w-4 h-4" /> Subir foto de gafete QR
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => void handleQrImageCaseta(e.target.files?.[0])} />
                    </label>
                    <input
                      type="text"
                      value={camUsbInput}
                      onChange={(e) => setCamUsbInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          procesarQrLeido(camUsbInput)
                          setCamUsbInput('')
                        }
                      }}
                      placeholder="Lector USB / Token QR + Enter"
                      className="flex-1 px-3 py-3 rounded-xl border border-white/15 bg-zinc-950 text-xs text-white font-mono"
                    />
                  </div>
                  <div id="ceps-caseta-qr-file-tmp" className="hidden" />
                  <button
                    type="button"
                    onClick={() => {
                      void stopSafeQrScanner(scannerRef.current)
                      scannerRef.current = null
                      setErr('')
                      setSubMode('MENU')
                    }}
                    className="w-full py-3.5 rounded-xl border border-white/15 bg-zinc-800 hover:bg-slate-700 text-white font-bold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" /> Regresar
                  </button>
                </div>
              )}

              {(subMode === 'BUSCAR' || subMode === 'APOYO') && (
                <div className="space-y-3 flex-1 flex flex-col">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSubMode('MENU')}
                      className="px-3.5 py-3 rounded-xl border border-white/15 bg-zinc-800 text-white font-bold cursor-pointer"
                    >
                      <ArrowLeft className="w-5 h-5" />
                    </button>
                    <input
                      type="text"
                      value={busqueda}
                      onChange={(e) => setBusqueda(e.target.value)}
                      placeholder="Nombre o No. de empleado..."
                      className="flex-1 min-w-0 rounded-xl bg-zinc-950 border border-white/20 px-3.5 py-3 text-base text-white placeholder:text-zinc-400"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[46vh] overflow-y-auto pr-1">
                    {guardiasFiltrados.slice(0, 30).map((emp) => (
                      <button
                        key={emp.id}
                        type="button"
                        onClick={() => {
                          setSelectedEmp(emp)
                          setEsApoyo(subMode === 'APOYO' || Boolean(plantaActiva && emp.planta_base_id !== plantaActiva.id))
                          setQrToken('')
                          setStep('ACTION')
                          setErr('')
                        }}
                        className="text-left p-4 rounded-xl border border-white/10 bg-zinc-950/90 hover:border-[#D4AF37] hover:bg-zinc-800 transition cursor-pointer"
                      >
                        <div className="text-base font-bold text-white">{emp.nombre_completo}</div>
                        <div className="text-xs font-mono text-[#D4AF37] mt-0.5">#{emp.numero_empleado}</div>
                      </button>
                    ))}

                    {guardiasRespaldo.length > 0 && (
                      <>
                        <div className="col-span-full pt-2 pb-1 border-t border-white/10">
                          <span className="text-[11px] font-mono uppercase tracking-wider text-amber-300 font-bold">
                            Otros puntos / Nuevo ingreso (se registrará como apoyo)
                          </span>
                        </div>
                        {guardiasRespaldo.slice(0, 20).map((emp) => (
                          <button
                            key={`respaldo-${emp.id}`}
                            type="button"
                            onClick={() => {
                              setSelectedEmp(emp)
                              setEsApoyo(true)
                              setQrToken('')
                              setStep('ACTION')
                              setErr('')
                            }}
                            className="text-left p-4 rounded-xl border border-amber-500/30 bg-amber-950/20 hover:border-amber-400 hover:bg-amber-950/40 transition cursor-pointer"
                          >
                            <div className="text-base font-bold text-white">{emp.nombre_completo}</div>
                            <div className="text-xs font-mono text-amber-300 mt-0.5">
                              #{emp.numero_empleado} · {emp.planta_base_id ? (plantaNombrePorId.get(emp.planta_base_id) || 'Otra planta') : 'Otros / Nuevo ingreso'}
                            </div>
                          </button>
                        ))}
                      </>
                    )}

                    {guardiasFiltrados.length === 0 && guardiasRespaldo.length === 0 && (
                      <div className="col-span-full text-center py-6 px-3 space-y-3">
                        <p className="text-sm text-zinc-300">
                          {subMode === 'BUSCAR' && busqueda.trim() === ''
                            ? 'Esta planta aún no tiene guardias base asignados. Escribe tu nombre o número arriba para buscarte en todo el padrón, o pulsa el botón inferior.'
                            : 'Sin guardias encontrados con ese criterio.'}
                        </p>
                        {subMode === 'BUSCAR' && (
                          <button
                            type="button"
                            onClick={() => setSubMode('APOYO')}
                            className="inline-flex items-center justify-center rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs px-4 py-2.5 cursor-pointer"
                          >
                            Ver todo el padrón (Apoyo / Otro punto)
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 'ACTION' && selectedEmp && (
            <div className="flex-1 flex flex-col justify-between gap-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-mono uppercase tracking-widest text-[#D4AF37]">Paso 2 de 2 · ¿Qué vas a registrar?</div>
                  <h2 className="text-2xl sm:text-3xl font-extrabold text-white mt-1">
                    Hola, {selectedEmp.nombre_completo}
                  </h2>
                  <div className="text-sm font-mono text-zinc-400 mt-0.5">Empleado #{selectedEmp.numero_empleado}</div>
                </div>
                <button
                  type="button"
                  onClick={resetWizard}
                  className="px-3 py-1.5 rounded-lg border border-white/15 text-xs font-semibold text-zinc-300 hover:text-white cursor-pointer"
                >
                  No soy yo
                </button>
              </div>

              {horasSemana?.alerta58 && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-3 flex items-center gap-2.5 text-sm font-semibold text-amber-200">
                  <AlertTriangle className="w-5 h-5 shrink-0 text-amber-400" />
                  <span>Aviso preventivo: acumulas {horasSemana.horas.toFixed(1)} hrs en la semana activa (58:00h+).</span>
                </div>
              )}

              {necesitaFotoStep ? (
                <div className="rounded-2xl border border-[#D4AF37]/40 bg-zinc-950 p-5 text-center space-y-4">
                  <div className="text-base font-bold text-white">
                    Fotografía de evidencia del punto requerida en esta planta
                  </div>
                  <label className="inline-flex items-center justify-center gap-2 px-6 py-4 rounded-2xl bg-[#D4AF37] text-[#111315] hover:bg-[#E5C158] text-white font-extrabold text-lg cursor-pointer">
                    <Camera className="w-6 h-6" />
                    <span>Tomar foto del punto</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => handleFotoEvidencia(e.target.files?.[0])}
                    />
                  </label>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 mt-auto">
                  {accionesInteligentes.enPermiso ? (
                    <button
                      type="button"
                      disabled={guardando}
                      onClick={() => void ejecutarRegistro('ENTRADA_PERMISO')}
                      className="w-full py-6 px-5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xl cursor-pointer disabled:opacity-50"
                    >
                      {guardando ? 'Guardando...' : 'Regresar de Permiso'}
                    </button>
                  ) : !accionesInteligentes.hasEntrada ? (
                    <button
                      type="button"
                      disabled={guardando}
                      onClick={() => void ejecutarRegistro('ENTRADA')}
                      className="w-full py-6 px-5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xl cursor-pointer disabled:opacity-50"
                    >
                      {guardando ? 'Guardando...' : 'Entrada de Turno'}
                    </button>
                  ) : (
                    <>
                      {!accionesInteligentes.hasComida && (
                        <button
                          type="button"
                          disabled={guardando}
                          onClick={() => void ejecutarRegistro('COMIDA')}
                          className="w-full py-5 px-5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xl cursor-pointer disabled:opacity-50"
                        >
                          {guardando ? 'Guardando...' : 'Salir a Comer (30 min)'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={guardando}
                        onClick={() => void ejecutarRegistro('SALIDA')}
                        className="w-full py-5 px-5 rounded-2xl bg-[#D4AF37] text-[#111315] hover:bg-[#E5C158] text-white font-extrabold text-xl cursor-pointer disabled:opacity-50"
                      >
                        {guardando ? 'Guardando...' : 'Salida de Turno'}
                      </button>
                      {!accionesInteligentes.hasComida && (
                        <button
                          type="button"
                          disabled={guardando}
                          onClick={() => void ejecutarRegistro('SALIDA_PERMISO')}
                          className="w-full py-3.5 px-5 rounded-xl bg-zinc-800 hover:bg-slate-700 border border-white/15 text-zinc-200 font-bold text-base cursor-pointer disabled:opacity-50"
                        >
                          Salir con permiso
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {step === 'RECEIPT' && receipt && (
            <div className="flex-1 flex flex-col justify-between gap-5 text-center py-2">
              <div className="space-y-3">
                <div className="w-16 h-16 mx-auto rounded-full bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center">
                  <CheckCircle2 className="w-10 h-10 text-emerald-400" />
                </div>
                <div className="text-xs font-mono uppercase tracking-widest text-emerald-400">Comprobante Registrado</div>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-white">{receipt.eventoLabel}</h2>
                <div className="rounded-2xl bg-zinc-950 border border-emerald-500/30 p-4 text-left space-y-1.5 max-w-md mx-auto text-sm">
                  <div><span className="text-zinc-400">Guardia:</span> <strong className="text-white">{receipt.guardia} (#{receipt.numEmpleado})</strong></div>
                  <div><span className="text-zinc-400">Planta:</span> <strong className="text-white">{receipt.planta}</strong></div>
                  <div><span className="text-zinc-400">Clave desglose:</span> <strong className="font-mono text-[#D4AF37]">{receipt.codigoDesglose}</strong></div>
                  <div><span className="text-zinc-400">Hora Juárez:</span> <strong className="font-mono text-white">{receipt.horaJuarez}</strong></div>
                  {receipt.retornoComida && (
                    <div className="text-amber-300 font-bold">Retorno sugerido (+30 min): {receipt.retornoComida}</div>
                  )}
                  {receipt.horasTexto && (
                    <div className="text-emerald-300 font-bold">Total laborado: {receipt.horasTexto}</div>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                <div className="w-full bg-zinc-800 rounded-full h-2 overflow-hidden">
                  <div
                    style={{ width: `${(countdown / 4) * 100}%` }}
                    className="h-full bg-emerald-400 transition-all duration-1000"
                  />
                </div>
                <button
                  type="button"
                  onClick={resetWizard}
                  className="w-full py-4 px-5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-lg inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RefreshCw className="w-5 h-5" />
                  <span>Listo / Siguiente guardia ({countdown}s)</span>
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {manifestEmp && plantaActiva && (
        <ManifiestoLftModal
          empleadoId={manifestEmp.id}
          guardiaNombre={manifestEmp.nombre}
          plantaId={plantaActiva.id}
          plantaNombre={plantaActiva.nombre}
          coords={null}
          onClose={() => { setManifestEmp(null); setPendingEvento(null) }}
          onSigned={() => {
            const ev = pendingEvento
            setManifestEmp(null)
            setPendingEvento(null)
            if (ev) void ejecutarRegistro(ev)
          }}
        />
      )}
    </div>
  )
}
