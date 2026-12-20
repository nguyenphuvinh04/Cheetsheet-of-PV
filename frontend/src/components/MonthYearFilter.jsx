import dayjs from 'dayjs'
import { CalendarRange, RotateCcw } from 'lucide-react'

const months = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'))

export default function MonthYearFilter({ month, year, onChange }) {
  const now = dayjs()
  const years = Array.from(
    { length: 5 },
    (_, i) => String(now.year() - 2 + i),
  )
  if (!years.includes(year)) years.push(year)
  years.sort()

  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="w-32">
        <span className="field-label">Tháng</span>
        <select
          className="field"
          value={month}
          onChange={(e) => onChange({ month: e.target.value, year })}
          aria-label="Chọn tháng"
        >
          {months.map((m) => <option key={m} value={m}>Tháng {m}</option>)}
        </select>
      </label>
      <label className="w-36">
        <span className="field-label">Năm</span>
        <select
          className="field"
          value={year}
          onChange={(e) => onChange({ month, year: e.target.value })}
          aria-label="Chọn năm"
        >
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      </label>
      <button
        type="button"
        onClick={() => onChange({ month: now.format('MM'), year: now.format('YYYY') })}
        className="btn btn-outline mb-0 !py-2 !text-xs"
        title="Về tháng hiện tại"
      >
        <RotateCcw size={13} /> Tháng này
      </button>
      <span className="mb-1 ml-auto inline-flex items-center gap-1.5 text-xs text-slate-400">
        <CalendarRange size={14} /> {month}/{year}
      </span>
    </div>
  )
}
