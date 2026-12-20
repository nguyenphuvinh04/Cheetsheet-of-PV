/**
 * Insert TE and PV columns directly after VIB (column H) in the wage template.
 *
 * Before: A name | B..H apps (MB..VIB) | I VK | J SH | K VC | L VNeID
 *         M gifts | N partner | O TOTAL | P INCOME
 *
 * After:  A name | B..H apps (MB..VIB) | I TE | J PV | K VK | L SH | M VC
 *         N VNeID | O gifts | P partner | Q TOTAL | R INCOME
 *
 * TE and PV are both paid 15,000đ, so they belong to the 15k income group.
 * Merges, column widths, styles and formulas are preserved/shifted.
 *
 * Usage:
 *   node scripts/add-te-pv-columns.js <input.xlsx> <output.xlsx>
 */

const ExcelJS = require('exceljs');
const path = require('path');
const fs = require('fs');

const INSERT_AT = 9; // I, immediately after H (VIB)
const NEW_HEADERS = ['TE', 'PV'];

function colToLetters(n) {
  let result = '';
  let value = n;
  while (value > 0) {
    const rem = (value - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    value = Math.floor((value - 1) / 26);
  }
  return result;
}

function shiftRef(ref) {
  return String(ref).split(':').map((part) => {
    const match = part.match(/^([A-Z]+)(\d+)$/);
    if (!match) return part;

    let col = 0;
    for (const char of match[1]) col = col * 26 + char.charCodeAt(0) - 64;
    if (col >= INSERT_AT) col += NEW_HEADERS.length;

    return `${colToLetters(col)}${match[2]}`;
  }).join(':');
}

async function transformWorkbook(inputPath, outputPath) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(inputPath);

  for (const sheet of workbook.worksheets) {
    const oldWidths = {};
    for (let col = 1; col <= 20; col += 1) {
      oldWidths[col] = sheet.getColumn(col).width;
    }

    // Unmerge first so spliceColumns does not leave broken merge references.
    const merges = [...(sheet.model.merges || [])];
    for (const merge of merges) sheet.unMergeCells(merge);

    sheet.spliceColumns(INSERT_AT, 0, [], []);

    // Copy the neighbouring VIB header style, then label the new columns.
    const headerStyle = { ...sheet.getCell(3, 8).style };
    NEW_HEADERS.forEach((name, index) => {
      const cell = sheet.getCell(3, INSERT_AT + index);
      cell.value = name;
      cell.style = headerStyle;
    });

    // Shift widths: old I..P become K..R; new I/J reuse old H/I widths.
    for (let col = 18; col >= 11; col -= 1) {
      sheet.getColumn(col).width = oldWidths[col - 2];
    }
    sheet.getColumn(9).width = oldWidths[8];
    sheet.getColumn(10).width = oldWidths[9];

    for (const merge of merges) sheet.mergeCells(shiftRef(merge));

    // TOTAL and INCOME formulas (merged down rows 4:20 in the original).
    // 15k: B:E (MB, MSB, MBV, LP) + G:J (TP, VIB, TE, PV)
    // 30k: F (VPE)
    // 10k: K:M (VK, SH, VC) — VNeID (N) is free.
    sheet.getCell('Q4').value = { formula: 'COUNT(B4:M20)' };
    sheet.getCell('R4').value = {
      formula: 'COUNT(B4:E20)*15000+COUNT(F4:F20)*30000+COUNT(G4:J20)*15000+COUNT(K4:M20)*10000',
    };
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  await workbook.xlsx.writeFile(outputPath);
  console.log(`Added TE/PV columns: ${inputPath} -> ${outputPath}`);
}

if (require.main === module) {
  const [, , input, output] = process.argv;
  if (!input || !output) {
    console.error('Usage: node scripts/add-te-pv-columns.js <input.xlsx> <output.xlsx>');
    process.exit(1);
  }
  transformWorkbook(path.resolve(input), path.resolve(output)).catch((error) => {
    console.error('Failed to add TE/PV columns:', error);
    process.exit(1);
  });
}

module.exports = { transformWorkbook };
