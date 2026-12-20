import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import {
  LayoutDashboard, FileSpreadsheet, NotebookPen, Users, Calendar,
  Bot, ChartColumn, Settings, ShieldCheck, Menu, X,
} from 'lucide-react'

const navGroups = [
  {
    label: 'Tổng quan',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/worklogs', label: 'Nhật ký công việc', icon: NotebookPen },
      { to: '/ai-input', label: 'Nhập liệu AI', icon: Bot },
    ],
  },
  {
    label: 'Dữ liệu',
    items: [
      { to: '/citizens', label: 'Danh sách người dân', icon: Users },
      { to: '/calendar', label: 'Lịch làm việc', icon: Calendar },
      { to: '/excel', label: 'Quản lý Excel', icon: FileSpreadsheet },
      { to: '/reports', label: 'Báo cáo tháng', icon: ChartColumn },
      { to: '/settings', label: 'Cài đặt', icon: Settings },
    ],
  },
]

const navItems = navGroups.flatMap((group) => group.items)

function Logo({ onClick }) {
  return (
    <Link
      to="/"
      onClick={onClick}
      className="group flex items-center gap-3 rounded-xl p-1 transition hover:bg-slate-50"
    >
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-ink-900 text-white transition group-hover:bg-brand-700">
        <FileSpreadsheet size={19} strokeWidth={1.9} />
      </span>
      <span className="min-w-0">
        <span className="page-title block whitespace-nowrap text-[15px] leading-tight text-slate-900">
          CheckSheet <span className="text-brand-600">of PV</span>
        </span>
        <span className="block truncate text-[10px] tracking-wide text-slate-400">Quản lý dịch vụ số</span>
      </span>
    </Link>
  )
}

function NavList({ onNavigate }) {
  return (
    <div className="space-y-5">
      {navGroups.map((group) => (
        <div key={group.label}>
          <p className="eyebrow mb-2 px-3">{group.label}</p>
          <nav className="space-y-0.5" aria-label={group.label}>
            {group.items.map((item) => {
              const Icon = item.icon
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  onClick={onNavigate}
                  className={({ isActive }) => `nav-link !py-2.5 ${isActive ? 'active' : ''}`}
                >
                  <Icon size={17} strokeWidth={1.8} />
                  <span className="flex-1">{item.label}</span>
                </NavLink>
              )
            })}
          </nav>
        </div>
      ))}
    </div>
  )
}

export default function AppShell() {
  const { pathname } = useLocation()
  const current = navItems.find((item) => item.to === pathname)
  const [menuOpen, setMenuOpen] = useState(false)
  const closeRef = useRef(null)
  const menuRef = useRef(null)

  useEffect(() => {
    document.title = current
      ? `${current.label} · CheckSheet of PV`
      : 'CheckSheet of PV'
  }, [current])

  useEffect(() => {
    if (!menuOpen) return undefined
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKeyDown)
    closeRef.current?.focus()
    return () => {
      document.body.style.overflow = ''
      window.removeEventListener('keydown', onKeyDown)
      menuRef.current?.focus()
    }
  }, [menuOpen])

  return (
    <div className="min-h-screen">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-lg focus:bg-ink-900 focus:px-4 focus:py-2 focus:text-sm focus:text-white"
      >
        Chuyển đến nội dung chính
      </a>

      <div className="mx-auto grid max-w-[1480px] grid-cols-1 lg:grid-cols-[250px_1fr]">

        {/* Sidebar — desktop */}
        <aside className="sticky top-0 hidden h-screen flex-col border-r border-line bg-white lg:flex">
          <div className="flex h-full flex-col overflow-y-auto p-5">
            <div className="px-1"><Logo /></div>
            <div className="mt-8 flex-1"><NavList /></div>
            <div className="flex items-center gap-2 border-t border-line px-2 pt-4 text-[11px] text-slate-400">
              <ShieldCheck size={13} /> Dữ liệu được sao lưu tự động
            </div>
          </div>
        </aside>

        {/* Header + drawer — mobile */}
        <div className="sticky top-0 z-30 flex items-center gap-3 border-b border-line bg-white/95 px-4 py-3 backdrop-blur lg:hidden">
          <button
            ref={menuRef}
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Mở menu điều hướng"
            aria-expanded={menuOpen}
            className="grid h-9 w-9 place-items-center rounded-lg border border-line text-slate-600 transition hover:bg-slate-50"
          >
            <Menu size={18} />
          </button>
          <div className="min-w-0 flex-1"><Logo /></div>
          <span className="hidden text-[11px] text-slate-400 sm:block">{current?.label}</span>
        </div>

        {menuOpen ? (
          <>
            <button
              type="button"
              aria-label="Đóng menu"
              onClick={() => setMenuOpen(false)}
              className="overlay cursor-default lg:hidden"
            />
            <aside className="drawer p-5 lg:hidden" aria-label="Menu điều hướng">
              <div className="flex items-center justify-between">
                <Logo onClick={() => setMenuOpen(false)} />
                <button
                  ref={closeRef}
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  aria-label="Đóng menu"
                  className="grid h-9 w-9 place-items-center rounded-lg border border-line text-slate-500 transition hover:bg-slate-50"
                >
                  <X size={17} />
                </button>
              </div>
              <div className="mt-8"><NavList onNavigate={() => setMenuOpen(false)} /></div>
            </aside>
          </>
        ) : null}

        <main id="main-content" tabIndex={-1} className="min-w-0 p-4 md:p-7 lg:p-9">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
