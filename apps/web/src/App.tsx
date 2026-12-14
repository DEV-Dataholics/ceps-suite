import { useEffect, useState } from 'react'
import { ShieldCheck, Clock, Route, Package } from 'lucide-react'
import { ChecadorPanel } from './components/ChecadorPanel'
import { RondinesPanel } from './components/RondinesPanel'

interface HealthState {
  status: string
  plantas: number
  incidencias: number
}

interface CatalogosState {
  plantas: Array<{ id: number; codigo_planta: string; nombre: string; zona_nombre: string; cruza_medianoche: number }>
  empleados: Array<{ id: number; numero_empleado: string; nombre_completo: string; qr_token: string; planta_base_id: number | null }>
  incidencias: Array<{ codigo: string; nombre: string }>
}

export default function App() {
  const [tab, setTab] = useState<'checador' | 'rondines' | 'uniformes'>('checador')
  const [health, setHealth] = useState<HealthState | null>(null)
  const [catalogos, setCatalogos] = useState<CatalogosState>({ plantas: [], empleados: [], incidencias: [] })

  useEffect(() => {
    fetch('/api/v1/health').then((r) => r.json()).then((d: HealthState) => setHealth(d)).catch(() => setHealth(null))
    fetch('/api/v1/catalogos').then((r) => r.json()).then((d) => {
      if (d.status === 'ok') {
        setCatalogos({ plantas: d.plantas || [], empleados: d.empleados || [], incidencias: d.incidencias || [] })
      }
    }).catch(() => undefined)
  }, [])

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header style={{ background: '#0f172a', borderBottom: '2px solid var(--accent)', padding: '14px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <ShieldCheck size={28} color="#38bdf8" />
          <div>
            <div style={{ fontWeight: 800, fontSize: 17, letterSpacing: '0.03em' }}>CEPS SUITE</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Control de Asistencia, Rondines y Almacén de Uniformes</div>
          </div>
        </div>
        <div style={{ fontSize: 12, color: health?.status === 'ok' ? '#10b981' : '#f59e0b', fontWeight: 700 }}>
          {health?.status === 'ok'
            ? `● API Conectada (${health.plantas} plantas · ${health.incidencias} códigos)`
            : '● Conectando API...'}
        </div>
      </header>

      <nav style={{ display: 'flex', gap: 8, padding: '12px 20px', background: 'var(--bg-card)', borderBottom: '1px solid var(--border-subtle)', overflowX: 'auto' }}>
        <button
          onClick={() => setTab('checador')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '9px 14px', borderRadius: 8, border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: 13, background: tab === 'checador' ? 'var(--accent)' : 'var(--bg-input)', color: '#fff' }}
        >
          <Clock size={16} /> Checador Móvil
        </button>
        <button
          onClick={() => setTab('rondines')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '9px 14px', borderRadius: 8, border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: 13, background: tab === 'rondines' ? 'var(--accent)' : 'var(--bg-input)', color: '#fff' }}
        >
          <Route size={16} /> Rondines y Patrullaje
        </button>
        <button
          onClick={() => setTab('uniformes')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '9px 14px', borderRadius: 8, border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: 13, background: tab === 'uniformes' ? 'var(--accent)' : 'var(--bg-input)', color: '#fff' }}
        >
          <Package size={16} /> Almacén de Uniformes
        </button>
      </nav>

      <main style={{ flex: 1, padding: 20, maxWidth: 1200, width: '100%', margin: '0 auto' }}>
        {tab === 'checador' && (
          <ChecadorPanel
            plantas={catalogos.plantas}
            empleados={catalogos.empleados}
            incidencias={catalogos.incidencias}
          />
        )}
        {tab === 'rondines' && <RondinesPanel />}
        {tab === 'uniformes' && (
          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 12, padding: 20 }}>
            <h2 style={{ marginTop: 0, fontSize: 18 }}>MOD-03: Almacén e Inventario de Uniformes</h2>
            <p style={{ color: 'var(--text-muted)', fontSize: 14 }}>Módulo en despliegue secuencial.</p>
          </div>
        )}
      </main>
    </div>
  )
}
