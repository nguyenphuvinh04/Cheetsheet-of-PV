/**
 * Generate Excel templates for month 11 and 12 based on the original LUONG_THANG_10_MAU_MOI structure.
 *
 * IMPORTANT: This script CLONES the original file so that all formatting,
 * borders, colors, column widths, row heights and especially the formulas
 * for TỔNG CỘNG (col O) and THU NHẬP (col P) are preserved. Creating a blank
 * workbook loses all of that — which made downloaded files look wrong.
 *
 * Structure per sheet (from original):
 *   Row 1: A1="NGÀY", N1="VNeID", O1="GHI CHÚ\n(quà tặng, người kết hợp,...)", Q1="TỔNG CỘNG", R1="THU NHẬP"
 *   Row 2: A2="ĐỊA ĐIỂM"
 *   Row 3: A3="TÊN", B3="MB", C3="MSB", D3="MBV", E3="LP", F3="VPE", G3="TP", H3="VIB",
 *          I3="TE", J3="PV", K3="VK", L3="SH", M3="VC"
 *   Row 4+: data, with formulas in Q4 / R4 (COUNT / income)
 *
 * Usage: node scripts/generate-templates.js
 */

const XlsxPopulate = require('xlsx-populate');
const path = require('path');
const fs = require('fs');

const TEMPLATE_SOURCE = path.resolve(__dirname, '..', '..', 'uploads', 'excel-sources', '1795425032104-vk9i0p-LUONG_THANG_10_MAU_MOI.xlsx');
const OUTPUT_DIR = path.resolve(__dirname, '..', '..', 'uploads', 'excel-sources');

function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function sheetNameFor(day, month, year) {
  return `${pad2(day)}-${pad2(month)}-${year}`;
}

/**
 * Clone the original workbook and rename its sheets from DD-10-YYYY to the
 * target month. Sheets beyond the target month's day count are removed.
 * All formatting, formulas, merged cells, widths, etc. stay intact because
 * we never create a blank workbook.
 */
async function generateTemplate(year, month, outputFileName) {
  if (!fs.existsSync(TEMPLATE_SOURCE)) {
    throw new Error(`Template source not found: ${TEMPLATE_SOURCE}`);
  }

  const wb = await XlsxPopulate.fromFileAsync(TEMPLATE_SOURCE);
  const numDays = daysInMonth(year, month);

  // Original sheets are named like "01-10-2026" ... "31-10-2026"
  const originalSheets = [...wb.sheets()];

  for (let i = 0; i < originalSheets.length; i += 1) {
    const sheet = originalSheets[i];
    const day = i + 1;

    if (day > numDays) {
      // Target month has fewer days — drop the extra sheet (e.g. 31st in Nov)
      wb.deleteSheet(sheet);
      continue;
    }

    // Rename to target month, keeping all cells/formulas/formatting
    sheet.name(sheetNameFor(day, month, year));

    // Keep THU NHẬP (col R) formula in sync with the current pricing:
    // 15k: B:E (MB, MSB, MBV, LP) + G:J (TP, VIB, TE, PV)
    // 30k: F (VPE)
    // 10k: K:M (VK, SH, VC) — VNeID (N) is free.
    // Gifts (col O: BHĐ/BHX/quà) are a COST — subtract 15,000đ per marker.
    for (let r = 4; r <= 20; r += 1) {
      const existingFormula = sheet.cell(`R${r}`).formula();
      if (existingFormula) {
        sheet.cell(`R${r}`).formula(
          `COUNT(B${r}:E20)*15000+COUNT(F${r}:F20)*30000+COUNT(G${r}:J20)*15000+COUNT(K${r}:M20)*10000`
          + `-(COUNTIF(O${r}:O20,"*BHĐ*")+COUNTIF(O${r}:O20,"*BHX*")+COUNTIF(O${r}:O20,"*quà*"))*15000`
        );
      }
    }

    // Wide enough for money values (e.g. 295.000) — avoids #### display.
    sheet.column('Q').width(12);
    sheet.column('R').width(16);

    // Clear old data rows (row 4 onward) but keep formulas in O/P.
    // The original template has empty data rows, so nothing to do here.
    // If the source ever contains sample data, uncomment the block below:
    // for (let r = 4; r <= 40; r += 1) {
    //   for (const col of ['A','B','C','D','E','F','G','H','I','J','K','L','M']) {
    //     sheet.cell(`${col}${r}`).value('');
    //   }
    //   // Restore formulas that may have been cleared
    //   sheet.cell(`O${r}`).formula(`COUNT(B${r}:K${r + 16})`);
    //   sheet.cell(`P${r}`).formula(`COUNT(B${r}:H${r + 16})*15000+COUNT(I${r}:K${r + 16})*10000`);
    // }
  }

  const outputPath = path.join(OUTPUT_DIR, outputFileName);
  await wb.toFileAsync(outputPath);
  console.log(`Generated: ${outputPath} (${numDays} sheets, cloned from original)`);
  return outputPath;
}

async function main() {
  const year = 2026;

  const file11 = await generateTemplate(year, 11, 'LUONG_THANG_11.xlsx');
  const file12 = await generateTemplate(year, 12, 'LUONG_THANG_12.xlsx');

  console.log('\nDone! Files created:');
  console.log('  -', file11);
  console.log('  -', file12);
}

main().catch((err) => {
  console.error('Error:', err);
  process.exit(1);
});
