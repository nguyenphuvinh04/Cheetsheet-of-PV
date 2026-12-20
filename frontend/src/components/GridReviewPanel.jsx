import { useEffect, useMemo, useState } from 'react'
import { Grid3x3, Minus, Plus, ScanLine } from 'lucide-react'
import { apiBase } from '../lib/api'

/**
 * Shows the exact grid image the AI read, beside the editable table.
 *
 * Why this exists: the model is not 100% accurate on handwriting, and no
 * amount of prompt tuning changes that. What removes the pain is making the
 * comparison cheap — the grid is numbered 1..N in the blue gutter, so table
 * row N and grid row N are the same person, and hovering a table row lights up
 * that band on the image. A wrong cell is then a glance, not a hunt.
 */
export default function GridReviewPanel({ grids, focusRow }) {
  const [tab, setTab] = useState(0)
  const [zoom, setZoom] = useState(1)

  const active = grids[tab] || grids[0] || null

  useEffect(() => {
    if (tab >= grids.length) setTab(0)
  }, [grids.length, tab])

  const layout = useMemo(() => {
    if (!active?.grid) return null
    const { grid } = active
    const columns = Array.isArray(grid.columns) ? grid.columns : []
    const totalW = grid.gutter + columns.reduce((sum, col) => sum + (col.width || grid.cellW), 0)
    const totalH = grid.headerH + (grid.rowCount || 0) * grid.cellH
    return { totalW, totalH }
  }, [active])

  if (!grids.length || !active?.grid || !layout) return null

  const { grid } = active
  const { totalW, totalH } = layout
  const showBand = Number.isFinite(focusRow) && focusRow >= 1 && focusRow <= (grid.rowCount || 0)

  return (
    <section className="card card-pad">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="section-title flex items-center gap-2 text-lg text-slate-900">
            <Grid3x3 size={17} className="text-brand-600" /> Ảnh lưới đã chuẩn hoá
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Đây chính là ảnh AI đã đọc. Số xanh bên trái = số thứ tự hàng, khớp với cột STT trong bảng.
            Đưa chuột lên một dòng trong bảng để làm nổi hàng tương ứng.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.2).toFixed(2))))}
            className="btn btn-outline !px-2 !py-1"
            title="Thu nhỏ"
          >
            <Minus size={14} />
          </button>
          <span className="w-12 text-center text-xs font-semibold tabular-nums text-slate-600">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3, Number((z + 0.2).toFixed(2))))}
            className="btn btn-outline !px-2 !py-1"
            title="Phóng to"
          >
            <Plus size={14} />
          </button>
        </div>
      </div>

      {grids.length > 1 ? (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {grids.map((item, index) => (
            <button
              key={`${item.fileName}-${index}`}
              type="button"
              onClick={() => setTab(index)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                index === tab ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {item.fileName || `Ảnh ${index + 1}`}
            </button>
          ))}
        </div>
      ) : null}

      <div className="max-h-[560px] overflow-auto rounded-xl border border-line bg-slate-50 p-3">
        <div className="relative w-fit" style={{ width: totalW * zoom }}>
          <img
            src={apiBase + grid.url}
            alt="Ảnh lưới đã chuẩn hoá"
            className="block w-full select-none"
            draggable={false}
          />
          {showBand ? (
            <div
              className="pointer-events-none absolute left-0 w-full rounded-[2px] bg-brand-500/15 ring-2 ring-brand-500"
              style={{
                top: `${((grid.headerH + (focusRow - 1) * grid.cellH) / totalH) * 100}%`,
                height: `${(grid.cellH / totalH) * 100}%`,
              }}
            />
          ) : null}
        </div>
      </div>

      <p className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-400">
        <ScanLine size={12} /> {grid.rowCount} hàng · {grid.columns?.length || 0} cột — ảnh được cắt theo đúng đường kẻ in trên phiếu
      </p>
    </section>
  )
}
