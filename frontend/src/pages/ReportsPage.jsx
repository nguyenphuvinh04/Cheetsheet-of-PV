import { useEffect, useMemo, useState } from 'react'
import dayjs from 'dayjs'
import {
  BarChart, Bar, CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell,
} from 'recharts'
import { ChartColumn, Layers3, Users, Wallet, Gift, CalendarDays } from 'lucide-react'
import api, { getErrorMessage } from '../lib/api'
import StatCard from '../components/StatCard'
import PageHeader from '../components/PageHeader'
import MonthYearFilter from '../components/MonthYearFilter'
import { LoadingState, ErrorState, EmptyState } from '../components/AsyncState'
import { appColumns, calculateBreakdown, formatMoney, getAppRate } from '../utils/appHelpers'
import { countWorkDays } from '../utils/workData'
import { useExcelSource } from '../hooks/useExcelSource'

const C = {
  brand: '#4f46e5',
  money: '#0f766e',
  slate: '#94a3b8',
  grid: '#e6eaf0',
}

const tooltipStyle = {
  borderRadius: 12,
  border: `1px solid ${C.grid}`,
  boxShadow: '0 12px 30px -12px rgba(15,23,42,.2)',
  fontSize: 12,
}

// Một accent, các sắc thái xám dần — xếp theo lượt sử dụng giảm dần.
const barColors = [
  '#4f46e5', '#6366f1', '#818cf8', '#a5b4fc', '#c7d2fe',
  '#dbe0f5', '#e2e8f0', '#e9edf3', '#eef1f6', '#f1f5f9',
  '#e6eaf0', '#d7dce5', '#cbd5e1',
]

export default function ReportsPage() {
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
      setErrorText(getErrorMessage(error, 'Không thể tải báo cáo.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [month, year, selectedId])

  const overall = useMemo(() => ({
    ...calculateBreakdown(citizens),
    workDays: countWorkDays(citizens),
  }), [citizens])

  // Only apps actually used this month, sorted by usage (desc)
  const appData = useMemo(() => appColumns
    .map((key) => ({
      app: key,
      turns: citizens.reduce((sum, row) => (row.appUsage?.[key] ? sum + 1 : sum), 0),
    }))
    .filter((d) => d.turns > 0)
    .sort((a, b) => b.turns - a.turns), [citizens])

  const totalTurns = appData.reduce((s, d) => s + d.turns, 0)

  // Summary table: per-app rate + money + share (rate comes from appHelpers)
  const appSummary = useMemo(() => {
    const rows = appData.map((d) => {
      const rate = getAppRate(d.app)
      return { ...d, rate, money: d.turns * rate }
    })
    const sumTurns = rows.reduce((s, r) => s + r.turns, 0)
    const sumMoney = rows.reduce((s, r) => s + r.money, 0)
    return { rows, sumTurns, sumMoney }
  }, [appData])

  return (
    <section className="space-y-5">

      <PageHeader
        eyebrow={`Tháng ${month}/${year}`}
        icon={ChartColumn}
        title="Báo cáo theo tháng"
        description="Tổng hợp các app đã làm trong tháng và thu nhập sau khi trừ quà."
        meta={<span className="badge badge-brand">{totalTurns} lượt app</span>}
      />

      {/* Filters */}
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
        <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-400">
          <Layers3 size={13} /> {totalTurns} lượt app trong tháng
          {selectedSource ? ` · ${selectedSource.originalName}` : ''}
        </p>
      </div>

      {errorText ? <ErrorState message={errorText} onRetry={load} /> : null}
      {loading ? <LoadingState label="Đang tổng hợp báo cáo..." /> : null}

      {!loading && !errorText && (
        <>
      {/* Stat cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard title="Ngày làm việc" value={overall.workDays} icon={CalendarDays} tone="brand" hint="ngày có hồ sơ" />
        <StatCard title="Người dân" value={citizens.length} icon={Users} tone="violet" hint="hồ sơ đã hỗ trợ" />
        <StatCard title="Lượt app" value={totalTurns} icon={Layers3} tone="brand" hint="tổng lượt dịch vụ" />
        <StatCard title="Số quà (trừ)" value={overall.gifts} icon={Gift} tone="amber" hint={`−${formatMoney(overall.moneyGifts)}đ`} />
        <StatCard
          title="Thu nhập"
          value={`${formatMoney(overall.total)}đ`}
          icon={Wallet}
          tone="money"
          hint="đã trừ quà"
        />
      </div>

      {/* Apps used this month — chart + summary table */}
      <div className="card card-pad">
        <h2 className="section-title text-lg text-slate-900">App đã làm trong tháng</h2>
        {appData.length === 0 ? (
          <EmptyState
            title="Chưa có app nào được dùng trong tháng này"
            hint="Nhập dữ liệu người dân hoặc chọn tháng khác để xem báo cáo."
            icon={ChartColumn}
          />
        ) : (
          <>
            <div className="mt-4 h-72 w-full">
              <ResponsiveContainer>
                <BarChart data={appData} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="4 4" stroke={C.grid} horizontal={false} />
                  <XAxis type="number" tick={{ fill: C.slate, fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <YAxis type="category" dataKey="app" tick={{ fill: '#475569', fontSize: 12 }} axisLine={false} tickLine={false} width={56} />
                  <Tooltip
                    cursor={{ fill: 'rgba(99,102,241,0.06)' }}
                    contentStyle={tooltipStyle}
                    formatter={(value) => [`${value} lượt`, 'Số lượt']}
                  />
                  <Bar dataKey="turns" radius={[0, 8, 8, 0]} maxBarSize={26}>
                    {appData.map((entry, index) => <Cell key={entry.app} fill={barColors[index % barColors.length]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* Per-app summary table */}
            <div className="mt-5 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3">App</th>
                    <th className="py-2 pr-3 text-right">Đơn giá</th>
                    <th className="py-2 pr-3 text-right">Số lượt</th>
                    <th className="py-2 pr-3 text-right">Thành tiền</th>
                    <th className="py-2 text-right">Tỷ trọng</th>
                  </tr>
                </thead>
                <tbody>
                  {appSummary.rows.map((r) => (
                    <tr key={r.app} className="border-b border-slate-100 last:border-0">
                      <td className="py-2 pr-3 font-semibold text-slate-800">{r.app}</td>
                      <td className="py-2 pr-3 text-right text-slate-500">{r.rate ? `${formatMoney(r.rate)}đ` : 'Miễn phí'}</td>
                      <td className="py-2 pr-3 text-right font-semibold text-brand-700">{r.turns}</td>
                      <td className="py-2 pr-3 text-right text-slate-700">{r.money ? `${formatMoney(r.money)}đ` : '—'}</td>
                      <td className="py-2 text-right text-slate-500">
                        {appSummary.sumTurns ? `${Math.round((r.turns / appSummary.sumTurns) * 100)}%` : '0%'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-200 font-semibold text-slate-800">
                    <td className="py-2.5 pr-3">Tổng cộng</td>
                    <td className="py-2.5 pr-3" />
                    <td className="py-2.5 pr-3 text-right text-brand-700">{appSummary.sumTurns}</td>
                    <td className="py-2.5 pr-3 text-right text-money-700">{formatMoney(appSummary.sumMoney)}đ</td>
                    <td className="py-2.5 text-right">100%</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </div>
        </>
      )}
    </section>
  )
}
