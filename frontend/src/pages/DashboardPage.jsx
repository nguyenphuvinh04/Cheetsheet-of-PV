import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import {
  CalendarDays, MapPin, Users, Layers3, Wallet, Sparkles,
  ArrowUpRight, ClipboardList,
} from 'lucide-react'
import api, { getErrorMessage } from '../lib/api'
import StatCard from '../components/StatCard'
import PageHeader from '../components/PageHeader'
import MonthYearFilter from '../components/MonthYearFilter'
import { LoadingState, ErrorState } from '../components/AsyncState'
import { countAppTurns, calculateBreakdown, formatMoney } from '../utils/appHelpers'
import { groupCitizensByDay } from '../utils/workData'
import { useExcelSource } from '../hooks/useExcelSource'

export default function DashboardPage() {
  const [month, setMonth] = useState(dayjs().format('MM'))
  const [year, setYear] = useState(dayjs().format('YYYY'))
  const [citizens, setCitizens] = useState([])
  const [loading, setLoading] = useState(true)
  const [errorText, setErrorText] = useState('')
  const navigate = useNavigate()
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
      setErrorText(getErrorMessage(error, 'Không thể tải dữ liệu dashboard.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [month, year, selectedId])

  const dayGroups = useMemo(() => groupCitizensByDay(citizens), [citizens])

  const stats = useMemo(() => {
    const locationSet = new Set(citizens.map((item) => item.location).filter(Boolean))
    const turns = citizens.reduce((sum, item) => sum + countAppTurns(item.appUsage), 0)
    const overall = calculateBreakdown(citizens)
    return {
      totalWorkDays: dayGroups.length,
      totalLocations: locationSet.size,
      totalCitizens: citizens.length,
      totalAppTurns: turns,
      totalIncome: overall.total,
    }
  }, [citizens, dayGroups])

  const openDay = (date) => navigate(`/worklogs?date=${date}`)

  return (
    <div className="space-y-6">

      <PageHeader
        eyebrow={`Tổng quan tháng ${month}/${year}`}
        icon={Sparkles}
        title="Dashboard"
        description="Tổng quan công việc, lượt hỗ trợ và tình hình cập nhật dữ liệu của bạn."
        meta={(
          <div className="rounded-xl border border-money-200 bg-money-50/60 px-4 py-2.5 text-right">
            <p className="text-[11px] text-money-700">Thu nhập tháng này</p>
            <p className="page-title mt-0.5 text-xl text-money-700">{formatMoney(stats.totalIncome)}đ</p>
          </div>
        )}
      />

      {/* Filter */}
      <section className="card card-pad">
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
        <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-400 no-print">
          <ClipboardList size={13} /> {dayGroups.length} ngày làm việc trong tháng
          {selectedSource ? ` · ${selectedSource.originalName}` : ''}
        </p>
      </section>

      {errorText ? <ErrorState message={errorText} onRetry={load} /> : null}

      {loading ? (
        <LoadingState label="Đang tổng hợp dữ liệu tháng này..." />
      ) : !errorText ? (
        <>
      {/* Stats */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard title="Ngày làm việc" value={stats.totalWorkDays} icon={CalendarDays} tone="brand" hint="Số ngày đã ghi nhận" />
        <StatCard title="Địa điểm" value={stats.totalLocations} icon={MapPin} tone="violet" hint="Xã / ấp đã hỗ trợ" />
        <StatCard title="Người dân" value={stats.totalCitizens} icon={Users} tone="amber" hint="Hồ sơ đã nhập" />
        <StatCard title="Lượt app" value={stats.totalAppTurns} icon={Layers3} tone="brand" hint="Tổng lượt dịch vụ" />
        <StatCard title="Thu nhập tháng này" value={formatMoney(stats.totalIncome)} icon={Wallet} tone="money" hint="App 15/10 + VPE − quà" />
      </section>

      {/* Lists */}
      <section className="grid gap-4 lg:grid-cols-2">
        <article className="card card-pad">
          <div className="flex items-center justify-between">
            <h2 className="section-title text-lg text-slate-900">Lịch công việc gần đây</h2>
            <span className="badge badge-brand">Mới nhất</span>
          </div>
          <div className="mt-4 space-y-2">
            {dayGroups.length === 0 ? (
              <p className="empty">Chưa có ngày làm việc nào trong tháng này.</p>
            ) : dayGroups.slice(0, 8).map((group) => (
              <button
                key={group.date}
                type="button"
                onClick={() => openDay(group.date)}
                title="Xem chi tiết trong Nhật ký công việc"
                className="flex w-full items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-left transition hover:border-brand-200 hover:bg-brand-50/40"
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white text-brand-600 shadow-sm">
                  <CalendarDays size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-800">
                    {dayjs(group.date).format('DD/MM/YYYY')}
                    <span className="mx-2 text-slate-300">•</span>
                    <span className="text-brand-700">
                      {group.locations.size ? [...group.locations].join(', ') : 'Chưa có địa điểm'}
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {group.citizens.length} người · {group.breakdown.app15} app 15 · {group.breakdown.vpe} VPE · {group.breakdown.app10} app 10 · {formatMoney(group.breakdown.total)}đ
                  </p>
                </div>
                <ArrowUpRight size={15} className="mt-1 shrink-0 text-slate-300" />
              </button>
            ))}
          </div>
        </article>

        <article className="card card-pad">
          <div className="flex items-center justify-between">
            <h2 className="section-title text-lg text-slate-900">Người dân mới nhất</h2>
            <span className="badge badge-brand">{citizens.length} hồ sơ</span>
          </div>
          <div className="table-wrap mt-4">
            <table className="table">
              <thead>
                <tr>
                  <th>Họ tên</th>
                  <th>Ngày</th>
                  <th>Quà tặng</th>
                </tr>
              </thead>
              <tbody>
                {citizens.length === 0 ? (
                  <tr><td colSpan={3} className="empty">Chưa có dữ liệu.</td></tr>
                ) : citizens.slice(0, 10).map((item) => (
                  <tr key={item._id}>
                    <td className="font-semibold text-slate-800">{item.fullName}</td>
                    <td className="text-slate-500">{dayjs(item.workDate).format('DD/MM/YYYY')}</td>
                    <td className="max-w-[180px] truncate text-slate-500">{item.giftNotes || item.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      </section>
        </>
      ) : null}
    </div>
  )
}
