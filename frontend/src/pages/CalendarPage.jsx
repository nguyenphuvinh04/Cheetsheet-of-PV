import { useEffect, useMemo, useState } from 'react'
import dayjs from 'dayjs'
import { useNavigate } from 'react-router-dom'
import {
  CalendarDays, Users, Layers3, Wallet, TrendingUp, ChevronRight,
  Gift, Info,
} from 'lucide-react'
import api, { getErrorMessage } from '../lib/api'
import StatCard from '../components/StatCard'
import PageHeader from '../components/PageHeader'
import MonthYearFilter from '../components/MonthYearFilter'
import { LoadingState, ErrorState } from '../components/AsyncState'
import { calculateBreakdown, formatMoney, GIFT_PRICE } from '../utils/appHelpers'
import { countWorkDays, groupCitizensByDay } from '../utils/workData'
import { useExcelSource } from '../hooks/useExcelSource'

export default function CalendarPage() {
  const navigate = useNavigate()
  const [month, setMonth] = useState(dayjs().format('MM'))
  const [year, setYear] = useState(dayjs().format('YYYY'))
  const [citizens, setCitizens] = useState([])
  const [loading, setLoading] = useState(true)
  const [errorText, setErrorText] = useState('')
  const { sources, selectedId, selectedSource, select } = useExcelSource()

  const load = async () => {
    if (!selectedId) {
      setCitizens([])
      setLoading(false)
      return
    }
    setLoading(true)
    setErrorText('')
    setCitizens([])
    try {
      const res = await api.get('/citizens', {
        params: { month, year, excelSourceId: selectedId },
      })
      setCitizens(res.data.items || [])
    } catch (error) {
      setErrorText(getErrorMessage(error, 'Không thể tải dữ liệu lịch làm việc.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [month, year, selectedId])

  const dayRows = useMemo(() => groupCitizensByDay(citizens, 'asc'), [citizens])

  const monthTotals = useMemo(() => ({
    totalDays: countWorkDays(citizens),
    totalCitizens: citizens.length,
    ...calculateBreakdown(citizens),
  }), [citizens])

  const openDay = (date) => navigate(`/worklogs?date=${date}`)

  return (
    <section className="space-y-5">

      <PageHeader
        eyebrow={`Tháng ${month}/${year}`}
        icon={CalendarDays}
        title="Lịch làm việc"
        description="Tổng hợp theo ngày — bấm vào một ngày để xem chi tiết trong Nhật ký công việc."
        meta={<span className="badge badge-money">{monthTotals.totalDays} ngày làm việc</span>}
      />

      <div className="card card-pad">
        <MonthYearFilter
          month={month}
          year={year}
          onChange={({ month: m, year: y }) => { setMonth(m); setYear(y) }}
        />
        <label className="mt-3 block max-w-md">
          <span className="field-label">File Excel đang xem</span>
          <select value={selectedId} onChange={(e) => select(e.target.value)} className="field">
            {sources.length === 0 ? <option value="">Chưa có file Excel</option> : null}
            {sources.map((src) => (
              <option key={src._id} value={src._id}>{src.originalName} ({src.month}/{src.year})</option>
            ))}
          </select>
        </label>
        <p className="mt-3 text-xs text-slate-400">
          {monthTotals.totalDays} ngày làm việc trong tháng
          {selectedSource ? ` · ${selectedSource.originalName}` : ''}
        </p>
      </div>

      {errorText ? <ErrorState message={errorText} onRetry={load} /> : null}
      {loading ? <LoadingState label="Đang tải lịch làm việc..." /> : null}

      {/* Pricing note */}
      <div className="card card-pad">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Info size={16} className="text-brand-600" /> Cách tính tiền
        </p>
        <p className="mt-2 border-t border-line pt-2 text-xs text-slate-500">
          App 15 (15.000đ) · VPE (30.000đ) · App 10 (10.000đ) · Quà (−{formatMoney(GIFT_PRICE)}đ/phần) · VNeID miễn phí
        </p>
      </div>

      {!loading && !errorText && (
        <>
      {/* Summary cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard title="Ngày làm việc" value={monthTotals.totalDays} icon={CalendarDays} tone="brand" hint={`ngày trong tháng ${month}`} />
        <StatCard title="Người dân" value={monthTotals.totalCitizens} icon={Users} tone="amber" hint="hồ sơ đã hỗ trợ" />
        <StatCard
          title="Lượt app"
          value={monthTotals.app15 + monthTotals.vpe + monthTotals.app10}
          icon={Layers3}
          tone="violet"
          hint={`${monthTotals.app15} app15 + ${monthTotals.vpe} VPE + ${monthTotals.app10} app10`}
        />
        <StatCard
          title="Tổng thu nhập"
          value={`${formatMoney(monthTotals.total)}đ`}
          icon={Wallet}
          tone="money"
          hint={`đã trừ quà ${formatMoney(monthTotals.moneyGifts)}đ`}
        />
      </section>

      {/* Daily table */}
      <div className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-4">
          <TrendingUp size={17} className="text-brand-600" />
          <h2 className="section-title text-lg text-slate-900">Chi tiết theo ngày</h2>
          <span className="badge badge-brand ml-auto">Bấm vào ngày để xem chi tiết →</span>
        </div>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Ngày</th>
                <th>Địa điểm</th>
                <th className="num">Số người</th>
                <th className="num">App 15</th>
                <th className="num">VPE</th>
                <th className="num">App 10</th>
                <th className="num">Quà</th>
                <th className="num">Thu nhập</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {dayRows.length === 0 ? (
                <tr><td colSpan={9} className="empty">Chưa có dữ liệu cho tháng này.</td></tr>
              ) : dayRows.map((row) => (
                <tr
                  key={row.date}
                  onClick={() => openDay(row.date)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      openDay(row.date)
                    }
                  }}
                  tabIndex={0}
                  role="button"
                  aria-label={`Xem chi tiết ngày ${dayjs(row.date).format('DD/MM/YYYY')}`}
                  className="cursor-pointer transition hover:bg-brand-50/60"
                  title="Xem chi tiết trong Nhật ký công việc"
                >
                  <td className="font-semibold text-brand-700">{dayjs(row.date).format('DD/MM/YYYY')}</td>
                  <td className="text-slate-600">{[...row.locations].join(', ') || '—'}</td>
                  <td className="num">{row.citizens.length}</td>
                  <td className="num text-slate-700">{row.breakdown.app15}</td>
                  <td className="num text-slate-700">{row.breakdown.vpe}</td>
                  <td className="num text-slate-700">{row.breakdown.app10}</td>
                  <td className="num text-slate-500">{row.breakdown.gifts}</td>
                  <td className="num font-semibold text-money-700">{formatMoney(row.breakdown.total)}đ</td>
                  <td className="num"><ChevronRight size={16} className="text-slate-400" /></td>
                </tr>
              ))}
            </tbody>
            {dayRows.length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={2}>TỔNG THÁNG {month}/{year}</td>
                  <td className="num">{monthTotals.totalCitizens}</td>
                  <td className="num">{monthTotals.app15}</td>
                  <td className="num">{monthTotals.vpe}</td>
                  <td className="num">{monthTotals.app10}</td>
                  <td className="num">{monthTotals.gifts}</td>
                  <td className="num text-money-700">{formatMoney(monthTotals.total)}đ</td>
                  <td></td>
                </tr>
                <tr className="!bg-brand-50/50 !text-slate-600">
                  <td colSpan={9}>
                    <span className="badge badge-brand mr-2">{monthTotals.totalDays}</span>
                    ngày làm việc · Trung bình/ngày: {formatMoney(monthTotals.totalDays > 0 ? Math.round(monthTotals.total / monthTotals.totalDays) : 0)}đ
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
        </>
      )}
    </section>
  )
}
