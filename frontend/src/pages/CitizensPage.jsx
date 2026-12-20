import { useEffect, useState } from 'react'
import { Users, Trash2, Layers3 } from 'lucide-react'
import api, { getErrorMessage } from '../lib/api'
import PageHeader from '../components/PageHeader'
import { LoadingState, ErrorState, EmptyState } from '../components/AsyncState'
import { useToast } from '../components/ToastProvider'
import { countAppTurns } from '../utils/appHelpers'
import { useExcelSource } from '../hooks/useExcelSource'

export default function CitizensPage() {
  const [items, setItems] = useState([])
  const { sources: excelSources, selectedId: selectedSourceId, select: selectSource } = useExcelSource()
  const [workDate, setWorkDate] = useState('')
  const [loading, setLoading] = useState(true)
  const [errorText, setErrorText] = useState('')
  const toast = useToast()

  const load = async (sourceId = selectedSourceId) => {
    if (!sourceId) {
      setItems([])
      setLoading(false)
      return
    }
    setLoading(true)
    setErrorText('')
    try {
      const params = {}
      if (workDate) params.workDate = workDate
      if (sourceId) params.excelSourceId = sourceId
      const res = await api.get('/citizens', { params })
      setItems(res.data.items || [])
    } catch (error) {
      setErrorText(getErrorMessage(error, 'Không thể tải danh sách người dân.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load(selectedSourceId) }, [workDate, selectedSourceId])

  const removeCitizen = async (item) => {
    if (!window.confirm(`Xóa hồ sơ của "${item.fullName}"?\n\nHành động này chỉ xóa trong danh sách người dân, không xóa dữ liệu trong file Excel.`)) return
    setErrorText('')
    try {
      await api.delete(`/citizens/${item._id}`)
      await load()
      toast.success(`Đã xóa hồ sơ của ${item.fullName}.`)
    } catch (error) {
      toast.error(getErrorMessage(error, 'Xóa hồ sơ thất bại.'))
    }
  }

  return (
    <section className="space-y-5">

      <PageHeader
        eyebrow="Dữ liệu hồ sơ"
        icon={Users}
        title="Danh sách người dân"
        description="Xem lại các hồ sơ đã nhập và quản lý dữ liệu theo ngày."
        meta={<span className="badge badge-brand">{items.length} hồ sơ</span>}
      />

      {errorText ? <ErrorState message={errorText} onRetry={load} /> : null}

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-end gap-4 border-b border-slate-100 p-5">
          <label className="w-52">
            <span className="field-label">Lọc theo ngày</span>
            <input type="date" value={workDate} onChange={(e) => setWorkDate(e.target.value)} className="field" />
          </label>
          <label className="min-w-64 flex-1">
            <span className="field-label">File Excel</span>
            <select value={selectedSourceId} onChange={(e) => selectSource(e.target.value)} className="field">
              {excelSources.length === 0 ? <option value="">Chưa có file Excel</option> : null}
              {excelSources.map((src) => (
                <option key={src._id} value={src._id}>{src.originalName} ({src.month}/{src.year})</option>
              ))}
            </select>
          </label>
          <div className="ml-auto flex items-center gap-3">
            <span className="badge badge-brand"><Users size={13} /> {items.length} người</span>
            <span className="badge badge-money"><Layers3 size={13} /> {items.reduce((s, i) => s + countAppTurns(i.appUsage), 0)} lượt app</span>
          </div>
        </div>

        <div className="overflow-x-auto">
          {loading ? (
            <LoadingState label="Đang tải danh sách người dân..." />
          ) : items.length === 0 ? (
            <EmptyState
              title={workDate ? 'Không có hồ sơ trong ngày này' : 'Chưa có dữ liệu người dân'}
              hint="Dữ liệu sẽ xuất hiện sau khi bạn nhập liệu và lưu vào Excel."
              icon={Users}
              action={workDate ? (
                <button type="button" onClick={() => setWorkDate('')} className="btn btn-outline !py-1.5 !text-xs mt-2">
                  Xóa bộ lọc ngày
                </button>
              ) : null}
            />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Họ tên</th>
                  <th>Ngày sinh</th>
                  <th>SDT</th>
                  <th>File Excel</th>
                  <th className="num">Lượt app</th>
                  <th>Quà tặng</th>
                  <th>Người phối hợp</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item._id}>
                    <td className="font-semibold text-slate-800">{item.fullName}</td>
                    <td className="text-slate-500">{item.dateOfBirth || '—'}</td>
                    <td className="text-slate-500">{item.phone || '—'}</td>
                    <td className="text-slate-500">
                      {excelSources.find((src) => src._id === item.excelMeta?.excelFileId)?.originalName || '—'}
                    </td>
                    <td className="num"><span className="badge badge-brand">{countAppTurns(item.appUsage)}</span></td>
                    <td className="text-slate-600">
                      {item.giftNotes || (() => {
                        const m = String(item.notes || '').match(/BH[ĐD]|BHX|qu[àa]/giu)
                        return m ? [...new Set(m)].join(', ') : '—'
                      })()}
                    </td>
                    <td className="text-slate-600">{item.partnerName || '—'}</td>
                    <td className="num">
                      <button onClick={() => removeCitizen(item)} className="btn btn-danger !px-2 !py-1" title={`Xóa hồ sơ ${item.fullName}`} aria-label={`Xóa hồ sơ ${item.fullName}`}>
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </section>
  )
}
