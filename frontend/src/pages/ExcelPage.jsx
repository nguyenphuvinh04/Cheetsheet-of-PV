import { useEffect, useState } from 'react'
import dayjs from 'dayjs'
import { FileSpreadsheet, UploadCloud, Sheet, CalendarClock, Download, Loader2 } from 'lucide-react'
import api, { apiBase, getErrorMessage } from '../lib/api'
import PageHeader from '../components/PageHeader'
import { LoadingState, ErrorState, EmptyState } from '../components/AsyncState'
import { useToast } from '../components/ToastProvider'
import { useExcelSource } from '../hooks/useExcelSource'

export default function ExcelPage() {
  const [items, setItems] = useState([])
  const [errorText, setErrorText] = useState('')
  const [isUploading, setIsUploading] = useState(false)
  const [loading, setLoading] = useState(true)
  const toast = useToast()
  const { refresh: refreshSources, select: selectSource } = useExcelSource()

  const handleDownload = (downloadUrl) => {
    if (downloadUrl) window.open(apiBase + downloadUrl, '_blank')
  }

  const load = async () => {
    setLoading(true)
    setErrorText('')
    try {
      const res = await api.get('/excel/sources')
      setItems(res.data.items || [])
    } catch (error) {
      setErrorText(getErrorMessage(error, 'Không thể tải danh sách file.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const uploadFile = async (file) => {
    setErrorText('')
    setIsUploading(true)
    const formData = new FormData()
    formData.append('excelFile', file)
    try {
      const res = await api.post('/excel/upload-source', formData)
      await refreshSources()
      // Newly uploaded workbook becomes the active one everywhere in the app.
      if (res.data.item?._id) selectSource(res.data.item._id)
      await load()
      toast.success(`Đã tải lên file "${file.name}" thành công.`)
    } catch (error) {
      toast.error(getErrorMessage(error, 'Tải lên file thất bại.'))
    } finally {
      setIsUploading(false)
    }
  }

  return (
    <div className="space-y-5">

      <PageHeader
        eyebrow="Quản lý dữ liệu"
        icon={FileSpreadsheet}
        title="Quản lý file Excel"
        description="Tải lên file gốc và theo dõi các phiên bản đã cập nhật."
        meta={<span className="badge badge-brand">{items.length} file</span>}
      />

      {errorText ? <ErrorState message={errorText} onRetry={load} /> : null}

      <section className="card card-pad">
        <h2 className="section-title text-lg text-slate-900">Tải lên file Excel gốc</h2>
        <label className={`mt-4 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line bg-slate-50/60 p-8 text-center transition ${isUploading ? 'cursor-wait opacity-60' : 'cursor-pointer hover:border-brand-300 hover:bg-slate-50'}`}>
          <span className="grid h-12 w-12 place-items-center rounded-xl border border-line bg-white text-brand-600">
            {isUploading ? <Loader2 size={22} className="animate-spin" /> : <UploadCloud size={22} />}
          </span>
          <span className="text-sm font-semibold text-slate-700">
            {isUploading ? 'Đang tải lên...' : 'Chọn file .xlsx hoặc .xlsm'}
          </span>
          <span className="text-xs text-slate-500">File gốc sẽ được sao lưu tự động trước mỗi lần cập nhật</span>
          <input
            type="file"
            accept=".xlsx,.xlsm"
            disabled={isUploading}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) uploadFile(file)
            }}
          />
        </label>
      </section>

      <section className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-4">
          <Sheet size={17} className="text-brand-600" />
          <h2 className="section-title text-lg text-slate-900">Danh sách file đã tải</h2>
          <span className="badge badge-brand ml-auto">{items.length} file</span>
        </div>
        <div className="overflow-x-auto">
          {loading ? (
            <LoadingState label="Đang tải danh sách file..." />
          ) : items.length === 0 ? (
            <EmptyState title="Chưa có file Excel nào" hint="Tải lên file gốc ở phần trên để bắt đầu." icon={FileSpreadsheet} />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Tên file</th>
                  <th>Tháng/Năm</th>
                  <th className="num">Số sheet</th>
                  <th>Cập nhật cuối</th>
                  <th className="num">Tải xuống</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item._id}>
                    <td>
                      <span className="inline-flex items-center gap-2 font-semibold text-slate-800">
                        <FileSpreadsheet size={15} className="text-money-600" />
                        {item.originalName}
                      </span>
                    </td>
                    <td><span className="badge badge-brand">{item.month}/{item.year}</span></td>
                    <td className="num">{item.sheetNames.length}</td>
                    <td className="text-slate-500">
                      {item.lastUpdatedAt ? (
                        <span className="inline-flex items-center gap-1.5"><CalendarClock size={13} /> {dayjs(item.lastUpdatedAt).format('DD/MM/YYYY HH:mm')}</span>
                      ) : '—'}
                    </td>
                    <td className="num">
                      {item.downloadUrl ? (
                        <button onClick={() => handleDownload(item.downloadUrl)} className="btn btn-money !px-3 !py-1.5 !text-xs" title="Tải file Excel đã cập nhật">
                          <Download size={13} /> Tải file
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">Chưa có bản cập nhật</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  )
}
