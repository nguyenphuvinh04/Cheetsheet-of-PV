const fs = require('fs');
const path = require('path');
const mammoth = require('mammoth');
const { PDFParse } = require('pdf-parse');
const XlsxPopulate = require('xlsx-populate');
const { APP_ALIASES, APP_COLUMN_MAP } = require('../utils/constants');

const APP_KEYS = Object.keys(APP_COLUMN_MAP);

function extOf(filePath) {
  return path.extname(filePath).toLowerCase();
}

function isImageFile(file) {
  return Boolean(file && file.mimetype && file.mimetype.startsWith('image/'));
}

async function extractTxtText(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

async function extractDocxText(filePath) {
  const result = await mammoth.extractRawText({ path: filePath });
  return result.value || '';
}

async function extractPdfText(filePath) {
  const parser = new PDFParse({ data: fs.readFileSync(filePath) });
  try {
    const result = await parser.getText();
    // pdf-parse adds page footers like "-- 1 of 1 --"; drop them so the text
    // parser does not treat them as citizen rows.
    return (result.text || '')
      .split('\n')
      .filter((line) => !/^\s*[-–—]*\s*\d+\s*(of|\/)\s*\d+\s*[-–—]*\s*$/i.test(line))
      .filter((line) => !/^\s*[-–—]*\s*page\s+\d+\s*[-–—]*\s*$/i.test(line))
      .join('\n');
  } finally {
    await parser.destroy();
  }
}

/**
 * Best-effort extraction for legacy binary .doc files. Word stores text runs
 * as UTF-16LE or 8-bit code pages; we decode both and keep the cleaner one.
 */
async function extractDocText(filePath) {
  const buffer = fs.readFileSync(filePath);

  const utf16Chars = [];
  const latinChars = [];
  for (let i = 0; i < buffer.length; i += 1) {
    const byte = buffer[i];
    latinChars.push(byte >= 32 || byte === 10 || byte === 13 ? String.fromCharCode(byte) : '\n');
    if (i + 1 < buffer.length) {
      const code = buffer.readUInt16LE(i);
      utf16Chars.push(
        (code >= 32 && code !== 127) || code === 10 || code === 13
          ? String.fromCharCode(code)
          : '\n',
      );
    }
  }

  const clean = (value) => value
    .replace(/\n{2,}/g, '\n')
    .replace(/[^\n\r\S]*(?=\n)/g, '')
    .trim();

  const score = (value) => {
    const printable = value.match(/[A-Za-zÀ-ỹ0-9\s,:\-./()]/g);
    return printable ? printable.length / Math.max(1, value.length) : 0;
  };

  const utf16Text = clean(utf16Chars.join(''));
  const latinText = clean(latinChars.join(''));
  const best = score(utf16Text) >= score(latinText) ? utf16Text : latinText;

  if (best.replace(/\s/g, '').length < 20 || score(best) < 0.5) {
    const error = new Error(
      'File .doc cũ không đọc được trực tiếp. Hãy mở Word và lưu lại thành .docx rồi tải lên.',
    );
    error.status = 400;
    throw error;
  }

  return best;
}

function stripDiacritics(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/Đ/g, 'D')
    .replace(/đ/g, 'd');
}

function headerToken(value) {
  return stripDiacritics(value).replace(/\s+/g, ' ').trim().toUpperCase();
}

function matchAppKey(headerText) {
  const token = headerToken(headerText);
  if (!token) return '';
  if (APP_KEYS.includes(token)) return token;
  if (APP_ALIASES[token]) return APP_ALIASES[token];
  return '';
}

function cellText(cell) {
  const value = cell ? cell.value() : '';
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function findHeaderRow(sheet, maxScan = 10) {
  for (let r = 1; r <= maxScan; r += 1) {
    for (let c = 1; c <= 30; c += 1) {
      const token = headerToken(cellText(sheet.cell(r, c)));
      if (token === 'TEN' || token === 'HO TEN' || token === 'HO & TEN') return r;
    }
  }
  return 0;
}

function buildColumnMap(sheet, headerRow) {
  const map = { apps: {}, gift: 0, partner: 0, dob: 0, phone: 0, name: 0 };

  // Original templates keep VNeID on row 1 and app names on row 3.
  for (let r = 1; r <= headerRow; r += 1) {
    for (let c = 1; c <= 30; c += 1) {
      const raw = cellText(sheet.cell(r, c));
      const token = headerToken(raw);
      if (!token) continue;

      const appKey = matchAppKey(raw);
      if (appKey && !map.apps[appKey]) {
        map.apps[appKey] = c;
        continue;
      }
      if (token === 'TEN' || token === 'HO TEN' || token === 'HO & TEN') map.name = c;
      else if (token === 'NGAY SINH') map.dob = c;
      else if (token === 'SDT' || token === 'SO DIEN THOAI') map.phone = c;
      else if (token === 'GHI CHU' || token.startsWith('GHI CHU')) {
        // Merged "GHI CHÚ (quà tặng, người phối hợp,...)" spans two columns:
        // first = gifts, second = cooperating person.
        if (!map.gift) map.gift = c;
        if (!map.partner) map.partner = c + 1;
      } else if (token.includes('QUA TANG') || token.includes('QUA')) {
        if (!map.gift) map.gift = c;
      } else if (token.includes('PHOI HOP') || token.includes('KET HOP')) {
        if (!map.partner) map.partner = c;
      }
    }
  }

  return map;
}

async function extractRowsFromExcel(filePath) {
  const workbook = await XlsxPopulate.fromFileAsync(filePath);
  const rows = [];

  for (const sheet of workbook.sheets()) {
    if (sheet.hidden && sheet.hidden()) continue;
    const headerRow = findHeaderRow(sheet);
    if (!headerRow) continue;

    const cols = buildColumnMap(sheet, headerRow);

    for (let r = headerRow + 1; r <= 500; r += 1) {
      const fullName = cols.name ? cellText(sheet.cell(r, cols.name)) : '';
      const appUsage = Object.fromEntries(APP_KEYS.map((key) => [key, '']));
      let hasApp = false;

      for (const [key, col] of Object.entries(cols.apps)) {
        const value = cellText(sheet.cell(r, col));
        if (value) {
          appUsage[key] = value;
          hasApp = true;
        }
      }

      if (!fullName && !hasApp) continue;

      rows.push({
        fullName,
        dateOfBirth: cols.dob ? cellText(sheet.cell(r, cols.dob)) : '',
        phone: cols.phone ? cellText(sheet.cell(r, cols.phone)) : '',
        notes: '',
        giftNotes: cols.gift ? cellText(sheet.cell(r, cols.gift)) : '',
        partnerName: cols.partner ? cellText(sheet.cell(r, cols.partner)) : '',
        appUsage,
        uncertainFields: [],
      });

      if (rows.length >= 500) break;
    }
  }

  return rows;
}

/** Extract plain text from a supported document file. */
async function extractTextFromFile(filePath) {
  const ext = extOf(filePath);
  if (ext === '.txt') return extractTxtText(filePath);
  if (ext === '.docx') return extractDocxText(filePath);
  if (ext === '.pdf') return extractPdfText(filePath);
  if (ext === '.doc') return extractDocText(filePath);

  const error = new Error(`Định dạng file không hỗ trợ đọc văn bản: ${ext}`);
  error.status = 400;
  throw error;
}

module.exports = {
  isImageFile,
  extractTextFromFile,
  extractRowsFromExcel,
};
