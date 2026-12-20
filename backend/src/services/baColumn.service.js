/**
 * Đảm bảo file Excel mẫu có cột BA (App 10.000đ).
 *
 * Layout cũ : A=TÊN, B..M = app, N=VNeID, O/P = GHI CHÚ, Q=TỔNG CỘNG, R=THU NHẬP
 * Layout mới: A=TÊN, B..M = app, N=BA, O=VNeID, P/Q = GHI CHÚ, R=TỔNG CỘNG, S=THU NHẬP
 *
 * Cột BA thuộc nhóm 10.000đ nên mọi công thức COUNT(...) kết thúc ở cột M được
 * mở rộng thành N, còn các tham chiếu cột >= N được dời sang phải 1 cột.
 *
 * Hàm này được gọi tự động trước khi ghi dữ liệu, nên một file mẫu cũ tải lên
 * vẫn nhận được cột BA mà không làm hỏng dữ liệu sẵn có.
 */
const ExcelJS = require('exceljs');

const INSERT_AT = 14; // cột N
const LAST_APP_COL = 13; // cột M (VC) — cột app cuối cùng trước khi chèn

const colToNum = (letters) => {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
};
const numToCol = (n) => {
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};

const cloneStyle = (style) => (style ? JSON.parse(JSON.stringify(style)) : {});

const cellText = (cell) => {
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map((t) => t.text).join('').trim();
    if (v.text) return String(v.text).trim();
  }
  return String(v).trim();
};

function needsBaColumn(ws) {
  const h13 = cellText(ws.getRow(3).getCell(LAST_APP_COL)).toUpperCase();
  const h14 = cellText(ws.getRow(3).getCell(INSERT_AT)).toUpperCase();
  return h13 === 'VC' && h14 === 'VNEID';
}

/** Dời tham chiếu cột >= N sang phải 1 cột, mở rộng COUNT(...) kết thúc ở M thành N. */
function transformFormula(formula) {
  let out = String(formula).replace(/(\$?)([A-Z]{1,3})(\$?)(\d+)/g, (match, d1, letters, d2, row) => {
    const num = colToNum(letters);
    if (num < INSERT_AT) return match;
    return `${d1}${numToCol(num + 1)}${d2}${row}`;
  });

  // COUNT(B4:M20) -> COUNT(B4:N20) (chỉ COUNT thuần, không đụng COUNTIF)
  out = out.replace(/COUNT\(([A-Z]{1,3})(\d+):([A-Z]{1,3})(\d+)\)/g, (match, c1, r1, c2, r2) => {
    if (colToNum(c2) !== LAST_APP_COL) return match;
    return `COUNT(${c1}${r1}:${numToCol(INSERT_AT)}${r2})`;
  });

  // Công thức cũ "TIỀN QUÀ" trỏ nhầm cột M (VC). Sau khi chèn, quà nằm ở cột P.
  out = out.replace(/COUNTIF\(M(\d+):M(\d+)/g, 'COUNTIF(P$1:P$2');

  return out;
}

function migrateSheet(ws) {
  const merges = [...(ws.model.merges || [])];
  merges.forEach((range) => ws.unMergeCells(range));

  let maxCol = 24;
  const rowNums = [];
  ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    if (row.cellCount === 0) return; // hàng trống hoàn toàn: không cần dời
    maxCol = Math.max(maxCol, row.cellCount);
    rowNums.push(rowNumber);
  });

  // 1) Dời dữ liệu + style sang phải 1 cột (từ cột N trở đi)
  for (const r of rowNums) {
    const row = ws.getRow(r);
    for (let c = maxCol; c >= INSERT_AT; c -= 1) {
      const src = row.getCell(c);
      const dst = row.getCell(c + 1);
      dst.value = src.value;
      dst.style = cloneStyle(src.style);
      src.value = null;
      src.style = {};
    }
  }

  // 2) Độ rộng cột
  for (let c = maxCol; c >= INSERT_AT; c -= 1) {
    const width = ws.getColumn(c).width;
    if (width) ws.getColumn(c + 1).width = width;
  }
  ws.getColumn(INSERT_AT).width = ws.getColumn(LAST_APP_COL).width || 11;

  // 3) Tiêu đề + style cho cột BA (giống cột VC bên cạnh)
  for (const r of rowNums) {
    const row = ws.getRow(r);
    row.getCell(INSERT_AT).style = cloneStyle(row.getCell(LAST_APP_COL).style);
  }
  ws.getRow(3).getCell(INSERT_AT).value = 'BA';

  // 4) Gộp ô: dời các vùng nằm sau cột chèn, nới dải tiêu đề B1:M1 / B2:M2
  merges.forEach((range) => {
    const [start, end] = range.split(':');
    const parse = (ref) => {
      const m = ref.match(/^([A-Z]+)(\d+)$/);
      return { col: colToNum(m[1]), row: Number(m[2]) };
    };
    const s = parse(start);
    const e = parse(end);
    let sc = s.col;
    let ec = e.col;
    if (sc >= INSERT_AT) {
      sc += 1;
      ec += 1;
    } else if (ec === LAST_APP_COL && e.row <= 2) {
      ec = INSERT_AT;
    }
    ws.mergeCells(s.row, sc, e.row, ec);
  });

  // 5) Cập nhật công thức. Ô nằm trong vùng gộp chia sẻ chung một giá trị với ô
  //    gốc (master), nên chỉ được biến đổi ĐÚNG MỘT LẦN cho mỗi ô gốc.
  const seen = new Set();
  for (const r of rowNums) {
    const row = ws.getRow(r);
    for (let c = 1; c <= maxCol + 1; c += 1) {
      const cell = row.getCell(c);
      if (cell.isMerged && cell.master && cell.master.address !== cell.address) continue;
      const value = cell.value;
      if (!value || typeof value !== 'object' || !value.formula) continue;
      if (seen.has(cell.address)) continue;
      seen.add(cell.address);
      const next = transformFormula(value.formula);
      if (next !== value.formula) cell.value = { formula: next };
    }
  }
}

/**
 * Thêm cột BA vào file nếu file đang ở layout cũ.
 * Trả về số sheet đã được chèn cột (0 = không cần làm gì).
 */
async function ensureBaColumn(filePath) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(filePath);

  const targets = wb.worksheets.filter(needsBaColumn);
  if (targets.length === 0) return 0;

  for (const ws of targets) migrateSheet(ws);
  wb.calcProperties = { ...(wb.calcProperties || {}), fullCalcOnLoad: true };
  await wb.xlsx.writeFile(filePath);
  return targets.length;
}

module.exports = { ensureBaColumn, needsBaColumn, transformFormula };
