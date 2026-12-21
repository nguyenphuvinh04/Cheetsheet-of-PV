const fs = require('fs');
const path = require('path');
const XlsxPopulate = require('xlsx-populate');
const dayjs = require('dayjs');
const { APP_COLUMN_MAP, GIFT_COLUMN, PARTNER_COLUMN } = require('../utils/constants');
const { ensureBaColumn } = require('./baColumn.service');
const { ensureExColumn } = require('./exColumn.service');
const { ensureDir } = require('../middleware/upload');
const { sheetNameFromDate } = require('../utils/date');

function ensureExcelDirs(env) {
  ensureDir(env.sourceExcelDir);
  ensureDir(env.outputExcelDir);
  ensureDir(env.backupExcelDir);
}

async function readSheetNames(filePath) {
  const workbook = await XlsxPopulate.fromFileAsync(filePath);
  return workbook.sheets().map((sheet) => sheet.name());
}

/**
 * Read the full content of one day's sheet (e.g. "23-11-2026") from an Excel file.
 * Returns the first 3 header rows plus all non-empty data rows so the UI can
 * display exactly what the Excel sheet looks like for that day.
 */
async function readSheetByDate(filePath, sheetName, maxRows = 500) {
  const workbook = await XlsxPopulate.fromFileAsync(filePath);
  const sheet = workbook.sheet(sheetName);
  if (!sheet) return null;

  const rows = [];
  const usedRange = sheet.usedRange();
  const lastRow = Math.min(usedRange.endCell().rowNumber(), maxRows);
  const lastCol = Math.min(usedRange.endCell().columnNumber(), 30);

  for (let r = 1; r <= lastRow; r += 1) {
    const cells = [];
    let hasValue = false;
    for (let c = 1; c <= lastCol; c += 1) {
      const cell = sheet.cell(r, c);
      const formula = cell.formula();
      const value = cell.value();
      let text = '';
      if (formula) {
        // xlsx-populate does not evaluate formulas, so compute the two known
        // summary formulas ourselves from the written app columns (B..O).
        // NOTE: check the income formula FIRST — it also starts with "COUNT("
        // and would otherwise be mistaken for the plain TỔNG CỘNG count.
        if (formula.includes('15000') && formula.includes('10000')) {
          // App money (15k/30k/10k, rows start..20) minus gift money:
          // 15,000đ per gift marker (BHĐ/BHX/quà) in column Q.
          const startRow = parseInt((formula.match(/\d+/) || [])[0] || String(r), 10) || r;
          let high = 0;
          let low = 0;
          let vpe = 0;
          let gifts = 0;
          for (let rr = startRow; rr <= 20; rr += 1) {
            for (let ac = 2; ac <= 15; ac += 1) {
              const v = sheet.cell(rr, ac).value();
              if (v === null || v === undefined || String(v).trim() === '') continue;
              if (ac === 6) vpe += 1; // F = VPE = 30000
              else if (ac <= 5 || (ac >= 7 && ac <= 10)) high += 1; // B..E, G..J = 15000
              else low += 1; // K..O = 10000
            }
            const giftVal = String(sheet.cell(rr, 17).value() || ''); // column Q
            gifts += (giftVal.match(/BH[ĐD]|BHX|qu[àa]/giu) || []).length;
          }
          text = String(high * 15000 + vpe * 30000 + low * 10000 - gifts * 15000);
        } else if (formula.toLowerCase().startsWith('count(')) {
          // S formula spans from its start row to row 20 (whole-day total).
          const startRow = parseInt((formula.match(/\d+/) || [])[0] || String(r), 10) || r;
          let count = 0;
          for (let rr = startRow; rr <= 20; rr += 1) {
            for (let ac = 2; ac <= 15; ac += 1) {
              const v = sheet.cell(rr, ac).value();
              if (v !== null && v !== undefined && String(v).trim() !== '') count += 1;
            }
          }
          text = String(count);
        } else {
          text = value !== null && value !== undefined && !Number.isNaN(value)
            ? String(value)
            : '';
        }
      } else if (value !== null && value !== undefined) {
        text = String(value);
      }
      if (text.trim()) hasValue = true;
      cells.push(text);
    }
    if (hasValue) {
      rows.push({ rowNumber: r, cells });
    }
  }

  return { sheetName, rows, lastRow, lastCol };
}

function getCellValueText(sheet, cellAddress) {
  const value = sheet.cell(cellAddress).value();
  return value === null || value === undefined ? '' : String(value).trim();
}

function findNextEmptyRow(sheet, startRow = 4) {
  let row = startRow;
  while (row < 20000) {
    const nameValue = getCellValueText(sheet, `A${row}`);
    if (!nameValue) return row;
    row += 1;
  }
  throw new Error('Khong tim thay dong trong trong sheet');
}

function detectDuplicateInSheet(sheet, citizen) {
  for (let row = 4; row < 20000; row += 1) {
    const name = getCellValueText(sheet, `A${row}`);
    if (!name) continue;
    if (name.toLowerCase() !== citizen.fullName.toLowerCase()) continue;

    // Gifts are written to Q; partner is written to R. Date of birth / phone
    // are never written to Excel, so duplicate detection uses name + gift only.
    const giftText = getCellValueText(sheet, `${GIFT_COLUMN}${row}`).toLowerCase();
    const expectedGift = buildGiftText(citizen).toLowerCase();
    const giftMatched = !expectedGift || giftText.includes(expectedGift) || expectedGift.includes(giftText);

    if (giftMatched) {
      return { row, name, notes: giftText };
    }
  }
  return null;
}

/**
 * Extract only gift markers (BHĐ / BHX / quà) for column Q.
 * Date of birth and phone are deliberately excluded — they are kept in the
 * database only and shown in the citizens list, never written to Excel.
 */
function buildGiftText(citizen) {
  const raw = [citizen.giftNotes, citizen.notes]
    .filter(Boolean)
    .map((v) => String(v))
    .join(' | ');

  if (!raw.trim()) return '';

  // Keep only tokens that describe gifts: BHĐ, BHX, or a "quà ..." phrase.
  const tokens = raw.split('|').map((part) => part.trim()).filter(Boolean);
  const gifts = tokens.filter((part) => {
    const lower = part.toLowerCase();
    return /BH[ĐD]|BHX|qu[àa]/.test(part) && !/ng[àa]y\s*sinh|s[đd]t[: ]|đi[ệe]n\s*tho[ạa]i|date of birth/.test(lower);
  });

  return [...new Set(gifts)].join(' | ');
}

function writeCitizenRow(sheet, row, citizen) {
  sheet.cell(`A${row}`).value(citizen.fullName || '');

  for (const [app, col] of Object.entries(APP_COLUMN_MAP)) {
    const value = citizen.appUsage?.[app];
    if (value === undefined || value === null || String(value).trim() === '') continue;

    // Excel's COUNT() ignores numbers stored as text. The web UI counted these
    // fine, but the downloaded file showed TỔNG CỘNG = 0 and THU NHẬP = only
    // the gift deduction. Always write app quantities as real numbers.
    const text = String(value).trim();
    const numeric = Number(text);
    sheet.cell(`${col}${row}`).value(Number.isFinite(numeric) ? numeric : text);
  }

  // Q = quà tặng only
  const giftText = buildGiftText(citizen);
  if (giftText) sheet.cell(`${GIFT_COLUMN}${row}`).value(giftText);

  // R = người phối hợp only
  const partnerText = String(citizen.partnerName || '').trim();
  if (partnerText) sheet.cell(`${PARTNER_COLUMN}${row}`).value(partnerText);
}

function copyFileWithTimestamp(sourcePath, targetDir, prefix) {
  const ext = path.extname(sourcePath);
  let base = path.basename(sourcePath, ext);
  // Every save used to prepend "updated-"/"backup-" to the previous name, so
  // filenames grew forever and eventually exceeded the Windows 260-char path
  // limit (ENOENT on copy). Strip the cumulative prefixes and cap the length.
  base = base.replace(/^(?:updated-|backup-)+/i, '');
  // Also drop accumulated "-YYYYMMDD-HHmmss" blocks from previous saves.
  base = base.replace(/(?:-\d{8}-\d{6})+$/, '');
  if (base.length > 100) base = base.slice(0, 100);
  const timestamp = dayjs().format('YYYYMMDD-HHmmss');
  const targetPath = path.join(targetDir, `${prefix}-${base}-${timestamp}${ext}`);
  fs.copyFileSync(sourcePath, targetPath);
  return targetPath;
}

async function applyExcelUpdates({ env, sourcePath, workDate, citizens, allowDuplicates = false }) {
  ensureExcelDirs(env);

  const backupPath = copyFileWithTimestamp(sourcePath, env.backupExcelDir, 'backup');
  const outputPath = copyFileWithTimestamp(sourcePath, env.outputExcelDir, 'updated');

  // File mẫu cũ chưa có cột BA / EX: chèn trước khi đọc file, nếu không lần ghi
  // bên dưới sẽ đè mất cột vừa chèn.
  await ensureBaColumn(outputPath);
  await ensureExColumn(outputPath);

  const workbook = await XlsxPopulate.fromFileAsync(outputPath);
  const sheetName = sheetNameFromDate(workDate);
  const sheet = workbook.sheet(sheetName);

  if (!sheet) {
    const error = new Error(`Khong tim thay sheet ${sheetName}`);
    error.status = 400;
    throw error;
  }

  const warnings = [];
  const inserted = [];

  for (const citizen of citizens) {
    if (!citizen.fullName) {
      warnings.push({ type: 'missing-name', citizen });
      continue;
    }

    const duplicate = detectDuplicateInSheet(sheet, citizen);
    if (duplicate && !allowDuplicates) {
      warnings.push({ type: 'duplicate', citizen: citizen.fullName, row: duplicate.row });
      continue;
    }

    const nextRow = findNextEmptyRow(sheet, 4);
    writeCitizenRow(sheet, nextRow, citizen);
    inserted.push({ fullName: citizen.fullName, row: nextRow, sheetName });
  }

  await workbook.toFileAsync(outputPath);

  return {
    sheetName,
    backupPath,
    outputPath,
    inserted,
    warnings,
  };
}

/**
 * Clear every data cell of a sheet (rows 4+) while keeping formulas
 * (TỔNG CỘNG / THU NHẬP) and all formatting intact. Saves the file in place.
 */
async function clearSheetData(filePath, sheetName, { startRow = 4, endRow = 200, lastCol = 30 } = {}) {
  const workbook = await XlsxPopulate.fromFileAsync(filePath);
  const sheet = workbook.sheet(sheetName);
  if (!sheet) {
    const error = new Error(`Khong tim thay sheet ${sheetName}`);
    error.status = 400;
    throw error;
  }

  let clearedCells = 0;
  for (let r = startRow; r <= endRow; r += 1) {
    for (let c = 1; c <= lastCol; c += 1) {
      const cell = sheet.cell(r, c);
      if (cell.formula()) continue;
      const value = cell.value();
      if (value !== null && value !== undefined && value !== '') {
        cell.clear();
        clearedCells += 1;
      }
    }
  }

  await workbook.toFileAsync(filePath);
  return { clearedCells };
}

module.exports = {
  readSheetNames,
  readSheetByDate,
  applyExcelUpdates,
  clearSheetData,
  copyFileWithTimestamp,
};
