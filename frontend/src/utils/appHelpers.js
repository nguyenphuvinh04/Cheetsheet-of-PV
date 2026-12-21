export const appColumns = [
  'MB',
  'MSB',
  'MBV',
  'LP',
  'VP',
  'TP',
  'VIB',
  'TE',
  'PV',
  'VIKKI',
  'SHB',
  'VCB',
  'BA',
  'EX',
  'VNEID',
]

// App 15 (15,000đ): MB, MSB, MBV, LP (B..E), TP, VIB, TE, PV (G..J)
const highRateApps = ['MB', 'MSB', 'MBV', 'LP', 'TP', 'VIB', 'TE', 'PV']
// VPE (30,000đ): column F — special double rate
const vpeApps = ['VP']
// App 10 (10,000đ): VIKKI, SHB, VCB, BA, EX (columns K..O)
const lowRateApps = ['VIKKI', 'SHB', 'VCB', 'BA', 'EX']
// VNEID is free

export const GIFT_PRICE = 15000 // 15,000đ per gift portion — TRỪ vào thu nhập (quà là chi phí)
export const VPE_PRICE = 30000 // VPE (column F) = 30,000đ

export function countAppTurns(appUsage = {}) {
  // Don't count VNEID as a paid app turn
  return appColumns.reduce((sum, key) => {
    if (key === 'VNEID') return sum
    return appUsage[key] ? sum + 1 : sum
  }, 0)
}

export function countGifts(citizen = {}) {
  const text = String(citizen.giftNotes || citizen.notes || '')
  if (!text.trim()) return 0
  const matches = text.match(/BH[ĐD]|BHX|qu[àa]/giu)
  return matches ? matches.length : 0
}

/**
 * Full income breakdown for one citizen (or an array of citizens).
 * Returns counts and money for app 15, app 10, gifts, and grand total.
 * Gifts are a COST: total = app money − gift money.
 */
export function calculateBreakdown(citizens = []) {
  const list = Array.isArray(citizens) ? citizens : [citizens]

  let app15 = 0
  let vpe = 0
  let app10 = 0
  let gifts = 0

  for (const c of list) {
    const usage = c.appUsage || {}
    app15 += highRateApps.reduce((sum, key) => sum + (usage[key] ? 1 : 0), 0)
    vpe += vpeApps.reduce((sum, key) => sum + (usage[key] ? 1 : 0), 0)
    app10 += lowRateApps.reduce((sum, key) => sum + (usage[key] ? 1 : 0), 0)
    gifts += countGifts(c)
  }

  const moneyApp15 = app15 * 15000
  const moneyVpe = vpe * VPE_PRICE
  const moneyApp10 = app10 * 10000
  const moneyGifts = gifts * GIFT_PRICE

  return {
    app15,
    vpe,
    app10,
    gifts,
    moneyApp15,
    moneyVpe,
    moneyApp10,
    moneyGifts,
    total: moneyApp15 + moneyVpe + moneyApp10 - moneyGifts,
  }
}

/** Đơn giá của một app — nguồn duy nhất cho mọi bảng/báo cáo. */
export function getAppRate(key) {
  if (key === 'VP') return VPE_PRICE
  if (lowRateApps.includes(key)) return 10000
  if (key === 'VNEID') return 0
  return 15000
}

export const formatMoney = (value) => (Number(value) || 0).toLocaleString('vi-VN')
