import { useEffect, useState } from 'react'
import {
  Settings, Server, KeyRound, DatabaseBackup, ExternalLink,
  Save, Trash2, Loader2, Info, CheckCircle2,
} from 'lucide-react'
import api, { getErrorMessage } from '../lib/api'
import PageHeader from '../components/PageHeader'
import { useToast } from '../components/ToastProvider'

const providerOptions = [
  { value: 'ollama', label: 'Ollama (chạy trên máy, miễn phí)', hint: 'Không cần API key, không giới hạn lượt đọc' },
  { value: 'gemini', label: 'Google Gemini', hint: 'Có gói miễn phí nhưng giới hạn lượt/phút' },
  { value: 'openai-responses', label: 'OpenAI Responses API', hint: 'Khuyên dùng cho đọc ảnh viết tay' },
  { value: 'openai-chat', label: 'OpenAI Chat Completions', hint: 'Dùng cho provider tương thích OpenAI' },
]

const infoCards = [
  {
    icon: Server,
    tone: 'bg-brand-50 text-brand-600',
    title: 'URL Backend',
    content: 'Cấu hình trong file frontend/.env với biến VITE_API_BASE_URL.',
    hint: 'Mặc định: http://localhost:4000/api',
  },
  {
    icon: DatabaseBackup,
    tone: 'bg-money-50 text-money-600',
    title: 'Sao lưu Excel',
    content: 'Hệ thống luôn backup file Excel gốc trước mỗi lần cập nhật.',
    hint: 'File backup được lưu trong thư mục uploads/excel-backups.',
  },
]

const emptyForm = { provider: 'openai-responses', apiUrl: '', model: '', apiKey: '' }

export default function SettingsPage() {
  const [config, setConfig] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(null)
  const toast = useToast()

  useEffect(() => {
    api.get('/ai/config')
      .then((res) => {
        setConfig(res.data)
        setForm({
          provider: res.data.provider,
          apiUrl: res.data.apiUrl,
          model: res.data.model,
          apiKey: '',
        })
      })
      .catch(() => setMessage({ type: 'error', text: 'Không thể tải cấu hình AI từ backend.' }))
      .finally(() => setLoading(false))
  }, [])

  const save = async () => {
    setSaving(true)
    setMessage(null)
    try {
      const payload = { provider: form.provider, apiUrl: form.apiUrl, model: form.model }
      if (form.apiKey.trim()) payload.apiKey = form.apiKey
      const res = await api.put('/ai/config', payload)
      setConfig(res.data)
      setForm((prev) => ({ ...prev, apiKey: '' }))
      toast.success('Đã lưu cấu hình AI. Bạn có thể thử đọc ảnh viết tay ngay.')
    } catch (error) {
      toast.error(getErrorMessage(error, 'Lưu cấu hình thất bại.'))
    } finally {
      setSaving(false)
    }
  }

  const clearKey = async () => {
    if (!window.confirm('Xóa khóa AI đã lưu? Tính năng đọc ảnh viết tay sẽ ngừng hoạt động.')) return
    setSaving(true)
    setMessage(null)
    try {
      const res = await api.put('/ai/config', { ...form, apiKey: '' })
      setConfig(res.data)
      setForm((prev) => ({ ...prev, apiKey: '' }))
      toast.success('Đã xóa khóa AI.')
    } catch (error) {
      toast.error(getErrorMessage(error, 'Xóa khóa thất bại.'))
    } finally {
      setSaving(false)
    }
  }

  const chooseProvider = (provider) => {
    const presets = {
      ollama: { apiUrl: 'http://127.0.0.1:11434', model: 'qwen3-vl:2b' },
      'openai-responses': { apiUrl: 'https://api.openai.com/v1/responses', model: 'gpt-4.1-mini' },
      'openai-chat': { apiUrl: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini' },
      gemini: {
        apiUrl: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent',
        model: 'gemini-3.5-flash',
      },
    }
    setForm((prev) => ({ ...prev, provider, ...presets[provider] }))
  }

  return (
    <section className="space-y-5">
      <PageHeader
        eyebrow="Cấu hình hệ thống"
        icon={Settings}
        title="Cài đặt"
        description="Thiết lập nhận diện ảnh viết tay và xem thông tin cấu hình hệ thống."
        meta={(
          <span className={`badge ${config?.configured ? 'badge-money' : 'badge-amber'}`}>
            {loading ? 'Đang kiểm tra...' : config?.configured ? `Đã cấu hình ${config.maskedKey}` : 'Chưa cấu hình'}
          </span>
        )}
      />

      {message ? (
        <p role={message.type === 'error' ? 'alert' : 'status'} className={`alert ${message.type === 'error' ? 'alert-error' : 'alert-success'}`}>{message.text}</p>
      ) : null}

      <div className="card card-pad">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-amber-50 text-amber-600">
              <KeyRound size={19} />
            </span>
            <h2 className="section-title mt-4 text-xl text-slate-900">Khóa AI — nhận diện ảnh viết tay</h2>
            <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-600">
              Nhập API key để hệ thống đọc phiếu viết tay tiếng Việt. Khóa được lưu trên máy này
              (file <code className="rounded bg-slate-100 px-1">database/ai-settings.json</code>) và chỉ hiển thị dạng che khi xem lại.
            </p>
          </div>
        </div>

        {!loading && !config?.configured ? (
          <p className="alert alert-warn mt-4">
            <Info size={14} className="mr-1 inline" />
            Chưa có khóa AI. Ảnh sẽ được đọc bằng nhận diện cơ bản và thường cho kết quả sai với chữ viết tay.
          </p>
        ) : null}

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <label className="block">
            <span className="field-label">Nhà cung cấp</span>
            <select
              className="field"
              value={form.provider}
              onChange={(e) => chooseProvider(e.target.value)}
            >
              {providerOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
            <span className="field-hint">
              {providerOptions.find((option) => option.value === form.provider)?.hint}
            </span>
          </label>

          {form.provider === 'ollama' ? (
            <div className="block">
              <span className="field-label">Chạy trên máy</span>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-600">
                Không cần API key. Cần Ollama đang chạy và model đã tải về.
              </div>
              <span className="field-hint">
                Cài model: <code className="rounded bg-slate-100 px-1">ollama pull qwen3-vl:2b</code>
              </span>
            </div>
          ) : (
            <label className="block">
              <span className="field-label">API key</span>
              <input
                type="password"
                className="field"
                value={form.apiKey}
                onChange={(e) => setForm((prev) => ({ ...prev, apiKey: e.target.value }))}
                placeholder={config?.configured ? `Đã lưu ${config.maskedKey} — để trống nếu không đổi` : 'Dán API key vào đây'}
                autoComplete="off"
              />
              <span className="field-hint">
                {form.provider === 'gemini'
                  ? 'Lấy key tại aistudio.google.com/app/apikey'
                  : 'Lấy key tại platform.openai.com/api-keys'}
              </span>
            </label>
          )}

          <label className="block md:col-span-2">
            <span className="field-label">API URL</span>
            <input
              className="field"
              value={form.apiUrl}
              onChange={(e) => setForm((prev) => ({ ...prev, apiUrl: e.target.value }))}
              placeholder="https://api.openai.com/v1/responses"
            />
          </label>

          <label className="block">
            <span className="field-label">Model</span>
            <input
              className="field"
              value={form.model}
              onChange={(e) => setForm((prev) => ({ ...prev, model: e.target.value }))}
              placeholder="gpt-4.1-mini"
            />
          </label>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button onClick={save} disabled={loading || saving} className="btn btn-primary">
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            {saving ? 'Đang lưu...' : 'Lưu cấu hình AI'}
          </button>
          <button onClick={clearKey} disabled={loading || saving || !config?.configured} className="btn btn-danger">
            <Trash2 size={15} /> Xóa khóa
          </button>
          {config?.configured ? (
            <span className="flex items-center gap-1.5 text-sm text-emerald-600">
              <CheckCircle2 size={15} /> Sẵn sàng đọc ảnh
            </span>
          ) : null}
          {form.provider !== 'ollama' ? (
            <a
              className="btn btn-outline ml-auto"
              href={form.provider === 'gemini'
                ? 'https://aistudio.google.com/app/apikey'
                : 'https://platform.openai.com/api-keys'}
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink size={15} /> Lấy API key
            </a>
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {infoCards.map((item) => {
          const Icon = item.icon
          return (
            <div key={item.title} className="card card-pad transition hover:-translate-y-0.5 hover:shadow-lg">
              <span className={`grid h-11 w-11 place-items-center rounded-xl ${item.tone}`}>
                <Icon size={19} />
              </span>
              <h2 className="section-title mt-4 text-base text-slate-900">{item.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{item.content}</p>
              <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-400">
                <ExternalLink size={12} /> {item.hint}
              </p>
            </div>
          )
        })}
      </div>
    </section>
  )
}
