const fs = require('fs');
const path = require('path');
const dayjs = require('dayjs');
const ExcelSource = require('../models/ExcelSource');
const CitizenRecord = require('../models/CitizenRecord');
const env = require('../config/env');
const {
  readSheetNames,
  readSheetByDate,
  applyExcelUpdates,
  clearSheetData,
  copyFileWithTimestamp,
} = require('../services/excel.service');
const { APP_COLUMN_MAP, GIFT_COLUMN, PARTNER_COLUMN } = require('../utils/constants');
const { ensureBaColumn } = require('../services/baColumn.service');
const { ensureExColumn } = require('../services/exColumn.service');
const { isDbConnected } = require('../utils/dbState');
const localStore = require('../services/localStore.service');

async function uploadExcelSource(req, res, next) {
  try {
    const file = req.file;
    if (!file) return res.status(400).json({ message: 'Excel file is required' });

    // Mẫu cũ chưa có cột BA / EX (10.000đ) thì chèn thêm trước khi lưu.
    await ensureBaColumn(file.path);
    await ensureExColumn(file.path);

    const sheetNames = await readSheetNames(file.path);
    const firstSheet = sheetNames[0] || '';
    const dateMatch = firstSheet.match(/(\d{2})-(\d{2})-(\d{4})/);

    const month = dateMatch ? Number(dateMatch[2]) : dayjs().month() + 1;
    const year = dateMatch ? Number(dateMatch[3]) : dayjs().year();

    const payload = {
      originalName: file.originalname,
      storedPath: file.path,
      month,
      year,
      sheetNames,
      lastUpdatedAt: new Date().toISOString(),
      lastOutputPath: '',
    };

    const saved = isDbConnected()
      ? await ExcelSource.create(payload)
      : localStore.insertOne('excel-sources', payload);

    return res.status(201).json({ item: saved });
  } catch (error) {
    return next(error);
  }
}

async function listExcelSources(req, res, next) {
  try {
    let items;
    if (isDbConnected()) {
      items = await ExcelSource.find({}).sort({ createdAt: -1 });
    } else {
      items = localStore.findAll('excel-sources').sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    }

    // Attach a ready-to-use download URL for every source that has an updated file
    const itemsWithDownload = items.map((item) => {
      const hasOutput = item.lastOutputPath && fs.existsSync(item.lastOutputPath);
      return {
        ...(item.toObject ? item.toObject() : item),
        downloadUrl: hasOutput
          ? `/api/excel/download/${encodeURIComponent(path.basename(item.lastOutputPath))}`
          : '',
      };
    });

    return res.json({ items: itemsWithDownload });
  } catch (error) {
    return next(error);
  }
}

async function updateExcelByDate(req, res, next) {
  try {
    const { excelSourceId, workDate, location = '', citizens = [], allowDuplicates = false, saveToDb = true } = req.body;
    if (!excelSourceId) return res.status(400).json({ message: 'excelSourceId is required' });
    if (!workDate) return res.status(400).json({ message: 'workDate is required' });

    const source = isDbConnected()
      ? await ExcelSource.findById(excelSourceId)
      : localStore.findById('excel-sources', excelSourceId);

    if (!source) return res.status(404).json({ message: 'Excel source not found' });
    if (!fs.existsSync(source.storedPath)) {
      return res.status(404).json({ message: 'Excel source file is missing on server' });
    }

    // Use lastOutputPath if it exists (for cumulative updates), otherwise the original source
    const workingSourcePath = source.lastOutputPath && fs.existsSync(source.lastOutputPath)
      ? source.lastOutputPath
      : source.storedPath;

    const result = await applyExcelUpdates({
      env,
      sourcePath: workingSourcePath,
      workDate,
      citizens,
      allowDuplicates,
    });

    if (isDbConnected()) {
      source.lastUpdatedAt = new Date();
      source.lastOutputPath = result.outputPath;
      await source.save();
    } else {
      localStore.updateById('excel-sources', excelSourceId, {
        lastUpdatedAt: new Date().toISOString(),
        lastOutputPath: result.outputPath,
      });
    }

    if (saveToDb) {
      const docs = result.inserted
        .map((ins) => citizens.find((c) => c.fullName === ins.fullName))
        .filter(Boolean)
        .map((c) => ({
          workDate: dayjs(workDate).toDate(),
          location,
          fullName: c.fullName,
          dateOfBirth: c.dateOfBirth || '',
          phone: c.phone || '',
          notes: c.notes || '',
          giftNotes: c.giftNotes || '',
          partnerName: c.partnerName || '',
          appUsage: c.appUsage || {},
          uncertainFields: c.uncertainFields || [],
          sourceType: c.sourceType || 'manual',
          sourceImages: c.sourceImages || [],
          excelMeta: {
            sheetName: result.sheetName,
            rowNumber: result.inserted.find((x) => x.fullName === c.fullName)?.row || null,
            excelFileId: source._id,
          },
        }));

      if (docs.length) {
        if (isDbConnected()) {
          await CitizenRecord.insertMany(docs);
        } else {
          localStore.insertMany('citizens', docs);
        }
      }
    }

    const downloadName = path.basename(result.outputPath);
    return res.json({
      ...result,
      downloadUrl: `/api/excel/download/${encodeURIComponent(downloadName)}`,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * Reset one working day in ONE workbook: clear the matching Excel sheet
 * (formulas and formatting stay) and delete only that file's citizen records
 * for the day, so re-entry never mixes data from another uploaded workbook.
 */
async function resetDay(req, res, next) {
  try {
    const { workDate, excelSourceId } = req.body || {};
    if (!workDate) return res.status(400).json({ message: 'workDate is required' });

    const date = dayjs(workDate);
    if (!date.isValid()) return res.status(400).json({ message: 'Invalid workDate' });

    const sheetName = `${date.format('DD')}-${date.format('MM')}-${date.format('YYYY')}`;
    const month = date.month() + 1;
    const year = date.year();

    let sources;
    if (isDbConnected()) {
      sources = await ExcelSource.find({});
    } else {
      sources = localStore.findAll('excel-sources');
    }

    let source = null;
    if (excelSourceId) {
      source = sources.find((item) => String(item._id) === String(excelSourceId));
      if (!source) return res.status(404).json({ message: 'Excel source not found' });
    } else {
      source = sources
        .filter((item) => item.month === month && item.year === year)
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
    }
    if (!source) {
      return res.status(404).json({ message: `Không tìm thấy file Excel cho tháng ${month}/${year}` });
    }
    const sourceId = source._id;

    const workingPath = source.lastOutputPath && fs.existsSync(source.lastOutputPath)
      ? source.lastOutputPath
      : source.storedPath;
    if (!workingPath || !fs.existsSync(workingPath)) {
      return res.status(404).json({ message: 'File Excel không tồn tại trên máy chủ' });
    }

    // Safety copy before wiping the sheet
    copyFileWithTimestamp(workingPath, env.backupExcelDir, 'backup');
    const { clearedCells } = await clearSheetData(workingPath, sheetName);

    const start = date.startOf('day').toDate();
    const end = date.endOf('day').toDate();
    let deletedCitizens = 0;
    if (isDbConnected()) {
      const query = { workDate: { $gte: start, $lte: end } };
      if (sourceId) query['excelMeta.excelFileId'] = sourceId;
      const result = await CitizenRecord.deleteMany(query);
      deletedCitizens = result.deletedCount || 0;
    } else {
      deletedCitizens = localStore.removeWhere('citizens', (c) => {
        const d = new Date(c.workDate);
        if (!(d >= start && d <= end)) return false;
        return !sourceId || String(c.excelMeta?.excelFileId) === String(sourceId);
      });
    }

    if (isDbConnected()) {
      source.lastUpdatedAt = new Date();
      await source.save();
    } else {
      localStore.updateById('excel-sources', source._id, {
        lastUpdatedAt: new Date().toISOString(),
      });
    }

    const downloadName = path.basename(workingPath);
    return res.json({
      sheetName,
      clearedCells,
      deletedCitizens,
      downloadUrl: `/api/excel/download/${encodeURIComponent(downloadName)}`,
    });
  } catch (error) {
    return next(error);
  }
}

async function downloadUpdatedExcel(req, res, next) {
  try {
    const { fileName } = req.params;
    const safeName = path.basename(fileName);
    if (safeName !== fileName || !/\.xls[xm]?$/i.test(safeName)) {
      return res.status(400).json({ message: 'Tên file không hợp lệ.' });
    }
    const fullPath = path.resolve(env.outputExcelDir, safeName);
    if (!fullPath.startsWith(path.resolve(env.outputExcelDir) + path.sep)) {
      return res.status(400).json({ message: 'Đường dẫn file không hợp lệ.' });
    }
    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ message: 'Updated file not found' });
    }
    return res.download(fullPath);
  } catch (error) {
    return next(error);
  }
}

/**
 * Column index (1-based) from an Excel letter like "B" -> 2.
 */
function columnIndex(letter) {
  return String(letter).toUpperCase().charCodeAt(0) - 64;
}

/**
 * Keep ONLY gift markers (BHĐ / BHX / quà) for Excel column Q.
 * Date of birth, phone and other free text are dropped — they belong to the
 * database / citizens list, not to the Excel file. Also handles legacy data
 * where everything was concatenated into one `notes` string.
 */
function cleanNoteText(text) {
  if (!text) return '';
  const parts = String(text).split('|').map((p) => p.trim()).filter(Boolean);
  const gifts = [];
  for (const part of parts) {
    const lower = part.toLowerCase();
    // Skip date-of-birth / phone fragments entirely
    if (/ng[àa]y\s*sinh|s[đd]t[: ]|số\s*đi[ệe]n\s*tho[ạa]i|dien thoai/.test(lower)) continue;
    // Keep only fragments that mention a gift
    if (/BH[ĐD]|BHX|qu[àa]/.test(part)) gifts.push(part);
  }
  return [...new Set(gifts)].join(' | ');
}

/**
 * Read the Excel sheet for a specific work date and fill it with the real
 * citizen data from the database. This way the preview ALWAYS shows the
 * current data, even if the physical Excel file has not been re-saved yet.
 */
async function getSheetByDate(req, res, next) {
  try {
    const { workDate, excelSourceId } = req.query;
    if (!workDate) return res.status(400).json({ message: 'workDate is required' });

    const date = dayjs(workDate);
    if (!date.isValid()) return res.status(400).json({ message: 'Invalid workDate' });

    const sheetName = `${date.format('DD')}-${date.format('MM')}-${date.format('YYYY')}`;
    const month = date.month() + 1;
    const year = date.year();

    // --- 1. Load source files (for header structure & download link) ---
    // A single calendar date can exist in more than one uploaded workbook, so
    // the source file is authoritative. Never mix rows across workbooks.
    let sources;
    if (isDbConnected()) {
      sources = await ExcelSource.find({});
    } else {
      sources = localStore.findAll('excel-sources');
    }

    let chosenSource = null;
    if (excelSourceId) {
      chosenSource = sources.find((item) => String(item._id) === String(excelSourceId));
      if (!chosenSource) {
        return res.status(404).json({ message: 'Excel source not found' });
      }
    } else {
      const candidates = sources
        .filter((item) => item.month === month && item.year === year)
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      chosenSource = candidates[0]
        || [...sources].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0]
        || null;
    }

    let templateSheet = null;
    if (chosenSource) {
      for (const candidatePath of [chosenSource.lastOutputPath, chosenSource.storedPath]) {
        if (!candidatePath || !fs.existsSync(candidatePath)) continue;
        try {
          const sheet = await readSheetByDate(candidatePath, sheetName);
          if (sheet) {
            templateSheet = sheet;
            break;
          }
        } catch {
          // try next candidate path
        }
      }
    }
    const matchedSource = chosenSource;

    // --- 2. Load citizens for this exact date in THIS workbook only ---
    let citizens;
    const start = date.startOf('day').toDate();
    const end = date.endOf('day').toDate();
    const sourceId = matchedSource?._id || excelSourceId;
    const matchesSource = (c) => !sourceId || String(c.excelMeta?.excelFileId) === String(sourceId);
    if (isDbConnected()) {
      const query = { workDate: { $gte: start, $lte: end } };
      if (sourceId) query['excelMeta.excelFileId'] = sourceId;
      citizens = await CitizenRecord.find(query).sort({ createdAt: 1 });
    } else {
      citizens = localStore.findAll('citizens').filter((c) => {
        const d = new Date(c.workDate);
        return d >= start && d <= end && matchesSource(c);
      }).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    }

    // --- 3. Build rows: header rows from template, then real data rows ---
    const headerRows = (templateSheet?.rows || []).filter((r) => r.rowNumber <= 3);
    const rows = headerRows.map((r) => ({ ...r }));

    // Ensure we have at least the 3 standard header rows even without a file
    if (rows.length === 0) {
      rows.push(
        {
          rowNumber: 1,
          cells: [
            'NGÀY', '', '', '', '', '', '', '', '', '', '', '', '', '', '',
            'VNeID', 'GHI CHÚ', '', 'TỔNG CỘNG', 'THU NHẬP',
          ],
        },
        { rowNumber: 2, cells: ['ĐỊA ĐIỂM'] },
        {
          rowNumber: 3,
          cells: ['TÊN', 'MB', 'MSB', 'MBV', 'LP', 'VPE', 'TP', 'VIB', 'TE', 'PV', 'VK', 'SH', 'VC', 'BA', 'EX'],
        },
      );
    }

    const maxCols = 20; // A..T
    const makeEmptyCells = () => Array(maxCols).fill('');

    citizens.forEach((citizen, index) => {
      const cells = makeEmptyCells();
      cells[0] = citizen.fullName || '';
      for (const [app, letter] of Object.entries(APP_COLUMN_MAP)) {
        const value = citizen.appUsage?.[app];
        if (value !== undefined && value !== null && String(value).trim() !== '') {
          cells[columnIndex(letter) - 1] = String(value);
        }
      }
      // Q = quà tặng only, R = người phối hợp only.
      // Date of birth / phone are NOT written to Excel — DB only.
      cells[columnIndex(GIFT_COLUMN) - 1] = cleanNoteText(
        [citizen.giftNotes, citizen.notes].filter(Boolean).join(' | '),
      );
      cells[columnIndex(PARTNER_COLUMN) - 1] = String(citizen.partnerName || '').trim();

      // Compute TỔNG CỘNG (col S=19) and THU NHẬP (col T=20)
      const appLetters = Object.values(APP_COLUMN_MAP).filter((l) => l !== 'P'); // exclude VNeID
      let totalApps = 0;
      let income = 0;
      for (const letter of appLetters) {
        const idx = columnIndex(letter) - 1;
        if (!cells[idx]) continue;
        totalApps += 1;
        const colNum = columnIndex(letter);
        // F = VPE = 30000; B..E & G..J = 15000; K..O = 10000
        if (colNum === 6) income += 30000;
        else if (colNum <= 5 || (colNum >= 7 && colNum <= 10)) income += 15000;
        else income += 10000;
      }
      // Gifts (column Q) are a cost — subtract 15,000đ per gift marker
      const giftText = [citizen.giftNotes, citizen.notes].filter(Boolean).join(' | ');
      const giftCount = (giftText.match(/BH[ĐD]|BHX|qu[àa]/giu) || []).length;
      income -= giftCount * 15000;
      cells[18] = String(totalApps);
      cells[19] = String(income);

      rows.push({ rowNumber: 4 + index, cells });
    });

    const hasOutput = matchedSource?.lastOutputPath && fs.existsSync(matchedSource.lastOutputPath);
    return res.json({
      sheetName,
      rows,
      lastRow: 3 + citizens.length,
      lastCol: maxCols,
      sourceName: matchedSource?.originalName || '',
      excelSourceId: matchedSource?._id || '',
      downloadUrl: hasOutput
        ? `/api/excel/download/${encodeURIComponent(path.basename(matchedSource.lastOutputPath))}`
        : '',
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  uploadExcelSource,
  listExcelSources,
  updateExcelByDate,
  downloadUpdatedExcel,
  getSheetByDate,
  resetDay,
};
