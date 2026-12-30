import { useState } from 'react'
import { Eye, EyeOff, Lock, ShieldCheck, User, LogIn } from 'lucide-react'
import { setAuthToken, type AuthUser } from '../lib/api'

interface Props {
  onLogin: (user: AuthUser, serverTime?: string) => void
}

export function LoginView({ onLogin }: Props) {
  const [usuario, setUsuario] = useState('')
  const [password, setPassword] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usuario: usuario.trim(), password }),
      })
      const d = await res.json()
      if (!res.ok || d.status !== 'ok' || !d.token || !d.user) {
        throw new Error(d.message || 'No se pudo iniciar sesión.')
      }
      setAuthToken(d.token)
      onLogin(d.user as AuthUser, d.server_time)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error de autenticación.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#070B14] text-slate-100 px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0B1120]/90 backdrop-blur-xl p-6 sm:p-8 shadow-2xl shadow-sky-950/30">
        <div className="flex flex-col items-center text-center mb-7">
          <div className="w-20 h-20 rounded-2xl bg-[#0A162B] border border-[#D4AF37]/40 flex items-center justify-center shadow-lg shadow-sky-950/50 p-2 mb-3">
            <img src="/ceps-logo.png" alt="CEPS Paso del Norte" className="w-full h-full object-contain" />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white">
            CEPS <span className="text-[#D4AF37]">PASO DEL NORTE</span>
          </h1>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-sky-300 mt-1">
            Seguridad Privada y Custodia · LFT / STPS
          </p>
        </div>

        <form onSubmit={(e) => void submit(e)} className="space-y-4">
          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-semibold text-rose-300">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="login-usuario" className="block text-xs font-bold text-slate-300 mb-1.5 cursor-pointer">Usuario</label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="login-usuario"
                type="text"
                autoComplete="username"
                required
                value={usuario}
                onChange={(e) => setUsuario(e.target.value)}
                placeholder="Ej. admin, caseta..."
                className="w-full min-h-[44px] rounded-xl border border-white/10 bg-slate-950/70 pl-10 pr-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
              />
            </div>
          </div>

          <div>
            <label htmlFor="login-password" className="block text-xs font-bold text-slate-300 mb-1.5 cursor-pointer">Contraseña</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="login-password"
                type={showPass ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full min-h-[44px] rounded-xl border border-white/10 bg-slate-950/70 pl-10 pr-11 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
              />
              <button
                type="button"
                aria-label={showPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-white cursor-pointer"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 px-4 py-3 text-sm font-extrabold text-white shadow-lg shadow-sky-500/25 transition"
          >
            <LogIn className="w-4 h-4" />
            {loading ? 'Verificando acceso...' : 'Iniciar Sesión'}
          </button>
        </form>

        <div className="mt-6 pt-4 border-t border-white/10 text-center text-[11px] text-slate-500">
          Acceso restringido a personal autorizado · Hora oficial Ciudad Juárez, Chih.
        </div>
      </div>
    </div>
  )
}
