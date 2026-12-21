import { useEffect, useMemo, useState } from 'react'
import dayjs from 'dayjs'
import { useSearchParams } from 'react-router-dom'
import {
  NotebookPen, ClipboardList, CalendarDays, MapPin, Users,
  Layers3, Gift, Wallet, ChevronDown, ChevronRight, FileSpreadsheet,
  Download, Loader2, Info, RotateCcw,
} from 'lucide-react'
import api, { apiBase, getErrorMessage } from '../lib/api'
import StatCard from '../components/StatCard'
import PageHeader from '../components/PageHeader'
import { LoadingState, ErrorState, EmptyState } from '../components/AsyncState'
import { useToast } from '../components/ToastProvider'
import { calculateBreakdown, formatMoney, GIFT_PRICE, VPE_PRICE } from '../utils/appHelpers'
import { groupCitizensByDay } from '../utils/workData'
import { useExcelSource } from '../hooks/useExcelSource'

function Breakdown({ b, compact = false }) {
  const tiles = [
    { label: 'App 15', price: '15.000đ', value: b.app15, money: b.moneyApp15, tone: 'text-brand-700' },
    { label: 'VPE', price: `${formatMoney(VPE_PRICE)}đ`, value: b.vpe, money: b.moneyVpe, tone: 'text-sky-700' },
    { label: 'App 10', price: '10.000đ', value: b.app10, money: b.moneyApp10, tone: 'text-violet-700' },
    { label: 'Quà', price: `−${formatMoney(GIFT_PRICE)}đ`, value: b.gifts, money: -b.moneyGifts, tone: 'text-amber-700' },
  ]
  return (
    <div className={compact ? 'grid gap-2 sm:grid-cols-4' : 'grid gap-3 sm:grid-cols-3 lg:grid-cols-5'}>
      {tiles.map((tile) => (
        <div key={tile.label} className="rounded-xl border border-line bg-slate-50/70 p-3">
          <p className="eyebrow text-[10px]">{tile.label} · {tile.price}</p>
          <p className={`page-title mt-1 text-2xl ${tile.tone}`}>{tile.value}</p>
          <p className="mt-0.5 text-xs text-slate-500">= {formatMoney(tile.money)}đ</p>
        </div>
      ))}
      <div className="rounded-xl border border-money-200 bg-money-50/70 p-3">
        <p className="eyebrow text-[10px] text-money-700">Tổng tiền</p>
        <p className="page-title mt-1 text-2xl text-money-700">{formatMoney(b.total)}đ</p>
        <p className="mt-0.5 text-xs text-money-600">a15 + vpe + a10 − quà</p>
      </div>
    </div>
  )
}

export default function WorkLogsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const dateFromUrl = searchParams.get('date')

  const [citizens, setCitizens] = useState([])
  const { sources: excelSources, selectedId: selectedSourceId, select: selectSource } = useExcelSource()
  const [loading, setLoading] = useState(true)
  const [errorText, setErrorText] = useState('')
  const [selectedDate, setSelectedDate] = useState(dateFromUrl || null)
  const [sheetData, setSheetData] = useState(null)
  const [sheetLoading, setSheetLoading] = useState(false)
  const [sheetError, setSheetError] = useState('')
  const [resetting, setResetting] = useState(false)
  const toast = useToast()

  const loadCitizens = async (sourceId = selectedSourceId) => {
    if (!sourceId) {
      setCitizens([])
      setLoading(false)
      return
    }
    setLoading(true)
    setErrorText('')
    try {
      const res = await api.get('/citizens', {
        params: sourceId ? { excelSourceId: sourceId } : {},
      })
      setCitizens(res.data.items || [])
    } catch (error) {
      setErrorText(getErrorMessage(error, 'Không thể tải nhật ký.'))
    } finally {
      setLoading(false)
    }
  }

  const loadSheet = async (date, sourceId = selectedSourceId) => {
    setSheetLoading(true)
    setSheetError('')
    setSheetData(null)
    try {
      const params = { workDate: date }
      if (sourceId) params.excelSourceId = sourceId
      const res = await api.get('/excel/sheet-by-date', { params })
      setSheetData(res.data)
    } catch (error) {
      setSheetError(getErrorMessage(error, 'Không thể tải sheet Excel.'))
    } finally {
      setSheetLoading(false)
    }
  }

  // Data is always scoped to the selected workbook — same date in two files
  // must never be merged into one day.
  useEffect(() => { loadCitizens(selectedSourceId) }, [selectedSourceId])

  useEffect(() => {
    if (!selectedDate) return
    loadSheet(selectedDate)
  }, [selectedDate, selectedSourceId])

  // When arriving from Calendar with ?date=YYYY-MM-DD, open that day automatically
  useEffect(() => {
    if (!dateFromUrl) return
    setSelectedDate(dateFromUrl)
    // Remove the query param so toggling other days does not re-trigger this
    setSearchParams({}, { replace: true })
  }, [dateFromUrl])

  const dayGroups = useMemo(() => groupCitizensByDay(citizens), [citizens])

  const totals = useMemo(() => {
    const all = calculateBreakdown(citizens)
    return { days: dayGroups.length, citizens: citizens.length, ...all }
  }, [citizens, dayGroups])

  const handleDayClick = (date) => {
    if (selectedDate === date) {
      setSelectedDate(null)
      setSheetData(null)
    } else {
      setSelectedDate(date)
    }
  }

  const handleSourceChange = (id) => {
    selectSource(id)
    setSheetData(null)
  }

  // Wipe one day (citizens + Excel sheet rows) so it can be re-entered.
  const resetDay = async (date) => {
    const pretty = dayjs(date).format('DD/MM/YYYY')
    const group = dayGroups.find((g) => g.date === date)
    const sourceName = excelSources.find((s) => s._id === selectedSourceId)?.originalName || 'file đang chọn'
    const ok = window.confirm(
      `Reset ngày ${pretty} của file "${sourceName}" để nhập lại từ đầu?\n\n`
      + `- Xóa ${group ? group.citizens.length : 0} người dân của ngày này trong file này\n`
      + '- Xóa toàn bộ dữ liệu trong sheet Excel của ngày này\n'
      + '- Công thức TỔNG CỘNG / THU NHẬP được giữ nguyên\n'
      + '- Dữ liệu cùng ngày ở file khác KHÔNG bị ảnh hưởng\n'
      + '(File sẽ được sao lưu trước khi xóa)',
    )
    if (!ok) return

    setResetting(true)
    try {
      const res = await api.post('/excel/reset-day', { workDate: date, excelSourceId: selectedSourceId })
      const refreshed = await api.get('/citizens', {
        params: selectedSourceId ? { excelSourceId: selectedSourceId } : {},
      })
      setCitizens(refreshed.data.items || [])
      await loadSheet(date, selectedSourceId)
      toast.success(
        `Đã reset ngày ${pretty}: xóa ${res.data.deletedCitizens} người dân, `
        + `dọn ${res.data.clearedCells} ô trong sheet ${res.data.sheetName}.`,
      )
    } catch (error) {
      toast.error(getErrorMessage(error, 'Reset ngày thất bại.'))
    } finally {
      setResetting(false)
    }
  }

  const handleDownload = () => {
    if (sheetData?.downloadUrl) window.open(apiBase + sheetData.downloadUrl, '_blank')
  }

  return (
    <div className="space-y-5">

      <PageHeader
        eyebrow="Ghi nhận công việc"
        icon={NotebookPen}
        title="Nhật ký công việc"
        description="Tổng hợp theo ngày làm việc — bấm vào một ngày để xem chi tiết và file Excel."
        meta={<span className="badge badge-brand">{dayGroups.length} ngày đã ghi nhận</span>}
      />

      {errorText ? <ErrorState message={errorText} onRetry={() => loadCitizens(selectedSourceId)} /> : null}

      {/* Source workbook — same date in different files is kept separate */}
      <section className="card card-pad">
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-72 flex-1">
            <span className="field-label">File Excel đang xem</span>
            <select value={selectedSourceId} onChange={(e) => handleSourceChange(e.target.value)} className="field">
              {excelSources.length === 0 ? <option value="">Chưa có file Excel</option> : null}
              {excelSources.map((src) => (
                <option key={src._id} value={src._id}>
                  {src.originalName} ({src.month}/{src.year})
                </option>
              ))}
            </select>
          </label>
          <p className="max-w-md text-xs text-slate-500">
            Mỗi file là một sổ riêng. Cùng một ngày ở file khác sẽ không bị gộp vào đây.
          </p>
        </div>
      </section>

      {/* Pricing rule explanation */}
      <div className="card card-pad">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Info size={16} className="text-brand-600" /> Cách tính tiền
        </p>
        <div className="mt-3 grid gap-2 border-t border-line pt-3 text-xs text-slate-600 md:grid-cols-4">
          <p><strong className="text-slate-800">App 15 (15.000đ):</strong> MB, MSB, MBV, LP (B→E), TP, VIB, TE, PV (G→J)</p>
          <p><strong className="text-slate-800">VPE (30.000đ):</strong> cột F — gấp đôi app thường</p>
          <p><strong className="text-slate-800">App 10 (10.000đ):</strong> VIKKI(VK), SHB(SH), VCB(VC), BA, EX — cột K→O</p>
          <p><strong className="text-slate-800">Quà:</strong> −{formatMoney(GIFT_PRICE)}đ / phần (trừ vào thu nhập) · VNeID miễn phí</p>
        </div>
        <p className="mt-3 text-xs font-medium text-slate-700">
          Tổng tiền = (App 15 × 15.000đ) + (VPE × 30.000đ) + (App 10 × 10.000đ) − (Số quà × 15.000đ)
        </p>
      </div>

      {/* Overall summary */}
      <section className="space-y-3">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard title="Số ngày làm việc" value={totals.days} icon={CalendarDays} tone="brand" hint="ngày đã ghi nhận" />
          <StatCard title="Người dân" value={totals.citizens} icon={Users} tone="violet" hint="hồ sơ đã nhập" />
          <StatCard
            title="Tổng lượt app"
            value={totals.app15 + totals.vpe + totals.app10}
            icon={Layers3}
            tone="brand"
            hint={`${totals.app15} app 15 + ${totals.vpe} VPE + ${totals.app10} app 10`}
          />
          <StatCard
            title="Tổng thu nhập"
            value={`${formatMoney(totals.total)}đ`}
            icon={Wallet}
            tone="money"
            hint={`VPE ${formatMoney(totals.moneyVpe)}đ − quà ${formatMoney(totals.moneyGifts)}đ`}
          />
        </div>
        <div className="card card-pad">
          <h2 className="section-title mb-3 text-base text-slate-900">Chi tiết tiền tổng</h2>
          <Breakdown b={totals} />
        </div>
      </section>

      {/* Day list */}
      <section className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-4">
          <ClipboardList size={17} className="text-brand-600" />
          <h2 className="section-title text-lg text-slate-900">Các ngày làm việc</h2>
          <span className="badge badge-brand ml-auto">{dayGroups.length} ngày</span>
        </div>

        {loading ? (
          <LoadingState label="Đang tải nhật ký công việc..." />
        ) : dayGroups.length === 0 ? (
          <EmptyState
            title="Chưa có nhật ký nào"
            hint="Dữ liệu sẽ xuất hiện sau khi bạn nhập liệu người dân và lưu vào Excel."
            icon={NotebookPen}
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {dayGroups.map((group) => {
              const isOpen = selectedDate === group.date
              const b = group.breakdown
              return (
                <div key={group.date}>
                  <button
                    type="button"
                    onClick={() => handleDayClick(group.date)}
                    aria-expanded={isOpen}
                    aria-controls={`day-panel-${group.date}`}
                    className="flex w-full flex-wrap items-center gap-x-5 gap-y-2 px-5 py-4 text-left transition hover:bg-brand-50/40"
                  >
                    <span className="flex items-center gap-2 font-semibold text-slate-800">
                      {isOpen ? <ChevronDown size={17} className="text-brand-600" /> : <ChevronRight size={17} className="text-slate-400" />}
                      <CalendarDays size={16} className="text-brand-600" />
                      {dayjs(group.date).format('DD/MM/YYYY')}
                    </span>
                    <span className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                      <span className="text-brand-700">App15: <strong>{b.app15}</strong></span>
                      <span className="text-sky-700">VPE: <strong>{b.vpe}</strong></span>
                      <span className="text-violet-700">App10: <strong>{b.app10}</strong></span>
                      <span className="text-amber-700">Quà: <strong>{b.gifts}</strong></span>
                      <span className="inline-flex items-center gap-1.5 text-money-700">
                        <Wallet size={15} /> Tổng: <strong>{formatMoney(b.total)}đ</strong>
                      </span>
                    </span>
                  </button>

                  {isOpen && (
                    <div id={`day-panel-${group.date}`} className="space-y-4 border-t border-brand-100 bg-slate-50/60 px-5 py-5">
                      {/* Breakdown for this day */}
                      <Breakdown b={b} compact />

                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          onClick={() => resetDay(group.date)}
                          disabled={resetting}
                          className="btn btn-danger !px-3 !py-1.5 !text-xs"
                          title="Xóa toàn bộ dữ liệu của ngày này để nhập lại từ đầu"
                        >
                          {resetting ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
                          {resetting ? 'Đang reset...' : 'Reset ngày này'}
                        </button>
                      </div>

                      <div className="grid gap-5 xl:grid-cols-2">
                        {/* Citizens */}
                        <div>
                          <div className="mb-3 flex items-center justify-between">
                            <h3 className="section-title text-base text-slate-900">Người dân trong ngày</h3>
                            <span className="badge badge-brand"><Users size={13} /> {group.citizens.length} người</span>
                          </div>
                          {group.locations.size > 0 ? (
                            <p className="mb-3 inline-flex items-center gap-1.5 text-xs text-slate-500">
                              <MapPin size={13} /> {[...group.locations].join(', ')}
                            </p>
                          ) : null}
                          <div className="table-wrap max-h-80">
                            <table className="table">
                              <thead>
                                <tr>
                                  <th>Họ tên</th>
                                  <th className="num">A15</th>
                                  <th className="num">VPE</th>
                                  <th className="num">A10</th>
                                  <th className="num">Quà</th>
                                  <th>Người phối hợp</th>
                                </tr>
                              </thead>
                              <tbody>
                                {group.citizens.map((c, idx) => {
                                  const cb = calculateBreakdown(c)
                                  return (
                                    <tr key={c._id || idx}>
                                      <td className="font-semibold text-slate-800">{c.fullName}</td>
                                      <td className="num text-brand-700">{cb.app15 || '—'}</td>
                                      <td className="num text-sky-700">{cb.vpe || '—'}</td>
                                      <td className="num text-violet-700">{cb.app10 || '—'}</td>
                                      <td className="num text-amber-700">{cb.gifts || '—'}</td>
                                      <td className="text-slate-600">{c.partnerName || '—'}</td>
                                    </tr>
                                  )
                                })}
                              </tbody>
                              <tfoot>
                                <tr>
                                  <td>Tổng</td>
                                  <td className="num">{b.app15}</td>
                                  <td className="num">{b.vpe}</td>
                                  <td className="num">{b.app10}</td>
                                  <td className="num">{b.gifts}</td>
                                  <td></td>
                                </tr>
                              </tfoot>
                            </table>
                          </div>
                        </div>

                        {/* Excel sheet */}
                        <div>
                          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                            <h3 className="section-title text-base text-slate-900">
                              <span className="inline-flex items-center gap-2"><FileSpreadsheet size={17} className="text-money-600" /> Excel ngày {dayjs(group.date).format('DD/MM/YYYY')}</span>
                            </h3>
                            {sheetData?.downloadUrl ? (
                              <button onClick={handleDownload} className="btn btn-money !px-3 !py-1.5 !text-xs">
                                <Download size={13} /> Tải Excel
                              </button>
                            ) : null}
                          </div>
                          {sheetData?.sourceName ? (
                            <p className="mb-2 text-xs text-slate-500">Nguồn: {sheetData.sourceName}</p>
                          ) : null}

                          {sheetLoading ? (
                            <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
                              <Loader2 size={17} className="animate-spin" /> Đang tải sheet Excel...
                            </div>
                          ) : sheetError ? (
                            <ErrorState
                              message={sheetError}
                              onRetry={selectedDate ? () => loadSheet(selectedDate, selectedSourceId) : null}
                            />
                          ) : sheetData ? (
                            <div className="table-wrap max-h-80">
                              <table className="table !text-xs">
                                <tbody>
                                  {sheetData.rows.map((row) => (
                                    <tr key={row.rowNumber}>
                                      {row.cells.map((cell, idx) => (
                                        <td key={idx} className={row.rowNumber <= 3 ? 'whitespace-pre-line font-semibold text-slate-600' : ''}>
                                          {cell || ''}
                                        </td>
                                      ))}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
