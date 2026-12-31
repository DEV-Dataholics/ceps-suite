import { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, Eye, EyeOff, KeyRound, Plus, Shield, UserCheck, UserX, Database, Trash2, Play } from 'lucide-react'
import { apiFetch, PERFILES_OPERATIVOS, type PerfilOperativo } from '../lib/api'

interface UsuarioRow {
  id: number
  usuario: string
  nombre_completo: string
  perfil: PerfilOperativo
  activo: number
  ultimo_acceso: string | null
  created_at: string
}

export function UsuariosPanel() {
  const [usuarios, setUsuarios] = useState<UsuarioRow[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')

  const [nuevoUsuario, setNuevoUsuario] = useState('')
  const [nuevoNombre, setNuevoNombre] = useState('')
  const [nuevoPerfil, setNuevoPerfil] = useState<PerfilOperativo>('Caseta / Guardia')
  const [nuevaPass, setNuevaPass] = useState('')
  const [creando, setCreando] = useState(false)

  const [resetId, setResetId] = useState<number | null>(null)
  const [resetPass, setResetPass] = useState('')
  const [showNuevaPass, setShowNuevaPass] = useState(false)
  const [showResetPass, setShowResetPass] = useState(false)
  const [showDemoPanel, setShowDemoPanel] = useState(false)
  const [demoAnio, setDemoAnio] = useState<number>(2026)
  const [demoSemana, setDemoSemana] = useState<number>(49)
  const [demoDuracion, setDemoDuracion] = useState<1 | 4>(4)
  const [demoLoading, setDemoLoading] = useState(false)
  const [demoResumen, setDemoResumen] = useState<Record<string, number> | null>(null)
  const [confirmLimpiarText, setConfirmLimpiarText] = useState('')
  const [showLimpiarBox, setShowLimpiarBox] = useState(false)

  const cargarDemo = async () => {
    setDemoLoading(true)
    setMsg('')
    setErr('')
    try {
      const res = await apiFetch('/api/v1/admin/demo-cargar', {
        method: 'POST',
        body: JSON.stringify({ anio: demoAnio, semana: demoSemana, duracion: demoDuracion }),
      })
      const d = await res.json()
      if (!res.ok || d.status !== 'ok') throw new Error(d.message || 'Error cargando datos demo')
      setDemoResumen(d.resumen || null)
      setMsg(
        demoDuracion === 4
          ? `4 semanas consecutivas (desde Semana ${demoSemana} de ${demoAnio}) cargadas correctamente sobre el padrón real.`
          : `Semana ${demoSemana} de ${demoAnio} cargada correctamente sobre el padrón real.`
      )
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando demostración')
    } finally {
      setDemoLoading(false)
    }
  }

  const limpiarDemo = async () => {
    if (confirmLimpiarText.trim() !== 'LIMPIAR DEMO') {
      setErr('Escribe exactamente LIMPIAR DEMO para confirmar la limpieza.')
      return
    }
    setDemoLoading(true)
    setMsg('')
    setErr('')
    try {
      const res = await apiFetch('/api/v1/admin/demo-limpiar', {
        method: 'POST',
        body: JSON.stringify({ confirmacion: confirmLimpiarText.trim() }),
      })
      const d = await res.json()
      if (!res.ok || d.status !== 'ok') throw new Error(d.message || 'Error limpiando datos demo')
      setDemoResumen(null)
      setConfirmLimpiarText('')
      setShowLimpiarBox(false)
      setMsg(d.message || 'Datos de demostración eliminados.')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error limpiando demostración')
    } finally {
      setDemoLoading(false)
    }
  }

  const cargar = async () => {
    setLoading(true)
    setErr('')
    try {
      const r = await apiFetch('/api/v1/usuarios')
      const d = await r.json()
      if (!r.ok || d.status !== 'ok') throw new Error(d.message || 'Error cargando usuarios')
      setUsuarios(d.usuarios || [])
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando usuarios')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void cargar()
  }, [])

  const crear = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr('')
    setMsg('')
    setCreando(true)
    try {
      const r = await apiFetch('/api/v1/usuarios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          usuario: nuevoUsuario.trim(),
          nombre_completo: nuevoNombre.trim(),
          perfil: nuevoPerfil,
          password: nuevaPass,
          activo: 1,
        }),
      })
      const d = await r.json()
      if (!r.ok || d.status !== 'ok') throw new Error(d.message || 'No se pudo crear el usuario')
      setMsg(`Cuenta '${nuevoUsuario.trim()}' creada con perfil ${nuevoPerfil}.`)
      setNuevoUsuario('')
      setNuevoNombre('')
      setNuevaPass('')
      await cargar()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error creando usuario')
    } finally {
      setCreando(false)
    }
  }

  const actualizar = async (id: number, patch: Partial<{ perfil: PerfilOperativo; activo: number; password: string }>, okText: string) => {
    setErr('')
    setMsg('')
    try {
      const r = await apiFetch(`/api/v1/usuarios/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      const d = await r.json()
      if (!r.ok || d.status !== 'ok') throw new Error(d.message || 'Error actualizando usuario')
      setMsg(okText)
      setResetId(null)
      setResetPass('')
      await cargar()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error actualizando usuario')
    }
  }

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-white/10 bg-zinc-900/70 backdrop-blur-md p-4 sm:p-6 shadow-xl">
        <div className="flex items-center gap-2.5 mb-4">
          <Shield className="w-5 h-5 text-[#D4AF37]" />
          <div>
            <span className="text-[11px] font-mono uppercase tracking-widest text-[#D4AF37]">Administración de Accesos</span>
            <h2 className="text-lg font-extrabold text-white">Gestión de Usuarios y Perfiles Operativos</h2>
          </div>
        </div>

        {err && <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-semibold text-rose-300">{err}</div>}
        {msg && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-semibold text-emerald-300">{msg}</div>}

        <form onSubmit={(e) => void crear(e)} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 mb-6 p-4 rounded-xl bg-zinc-950/60 border border-white/10">
          <input
            type="text"
            required
            placeholder="Usuario (ej. rh.juarez)"
            value={nuevoUsuario}
            onChange={(e) => setNuevoUsuario(e.target.value)}
            className="rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-xs text-white placeholder-slate-500"
          />
          <input
            type="text"
            required
            placeholder="Nombre completo"
            value={nuevoNombre}
            onChange={(e) => setNuevoNombre(e.target.value)}
            className="rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-xs text-white placeholder-slate-500"
          />
          <select
            value={nuevoPerfil}
            onChange={(e) => setNuevoPerfil(e.target.value as PerfilOperativo)}
            className="rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-xs text-white"
          >
            {PERFILES_OPERATIVOS.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
          <div className="relative">
            <input
              type={showNuevaPass ? 'text' : 'password'}
              required
              minLength={6}
              placeholder="Contraseña (mín. 6)"
              value={nuevaPass}
              onChange={(e) => setNuevaPass(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-white/10 bg-zinc-900 pl-3 pr-9 py-2 text-xs text-white placeholder-slate-500"
            />
            <button
              type="button"
              aria-label={showNuevaPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              onClick={() => setShowNuevaPass((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-white cursor-pointer"
            >
              {showNuevaPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <button
            type="submit"
            disabled={creando}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#D4AF37] text-[#111315] hover:bg-[#E5C158] disabled:opacity-50 px-3 py-2 text-xs font-bold text-white"
          >
            <Plus className="w-4 h-4" />
            {creando ? 'Guardando...' : 'Crear Cuenta'}
          </button>
        </form>

        {loading ? (
          <div className="text-xs text-zinc-400 py-6 text-center">Cargando cuentas de acceso...</div>
        ) : (
          <>
            {/* Mobile Cards (<768px) — cero desbordamiento horizontal */}
            <div className="md:hidden space-y-3">
              {usuarios.map((u) => (
                <div key={u.id} className="rounded-xl border border-white/10 bg-zinc-950/90 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono text-sm font-bold text-[#E5C158]">{u.usuario}</div>
                      <div className="text-sm font-bold text-white">{u.nombre_completo}</div>
                    </div>
                    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${Number(u.activo) === 1 ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`}>
                      {Number(u.activo) === 1 ? 'Activo' : 'Desactivado'}
                    </span>
                  </div>
                  <select
                    value={u.perfil}
                    onChange={(e) => void actualizar(u.id, { perfil: e.target.value as PerfilOperativo }, `Perfil de '${u.usuario}' actualizado.`)}
                    className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-xs text-white"
                  >
                    {PERFILES_OPERATIVOS.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => { if (Number(u.activo) === 1 && !window.confirm(`¿Desactivar la cuenta de '${u.usuario}'?`)) return; void actualizar(u.id, { activo: Number(u.activo) === 1 ? 0 : 1 }, `Acceso de '${u.usuario}' ${Number(u.activo) === 1 ? 'desactivado' : 'reactivado'}.`) }}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold border ${Number(u.activo) === 1 ? 'border-rose-500/30 text-rose-300' : 'border-emerald-500/30 text-emerald-300'}`}
                    >
                      {Number(u.activo) === 1 ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                      {Number(u.activo) === 1 ? 'Desactivar' : 'Activar'}
                    </button>
                    {resetId === u.id ? (
                      <div className="flex w-full items-center gap-2">
                        <div className="relative flex-1">
                          <input
                            type={showResetPass ? 'text' : 'password'}
                            minLength={6}
                            placeholder="Nueva clave"
                            value={resetPass}
                            onChange={(e) => setResetPass(e.target.value)}
                            className="w-full min-h-[44px] rounded-lg border border-white/15 bg-zinc-900 pl-2.5 pr-8 py-1.5 text-xs text-white"
                          />
                          <button
                            type="button"
                            aria-label="Mostrar u ocultar nueva clave"
                            onClick={() => setShowResetPass((v) => !v)}
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-white cursor-pointer"
                          >
                            {showResetPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => void actualizar(u.id, { password: resetPass }, `Contraseña de '${u.usuario}' restablecida.`)}
                          className="px-3 py-1.5 rounded-lg bg-[#D4AF37] text-[#111315] text-white text-xs font-bold"
                        >
                          Guardar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => { setResetId(u.id); setResetPass('') }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-500/30 text-amber-300 text-xs font-bold"
                      >
                        <KeyRound className="w-3.5 h-3.5" /> Restablecer clave
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table (>=768px) */}
            <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-white/10 text-zinc-400">
                  <th className="py-2.5 px-3">Usuario</th>
                  <th className="py-2.5 px-3">Nombre</th>
                  <th className="py-2.5 px-3">Perfil Operativo</th>
                  <th className="py-2.5 px-3">Estado</th>
                  <th className="py-2.5 px-3">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {usuarios.map((u) => (
                  <tr key={u.id} className="border-b border-white/5 hover:bg-white/[0.02]">
                    <td className="py-2.5 px-3 font-mono font-bold text-[#E5C158]">{u.usuario}</td>
                    <td className="py-2.5 px-3 text-white font-semibold">{u.nombre_completo}</td>
                    <td className="py-2.5 px-3">
                      <select
                        value={u.perfil}
                        onChange={(e) => void actualizar(u.id, { perfil: e.target.value as PerfilOperativo }, `Perfil de '${u.usuario}' actualizado.`)}
                        className="rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1.5 text-xs text-white"
                      >
                        {PERFILES_OPERATIVOS.map((p) => (
                          <option key={p} value={p}>{p}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${Number(u.activo) === 1 ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`}>
                        {Number(u.activo) === 1 ? 'Activo' : 'Desactivado'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => { if (Number(u.activo) === 1 && !window.confirm(`¿Desactivar la cuenta de '${u.usuario}'?`)) return; void actualizar(u.id, { activo: Number(u.activo) === 1 ? 0 : 1 }, `Acceso de '${u.usuario}' ${Number(u.activo) === 1 ? 'desactivado' : 'reactivado'}.`) }}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${Number(u.activo) === 1 ? 'border-rose-500/30 text-rose-300 hover:bg-rose-500/15' : 'border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/15'}`}
                        >
                          {Number(u.activo) === 1 ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                          {Number(u.activo) === 1 ? 'Desactivar' : 'Activar'}
                        </button>
                        {resetId === u.id ? (
                          <div className="inline-flex items-center gap-1">
                            <div className="relative">
                              <input
                                type={showResetPass ? 'text' : 'password'}
                                minLength={6}
                                placeholder="Nueva clave"
                                value={resetPass}
                                onChange={(e) => setResetPass(e.target.value)}
                                className="w-32 min-h-[36px] rounded-lg border border-white/15 bg-zinc-950 pl-2 pr-7 py-1 text-[11px] text-white"
                              />
                              <button
                                type="button"
                                aria-label="Mostrar u ocultar nueva clave"
                                onClick={() => setShowResetPass((v) => !v)}
                                className="absolute right-1 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-white cursor-pointer"
                              >
                                {showResetPass ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => void actualizar(u.id, { password: resetPass }, `Contraseña de '${u.usuario}' restablecida.`)}
                              className="px-2 py-1 rounded-lg bg-[#D4AF37] text-[#111315] text-white text-[11px] font-bold"
                            >
                              Guardar
                            </button>
                            <button
                              type="button"
                              onClick={() => { setResetId(null); setResetPass('') }}
                              className="px-2 py-1 rounded-lg bg-zinc-800 text-zinc-300 text-[11px]"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => { setResetId(u.id); setResetPass('') }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-500/30 text-amber-300 hover:bg-amber-500/15 text-[11px] font-bold"
                          >
                            <KeyRound className="w-3.5 h-3.5" /> Restablecer clave
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>

      {/* Herramientas de Demostración y Pruebas (Reversible) — Exclusivo Administrador */}
      <section className="rounded-2xl border border-[#D4AF37]/30 bg-zinc-900/70 backdrop-blur-md p-4 sm:p-6 shadow-xl space-y-4">
        <button
          type="button"
          onClick={() => setShowDemoPanel((v) => !v)}
          className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <Database className="w-5 h-5 text-[#D4AF37]" />
            <div>
              <span className="text-[11px] font-mono uppercase tracking-widest text-[#D4AF37]">
                Utilidad Ejecutiva · Solo Administrador
              </span>
              <h3 className="text-base sm:text-lg font-extrabold text-white">
                Herramientas de Demostración y Pruebas (Reversible)
              </h3>
            </div>
          </div>
          {showDemoPanel ? <ChevronDown className="w-5 h-5 text-[#D4AF37]" /> : <ChevronRight className="w-5 h-5 text-[#D4AF37]" />}
        </button>

        {showDemoPanel && (
        <>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
          <p className="text-xs text-zinc-400">
            Genera una semana operativa completa sobre el padrón real sin alterar el reloj en vivo del checador ni los catálogos base.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Año demo"
              value={demoAnio}
              onChange={(e) => setDemoAnio(Number(e.target.value))}
              className="rounded-xl border border-white/15 bg-zinc-950 px-3 py-2 text-xs text-white"
            >
              {[2026, 2027].map((yr) => (
                <option key={yr} value={yr}>Año {yr}</option>
              ))}
            </select>
            <select
              aria-label="Semana inicial demo"
              value={demoSemana}
              onChange={(e) => setDemoSemana(Number(e.target.value))}
              className="rounded-xl border border-white/15 bg-zinc-950 px-3 py-2 text-xs text-white"
            >
              {Array.from({ length: 53 }, (_, i) => i + 1).map((w) => (
                <option key={w} value={w}>Semana {w}</option>
              ))}
            </select>
            <select
              aria-label="Duración demo"
              value={demoDuracion}
              onChange={(e) => setDemoDuracion((Number(e.target.value) === 1 ? 1 : 4))}
              className="rounded-xl border border-white/15 bg-zinc-950 px-3 py-2 text-xs text-white"
            >
              <option value={1}>1 semana</option>
              <option value={4}>4 semanas consecutivas</option>
            </select>
            <button
              type="button"
              disabled={demoLoading}
              onClick={() => void cargarDemo()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 hover:bg-[#D4AF37] text-[#111315] disabled:opacity-50 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {demoLoading ? 'Procesando...' : 'Cargar Semana Demo Realista'}
            </button>
            <button
              type="button"
              disabled={demoLoading}
              onClick={() => setShowLimpiarBox((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-50 px-3.5 py-2 text-xs font-bold text-rose-300 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Limpiar Datos de Demostración
            </button>
          </div>
        </div>

        {showLimpiarBox && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-rose-200">
              Para eliminar únicamente los registros de demostración conservando intacto el padrón real, escribe{' '}
              <strong className="font-mono text-white">LIMPIAR DEMO</strong>:
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="LIMPIAR DEMO"
                value={confirmLimpiarText}
                onChange={(e) => setConfirmLimpiarText(e.target.value)}
                className="rounded-lg border border-rose-500/40 bg-zinc-950 px-3 py-1.5 text-xs font-mono text-white placeholder-slate-500"
              />
              <button
                type="button"
                disabled={demoLoading}
                onClick={() => void limpiarDemo()}
                className="rounded-lg bg-rose-600 hover:bg-rose-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                Confirmar Limpieza
              </button>
            </div>
          </div>
        )}

        {demoResumen && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-9 gap-2.5 pt-1">
            {[
              ['Semanas cargadas', demoResumen.semanas_cargadas],
              ['Jornadas', demoResumen.jornadas],
              ['Incidencias y Vacíos', demoResumen.incidencias_y_vacios],
              ['Ajustes VPA / VDA', demoResumen.ajustes_vpa_vda],
              ['Alertas >=58h', demoResumen.alertas_58h],
              ['Excedidos >59h', demoResumen.excedidos_59h],
              ['Equipos Consigna', demoResumen.equipos_consigna],
              ['Manifiestos LFT', demoResumen.manifiestos_firmados],
              ['Recorridos Rondines', demoResumen.recorridos_rondines],
            ].map(([label, val]) => (
              <div key={String(label)} className="rounded-xl border border-white/10 bg-zinc-950/70 p-2.5">
                <div className="text-[10px] uppercase tracking-wider text-zinc-400">{label}</div>
                <div className="text-base font-extrabold text-[#E5C158]">{val ?? 0}</div>
              </div>
            ))}
          </div>
        )}
              </>
        )}
      </section>
    </div>
  )
}
