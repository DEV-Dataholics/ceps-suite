import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  hasError: boolean
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false }

  static getDerivedStateFromError(): State {
    return { hasError: true }
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Handled gracefully with Spanish recovery UI
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#111315] p-4 text-zinc-100">
          <div className="max-w-md w-full rounded-2xl border border-rose-500/40 bg-zinc-900/90 p-6 text-center space-y-4 shadow-2xl">
            <h2 className="text-lg font-extrabold text-white">Ocurrió un imprevisto temporal</h2>
            <p className="text-xs text-zinc-300">
              La pantalla encontró un problema momentáneo. Pulsa el botón para recargar y continuar operando.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-xl bg-[#D4AF37] text-[#111315] hover:bg-[#E5C158] text-white text-xs font-extrabold cursor-pointer"
            >
              Recargar pantalla
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
