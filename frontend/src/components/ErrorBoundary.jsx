import { Component } from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('UI error:', error, info)
  }

  render() {
    if (!this.state.error) return this.props.children

    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="card card-pad w-full max-w-lg text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-amber-50 text-amber-600">
            <AlertTriangle size={22} />
          </span>
          <h1 className="page-title mt-4 text-xl text-slate-900">Trang gặp sự cố</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-500">
            Đã có lỗi khi hiển thị nội dung. Dữ liệu của bạn vẫn an toàn — hãy tải lại trang để tiếp tục.
          </p>
          <p className="mt-3 break-words rounded-lg bg-slate-50 p-2 text-left text-xs text-slate-400">
            {this.state.error.message}
          </p>
          <button type="button" onClick={() => window.location.reload()} className="btn btn-primary mt-5">
            <RotateCcw size={16} /> Tải lại trang
          </button>
        </div>
      </div>
    )
  }
}
