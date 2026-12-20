import { AlertCircle, Inbox, Loader2, RefreshCw } from 'lucide-react'

export function LoadingState({ label = 'Đang tải dữ liệu...', className = '' }) {
  return (
    <div className={`flex flex-col items-center justify-center gap-2 px-4 py-12 text-sm text-slate-500 ${className}`} role="status" aria-live="polite">
      <Loader2 size={20} className="animate-spin text-brand-500" />
      <span>{label}</span>
    </div>
  )
}

export function ErrorState({ message, onRetry, className = '' }) {
  return (
    <div className={`flex flex-col items-center justify-center gap-3 px-4 py-10 text-center ${className}`} role="alert">
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-rose-50 text-rose-600">
        <AlertCircle size={19} />
      </span>
      <p className="max-w-md text-sm text-rose-700">{message || 'Đã xảy ra lỗi. Vui lòng thử lại.'}</p>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="btn btn-outline !py-1.5 !text-xs">
          <RefreshCw size={14} /> Thử lại
        </button>
      ) : null}
    </div>
  )
}

export function EmptyState({ title = 'Chưa có dữ liệu', hint, icon: Icon = Inbox, action, className = '' }) {
  return (
    <div className={`flex flex-col items-center justify-center gap-2 px-4 py-12 text-center ${className}`}>
      <span className="grid h-11 w-11 place-items-center rounded-xl bg-slate-100 text-slate-400">
        <Icon size={20} />
      </span>
      <p className="text-sm font-medium text-slate-600">{title}</p>
      {hint ? <p className="max-w-sm text-xs text-slate-400">{hint}</p> : null}
      {action}
    </div>
  )
}
