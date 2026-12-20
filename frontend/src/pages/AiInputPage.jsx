import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import dayjs from 'dayjs'
import {
  Sparkles, UploadCloud, CheckCircle2, Download, RotateCcw, Trash2, Plus, AlertTriangle, Loader2,
} from 'lucide-react'
import api, { apiBase, getErrorMessage } from '../lib/api'
import PageHeader from '../components/PageHeader'
import GridReviewPanel from '../components/GridReviewPanel'
import { useToast } from '../components/ToastProvider'
import { appColumns } from '../utils/appHelpers'
import { useExcelSource } from '../hooks/useExcelSource'

const UNCERTAIN_LABELS = {
  fullName: 'Họ tên',
  dateOfBirth: 'Ngày sinh',
  giftNotes: 'Quà',
  partnerName: 'Người phối hợp',
};

const uncertainLabel = (field) => UNCERTAIN_LABELS[field] || field;

const emptyRow = {
  fullName: '',
  dateOfBirth: '',
  phone: '',
  notes: '',
  giftNotes: '',
  partnerName: '',
  uncertainFields: [],
  appUsage: Object.fromEntries(appColumns.map((key) => [key, ''])),
}

export default function AiInputPage() {
  const [inputText, setInputText] = useState('')
  const [rows, setRows] = useState([])
  const { sources: excelSources, selectedId: excelSourceId, select: selectSource, refresh: refreshSources } = useExcelSource()
  const [workDate, setWorkDate] = useState(dayjs().format('YYYY-MM-DD'))
  const [location, setLocation] = useState('')
  const [ocrPreview, setOcrPreview] = useState([])
  const [isSaving, setIsSaving] = useState(false)
  const [isParsing, setIsParsing] = useState(false)
  const [errorText, setErrorText] = useState('')
  const [saveResult, setSaveResult] = useState(null)
  const [aiConfig, setAiConfig] = useState(null)
  const [isDragging, setIsDragging] = useState(false)
  const [verifyMode, setVerifyMode] = useState(false)
  const [reviewed, setReviewed] = useState(false)
  const [focusRow, setFocusRow] = useState(null)
  const resultRef = useRef(null)
  const toast = useToast()

  // Only images that went through the grid rebuild can be shown side by side.
  const grids = useMemo(() => ocrPreview.filter((item) => item.grid?.url), [ocrPreview])

  const uncertainCount = useMemo(
    () => rows.reduce((sum, row) => sum + (row.uncertainFields?.length || 0), 0),
    [rows],
  )
  const hasUncertain = uncertainCount > 0

  useEffect(() => {
    refreshSources().catch((error) => setErrorText(getErrorMessage(error, 'Không thể tải danh sách file Excel nguồn.')))
    api.get('/ai/config').then((res) => setAiConfig(res.data)).catch(() => setAiConfig(null))
  }, [])

  // Auto-scroll to the result panel after a successful save so the download button is visible
  useEffect(() => {
    if (saveResult && resultRef.current) {
      resultRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [saveResult])

  const parseText = async () => {
    setErrorText('')
    setSaveResult(null)
    setIsParsing(true)
    try {
      const res = await api.post('/ai/parse-text', { inputText })
      setRows(res.data.rows || [])
      setOcrPreview([])
      setReviewed(false)
    } catch (error) {
      setErrorText(getErrorMessage(error, 'Không thể phân tích văn bản.'))
    } finally {
      setIsParsing(false)
    }
  }

  const parseFiles = async (files) => {
    if (!files.length) return
    setErrorText('')
    setSaveResult(null)
    setIsParsing(true)
    setIsDragging(false)
    const formData = new FormData()
    files.forEach((file) => formData.append('files', file))
    formData.append('verify', verifyMode ? '1' : '0')
    setReviewed(false)
    try {
      const res = await api.post('/ai/parse-files', formData)
      setRows(res.data.rows || [])
      setOcrPreview(res.data.ocrResults || [])
    } catch (error) {
      setErrorText(getErrorMessage(error, 'Không thể phân tích file.'))
    } finally {
      setIsParsing(false)
    }
  }

  const updateRow = (index, key, value) => {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, [key]: value } : row)))
  }

  const updateApp = (index, appKey, value) => {
    setRows((prev) =>
      prev.map((row, i) => (i === index ? { ...row, appUsage: { ...row.appUsage, [appKey]: value } } : row)),
    )
  }

  const addRow = () => setRows((prev) => [...prev, { ...emptyRow }])
  const removeRow = (index) => setRows((prev) => prev.filter((_, i) => i !== index))

  const confirmSaveExcel = async () => {
    setErrorText('')
    setSaveResult(null)

    if (!excelSourceId) return setErrorText('Bạn chưa chọn file Excel nguồn.')
    if (!workDate) return setErrorText('Bạn chưa chọn ngày làm việc.')
    if (!rows.length) return setErrorText('Chưa có dữ liệu người dân để lưu.')
    if (hasUncertain && !reviewed) {
      return setErrorText(`Có ${uncertainCount} ô AI chưa chắc (đã tô vàng). Hãy kiểm tra và tích vào “Tôi đã kiểm tra các ô này” trước khi lưu.`)
    }

    try {
      setIsSaving(true)
      const res = await api.post('/excel/update', {
        excelSourceId,
        workDate,
        location,
        citizens: rows,
        allowDuplicates: false,
        saveToDb: true,
      })
      setSaveResult({
        inserted: res.data.inserted || [],
        warnings: res.data.warnings || [],
        sheetName: res.data.sheetName || '',
        downloadUrl: res.data.downloadUrl || '',
      })
      await refreshSources()
      toast.success(`Đã ghi ${res.data.inserted?.length || 0} dòng vào sheet ${res.data.sheetName || ''}.`)
    } catch (error) {
      toast.error(getErrorMessage(error, 'Lưu Excel thất bại.'))
    } finally {
      setIsSaving(false)
    }
  }

  const handleDownload = () => {
    if (saveResult?.downloadUrl) window.open(apiBase + saveResult.downloadUrl, '_blank')
  }

  const handleClearResult = () => {
    setSaveResult(null)
    setRows([])
    setInputText('')
    setOcrPreview([])
  }

  return (
    <div className="space-y-5">

      <PageHeader
        eyebrow="Trợ lý nhập liệu"
        icon={Sparkles}
        title="Nhập dữ liệu bằng AI"
        description="Dán văn bản hoặc tải nhiều file (ảnh viết tay, DOCX, PDF, XLSX...) — hệ thống đọc tất cả và đưa vào bảng để bạn kiểm tra trước khi lưu."
        meta={<span className="badge badge-brand">{rows.length} dòng chờ lưu</span>}
      />

      {errorText ? <p className="alert alert-error">{errorText}</p> : null}

      {aiConfig && !aiConfig.configured ? (
        <p className="alert alert-warn">
          Chưa cấu hình khóa AI — ảnh viết tay hiện chỉ được đọc bằng nhận diện cơ bản (độ chính xác thấp).
          Vào <Link to="/settings" className="font-semibold underline">Cài đặt → Khóa AI</Link> để thêm API key.
        </p>
      ) : null}

      {/* Input area */}
      <section className="card card-pad">
        <div className="grid gap-5 lg:grid-cols-2">
          <div>
            <label className="field-label">Nội dung văn bản</label>
            <textarea
              className="field min-h-48 resize-y"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={'Ví dụ:\nNguyễn Văn A - MB:2, VP:1\nTrần Thị B - VCB:3, SHB:1'}
            />
            <button onClick={parseText} disabled={isParsing || !inputText.trim()} className="btn btn-primary mt-3 w-full">
              {isParsing ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
              {isParsing ? 'Đang phân tích...' : 'Phân tích văn bản'}
            </button>
          </div>

          <div>
            <label className="field-label">Hoặc tải nhiều file lên</label>
            <label
              onDragOver={(e) => { e.preventDefault(); if (!isParsing) setIsDragging(true) }}
              onDragLeave={(e) => { e.preventDefault(); setIsDragging(false) }}
              onDrop={(e) => {
                e.preventDefault()
                setIsDragging(false)
                if (!isParsing) parseFiles(Array.from(e.dataTransfer.files || []))
              }}
              className={`flex min-h-48 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-5 text-center transition ${
                isParsing ? 'cursor-wait opacity-70' : 'cursor-pointer hover:border-brand-400 hover:bg-brand-50'
              } ${isDragging ? 'border-brand-500 bg-brand-50/70' : 'border-line bg-slate-50/60'}`}
            >
              <span className="grid h-12 w-12 place-items-center rounded-xl bg-white text-brand-600 shadow-sm">
                {isParsing ? <Loader2 size={22} className="animate-spin" /> : <UploadCloud size={22} />}
              </span>
              <span className="text-sm font-semibold text-slate-700">
                {isParsing ? 'Đang đọc file...' : isDragging ? 'Thả file vào đây' : 'Chọn nhiều file hoặc kéo thả vào đây'}
              </span>
              <span className="text-xs text-slate-500">Ảnh · DOCX · DOC · PDF · TXT · XLSX — hệ thống đọc tất cả rồi gộp vào một bảng</span>
              <input
                type="file"
                multiple
                disabled={isParsing}
                accept="image/*,.docx,.doc,.pdf,.txt,.xlsx,.xlsm"
                onChange={(e) => {
                  const files = Array.from(e.target.files || [])
                  e.target.value = ''
                  parseFiles(files)
                }}
                className="hidden"
              />
            </label>
            <label className="mt-3 flex items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={verifyMode}
                onChange={(e) => { setVerifyMode(e.target.checked); setReviewed(false) }}
                className="h-4 w-4"
              />
              Kiểm chứng kép AI (tuỳ chọn: đọc thêm lần 2 để đối chiếu ô dễ sai — chậm hơn)
            </label>
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-brand-100 bg-brand-50/60 p-3 text-xs leading-relaxed text-slate-600">
          <span className="font-semibold text-slate-800">Ảnh chuẩn để đọc chính xác nhất:</span>{' '}
          chụp thẳng góc, lấy đủ các cột trong khung hình, lấy nét vào chữ viết tay, không che khuất hoặc lóa sáng. <strong>Không gửi ảnh chụp màn hình/cắt cục bộ</strong> — hãy gửi ảnh gốc toàn phiếu, độ phân giải cao (&gt;1200px); phiếu dài thì tách thành từng ảnh riêng.
        </div>
      </section>

      {hasUncertain ? (
        <div className="alert alert-warn flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertTriangle size={16} /> {uncertainCount} ô AI chưa chắc — đã tô vàng trong bảng bên dưới. Hãy đối chiếu lại với ảnh gốc.
          </span>
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(e) => setReviewed(e.target.checked)}
              className="h-4 w-4"
            />
            Tôi đã kiểm tra các ô này
          </label>
        </div>
      ) : null}

      {/* Data table + the exact grid image the AI read, side by side on wide screens */}
      <div className={grids.length ? 'grid gap-5 xl:grid-cols-[minmax(0,1fr)_440px] xl:items-start' : ''}>
        {grids.length ? (
          <div className="xl:order-last xl:sticky xl:top-4">
            <GridReviewPanel grids={grids} focusRow={focusRow} />
          </div>
        ) : null}

        <section className="card card-pad">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="section-title text-xl text-slate-900">Kiểm tra dữ liệu trước khi lưu</h2>
              <p className="mt-0.5 text-xs text-slate-500">Bạn có thể chỉnh sửa trực tiếp các ô bên dưới.</p>
            </div>
            <span className="badge badge-brand">{rows.length} dòng dữ liệu</span>
          </div>

          <div className="table-wrap">
            <table className="table min-w-[1120px]">
              <thead>
                <tr>
                  <th>STT</th>
                  <th>Họ tên</th>
                  <th>Ngày sinh</th>
                  <th>SDT</th>
                  {appColumns.map((key) => <th key={key}>{key}</th>)}
                  <th>Quà tặng (M)</th>
                  <th>Người phối hợp (N)</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={appColumns.length + 6} className="empty">Chưa có dữ liệu. Hãy phân tích văn bản hoặc tải ảnh lên.</td></tr>
                ) : rows.map((row, index) => {
                  const flags = row.uncertainFields || []
                  const gridRow = Number(row.rowIndex) || null
                  const flagClass = (field) => (
                    flags.some((flag) => flag === field || flag.endsWith(`: ${field}`))
                      ? '!border-amber-400 !bg-amber-50'
                      : ''
                  )
                  return (
                    <tr
                      key={`${row.fullName}-${index}`}
                      onMouseEnter={() => setFocusRow(gridRow)}
                      onMouseLeave={() => setFocusRow(null)}
                      className={focusRow && focusRow === gridRow ? 'bg-brand-50/60' : ''}
                    >
                      <td className="num font-semibold text-slate-400">
                        {index + 1}
                        {gridRow && gridRow !== index + 1 ? (
                          <span className="ml-1 text-[10px] font-normal text-brand-500">#{gridRow}</span>
                        ) : null}
                      </td>
                      <td>
                        <input value={row.fullName || ''} onChange={(e) => updateRow(index, 'fullName', e.target.value)} onFocus={() => setFocusRow(gridRow)} className={`field !w-36 !py-1 ${flagClass('fullName')}`} />
                        {flags.length ? (
                          <p className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-amber-600">
                            <AlertTriangle size={11} /> {flags.map(uncertainLabel).join(', ')}
                          </p>
                        ) : null}
                      </td>
                      <td><input value={row.dateOfBirth || ''} onChange={(e) => updateRow(index, 'dateOfBirth', e.target.value)} onFocus={() => setFocusRow(gridRow)} className={`field !w-28 !py-1 ${flagClass('dateOfBirth')}`} /></td>
                      <td><input value={row.phone || ''} onChange={(e) => updateRow(index, 'phone', e.target.value)} onFocus={() => setFocusRow(gridRow)} className="field !w-28 !py-1" /></td>
                      {appColumns.map((key) => (
                        <td key={key}>
                          <input value={row.appUsage?.[key] || ''} onChange={(e) => updateApp(index, key, e.target.value)} onFocus={() => setFocusRow(gridRow)} className={`field !w-12 !px-2 !py-1 ${flagClass(key)}`} />
                        </td>
                      ))}
                      <td>
                        <input value={row.giftNotes || ''} onChange={(e) => updateRow(index, 'giftNotes', e.target.value)} onFocus={() => setFocusRow(gridRow)} placeholder="BHĐ, BHX..." className={`field !w-24 !py-1 ${flagClass('giftNotes')}`} />
                      </td>
                      <td>
                        <input value={row.partnerName || ''} onChange={(e) => updateRow(index, 'partnerName', e.target.value)} onFocus={() => setFocusRow(gridRow)} placeholder="Tên người phối hợp" className={`field !w-36 !py-1 ${flagClass('partnerName')}`} />
                      </td>
                      <td>
                        <button onClick={() => removeRow(index)} className="btn btn-danger !px-2 !py-1" title="Xóa dòng">
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4">
            <button onClick={addRow} className="btn btn-outline">
              <Plus size={16} /> Thêm dòng
            </button>
            <label className="w-44">
              <span className="field-label">Ngày làm việc</span>
              <input type="date" value={workDate} onChange={(e) => setWorkDate(e.target.value)} className="field" />
            </label>
            <label className="min-w-40 flex-1">
              <span className="field-label">Địa điểm</span>
              <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Ví dụ: Xã Tân An" className="field" />
            </label>
            <label className="w-56">
              <span className="field-label">File Excel nguồn</span>
              <select value={excelSourceId} onChange={(e) => selectSource(e.target.value)} className="field">
                <option value="">Chọn file Excel</option>
                {excelSources.map((src) => <option key={src._id} value={src._id}>{src.originalName}</option>)}
              </select>
            </label>
            <button onClick={confirmSaveExcel} disabled={isSaving || (hasUncertain && !reviewed)} aria-busy={isSaving} className="btn btn-primary ml-auto">
              {isSaving ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
              {isSaving ? 'Đang lưu...' : 'Xác nhận lưu Excel'}
            </button>
          </div>
        </section>
      </div>

      {/* Save result */}
      {saveResult && (
        <section ref={resultRef} className="card card-pad !border-emerald-200 !bg-emerald-50/50">
          <div className="flex items-center gap-2 text-emerald-700">
            <CheckCircle2 size={20} />
            <h2 className="section-title text-lg">Kết quả cập nhật Excel</h2>
          </div>
          <div className="mt-3 space-y-1.5 text-sm text-emerald-800">
            <p>Sheet: <strong>{saveResult.sheetName}</strong></p>
            <p>Đã ghi <strong>{saveResult.inserted.length}</strong> dòng
              {saveResult.inserted.length > 0 && (
                <span className="text-emerald-600"> ({saveResult.inserted.map((r) => `dòng ${r.row}: ${r.fullName}`).join(', ')})</span>
              )}
            </p>
            {saveResult.warnings.length > 0 && (
              <p className="text-amber-700">
                Cảnh báo: {saveResult.warnings.length} — {saveResult.warnings.map((w) => w.type === 'duplicate' ? `"${w.citizen}" (trùng dòng ${w.row})` : w.type).join(', ')}
              </p>
            )}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {saveResult.downloadUrl && (
              <button onClick={handleDownload} className="btn btn-money !px-5 !py-2.5">
                <Download size={17} /> Tải file Excel đã cập nhật
              </button>
            )}
            <button onClick={handleClearResult} className="btn btn-outline">
              <RotateCcw size={16} /> Nhập dữ liệu mới
            </button>
          </div>
        </section>
      )}

      {/* File parsing preview */}
      {!!ocrPreview.length && (
        <section className="card card-pad">
          <h2 className="section-title text-lg text-slate-900">Kết quả đọc file</h2>
          <div className="mt-3 space-y-2">
            {ocrPreview.map((item, idx) => (
              <div key={idx} className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                <p className="text-sm font-semibold text-slate-700">
                  {item.fileName}
                  <span className="badge badge-brand ml-2">{item.provider}</span>
                  <span className="badge badge-money ml-1">{item.rowCount ?? 0} dòng</span>
                </p>
                {item.verification?.enabled ? (
                  <p className={`mt-1 text-xs ${item.verification.mismatchCount ? 'text-amber-600' : 'text-emerald-600'}`}>
                    Kiểm chứng kép: {item.verification.agreement}% khớp
                    {item.verification.mismatchCount
                      ? ` — ${item.verification.mismatchCount} ô khác nhau, đã tô vàng`
                      : ' — không có ô mâu thuẫn'}
                  </p>
                ) : null}
                <pre className="mt-2 whitespace-pre-wrap text-xs text-slate-500">{item.text || '(không có văn bản)'}</pre>
                {item.warning ? <p className="mt-1 text-xs text-amber-600">{item.warning}</p> : null}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
