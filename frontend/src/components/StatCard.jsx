const toneStyles = {
  brand: 'bg-brand-50 text-brand-600',
  money: 'bg-money-50 text-money-600',
  amber: 'bg-amber-50 text-amber-600',
  violet: 'bg-violet-50 text-violet-600',
  rose: 'bg-rose-50 text-rose-600',
}

export default function StatCard({ title, value, hint, icon: Icon, tone = 'brand' }) {
  const longValue = String(value).length > 7
  return (
    <div className="card card-pad card-hover">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-slate-500">{title}</p>
          <p className={`page-title mt-2 leading-none text-slate-900 tabular-nums ${longValue ? 'text-[20px]' : 'text-[26px]'}`}>
            {value}
          </p>
        </div>
        {Icon ? (
          <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${toneStyles[tone] || toneStyles.brand}`}>
            <Icon size={19} strokeWidth={2} />
          </span>
        ) : null}
      </div>
      {hint ? <p className="mt-3 text-xs text-slate-400">{hint}</p> : null}
    </div>
  )
}
