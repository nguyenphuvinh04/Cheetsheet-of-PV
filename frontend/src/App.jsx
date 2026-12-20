import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import AppShell from './components/AppShell'
import ErrorBoundary from './components/ErrorBoundary'
import ToastProvider from './components/ToastProvider'
import { LoadingState } from './components/AsyncState'

const DashboardPage = lazy(() => import('./pages/DashboardPage'))
const WorkLogsPage = lazy(() => import('./pages/WorkLogsPage'))
const AiInputPage = lazy(() => import('./pages/AiInputPage'))
const CitizensPage = lazy(() => import('./pages/CitizensPage'))
const CalendarPage = lazy(() => import('./pages/CalendarPage'))
const ExcelPage = lazy(() => import('./pages/ExcelPage'))
const ReportsPage = lazy(() => import('./pages/ReportsPage'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))

function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <BrowserRouter>
          <Suspense fallback={<LoadingState label="Đang mở trang..." className="min-h-[60vh]" />}>
            <Routes>
              <Route element={<AppShell />}>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/worklogs" element={<WorkLogsPage />} />
                <Route path="/ai-input" element={<AiInputPage />} />
                <Route path="/citizens" element={<CitizensPage />} />
                <Route path="/calendar" element={<CalendarPage />} />
                <Route path="/excel" element={<ExcelPage />} />
                <Route path="/reports" element={<ReportsPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </Suspense>
        </BrowserRouter>
      </ToastProvider>
    </ErrorBoundary>
  )
}

export default App
