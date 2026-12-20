import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react'

const ToastContext = createContext(null)

const styles = {
  success: { cls: 'toast-success', Icon: CheckCircle2, iconCls: 'text-emerald-600', role: 'status' },
  error: { cls: 'toast-error', Icon: AlertCircle, iconCls: 'text-rose-600', role: 'alert' },
  info: { cls: 'toast-info', Icon: Info, iconCls: 'text-brand-600', role: 'status' },
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside ToastProvider')
  return ctx
}

export default function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const push = useCallback((type, message) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    setToasts((prev) => [...prev, { id, type, message }].slice(-4))
    window.setTimeout(() => dismiss(id), 5000)
  }, [dismiss])

  const value = useMemo(() => ({
    success: (message) => push('success', message),
    error: (message) => push('error', message),
    info: (message) => push('info', message),
    dismiss,
  }), [push, dismiss])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-5 right-5 z-[60] flex flex-col items-end gap-2 no-print" aria-live="polite">
        {toasts.map((toast) => {
          const style = styles[toast.type] || styles.info
          const Icon = style.Icon
          return (
            <div key={toast.id} role={style.role} className={`toast pointer-events-auto ${style.cls}`}>
              <Icon size={17} className={`mt-0.5 shrink-0 ${style.iconCls}`} />
              <p className="flex-1 text-[13px] leading-snug text-slate-700">{toast.message}</p>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                className="shrink-0 rounded p-0.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                aria-label="Đóng thông báo"
              >
                <X size={14} />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}
