export default function PageHeader({ eyebrow, icon: Icon, title, description, meta, actions }) {
  return (
    <header className="page-header">
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div className="min-w-0 max-w-2xl">
          {eyebrow ? (
            <span className="eyebrow inline-flex items-center gap-1.5">
              {Icon ? <Icon size={12} strokeWidth={2} className="text-brand-600" /> : null}
              {eyebrow}
            </span>
          ) : null}
          <h1 className="page-title mt-2 text-slate-900">{title}</h1>
          {description ? <p className="mt-2 text-[13px] leading-relaxed text-slate-500">{description}</p> : null}
        </div>
        {meta || actions ? (
          <div className="flex flex-wrap items-center gap-3">
            {meta}
            {actions}
          </div>
        ) : null}
      </div>
    </header>
  )
}
