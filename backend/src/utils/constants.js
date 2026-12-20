// Column mapping based on the original Excel template LUONG_THANG_10_MAU_MOI.xlsx
// Row 3 headers: A=TÊN, B=MB, C=MSB, D=MBV, E=LP, F=VPE, G=TP, H=VIB,
//                I=TE, J=PV, K=VK, L=SH, M=VC, N=BA
// Row 1: O=VNeID, P=GHI CHÚ (quà), Q=GHI CHÚ (người phối hợp),
//        R=TỔNG CỘNG, S=THU NHẬP
const APP_COLUMN_MAP = {
  MB: 'B',
  MSB: 'C',
  MBV: 'D',
  LP: 'E',
  VP: 'F',     // file header: VPE
  TP: 'G',
  VIB: 'H',
  TE: 'I',     // new 15k app
  PV: 'J',     // new 15k app
  VIKKI: 'K',  // file header: VK
  SHB: 'L',    // file header: SH
  VCB: 'M',    // file header: VC
  BA: 'N',     // new 10k app
  VNEID: 'O',  // file header: VNeID (row 1)
};

// GHI CHÚ spans P:Q in the current file (merged header P1:Q3).
// P = quà tặng (gifts: BHĐ / BHX / quà), Q = người phối hợp.
// Date of birth & phone are NOT written to Excel — they stay in the DB only.
const NOTES_COLUMN = 'P'; // kept as alias for backward compatibility
const GIFT_COLUMN = 'P';
const PARTNER_COLUMN = 'Q';

// Aliases: input token -> canonical app key
const APP_ALIASES = {
  ETAX: 'VP',
  VPE: 'VP',
  TE: 'TE',
  // Common handwritten shortenings for TE (Techcombank)
  TECH: 'TE',
  TCB: 'TE',
  PV: 'PV',
  VK: 'VIKKI',
  // Handwritten shortenings for Vikki/Vikiki bank
  VIK: 'VIKKI',
  VIKK: 'VIKKI',
  VIKKI: 'VIKKI',
  SH: 'SHB',
  SHB: 'SHB',
  VC: 'VCB',
  VCB: 'VCB',
  BA: 'BA',
  VEID: 'VNEID',
  VNEID: 'VNEID',
};

// Income groups:
//   THU NHẬP = COUNT(B:E)*15000 + COUNT(F)*30000
//              + COUNT(G:J)*15000 + COUNT(K:N)*10000
// App 15 (15,000đ): MB, MSB, MBV, LP (B..E), TP, VIB, TE, PV (G..J)
// VPE (30,000đ): VP → column F (special rate, double)
// App 10 (10,000đ): VIKKI(VK), SHB(SH), VCB(VC), BA → columns K..N
// VNEID (col O) is free, not counted for income.
const HIGH_RATE_APPS = ['MB', 'MSB', 'MBV', 'LP', 'TP', 'VIB', 'TE', 'PV'];
const VPE_APPS = ['VP'];
const VPE_RATE = 30000;
const LOW_RATE_APPS = ['VIKKI', 'SHB', 'VCB', 'BA'];
// VNEID is free, not counted for income

module.exports = {
  APP_COLUMN_MAP,
  APP_KEYS: Object.keys(APP_COLUMN_MAP),
  APP_ALIASES,
  NOTES_COLUMN,
  GIFT_COLUMN,
  PARTNER_COLUMN,
  HIGH_RATE_APPS,
  VPE_APPS,
  VPE_RATE,
  LOW_RATE_APPS,
};
