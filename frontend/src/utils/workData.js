import dayjs from 'dayjs'
import { calculateBreakdown } from './appHelpers'

/**
 * Nhóm hồ sơ người dân theo ngày làm việc (local date).
 * Dùng chung cho Dashboard / Nhật ký / Lịch để các trang luôn khớp nhau.
 */
export function groupCitizensByDay(citizens = [], sort = 'desc') {
  const map = new Map()

  for (const citizen of citizens) {
    const date = dayjs(citizen.workDate).format('YYYY-MM-DD')
    if (!map.has(date)) {
      map.set(date, { date, citizens: [], locations: new Set() })
    }
    const group = map.get(date)
    group.citizens.push(citizen)
    if (citizen.location) group.locations.add(citizen.location)
  }

  const rows = [...map.values()].map((group) => ({
    ...group,
    breakdown: calculateBreakdown(group.citizens),
  }))

  return rows.sort((a, b) => (
    sort === 'asc' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)
  ))
}

export const countWorkDays = (citizens = []) => (
  new Set(citizens.filter((c) => c.workDate).map((c) => dayjs(c.workDate).format('YYYY-MM-DD'))).size
)
