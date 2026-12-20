/**
 * Rectify a photographed work sheet into a uniform grid BEFORE the model sees
 * it.
 *
 * Why: asking a vision model to map numbers straight off a perspective photo is
 * what causes "cells jumping" — a digit visually close to two columns can land
 * in either one, and one missing row shifts every value below it. If we detect
 * the printed grid, cut every column into its own strip, and re-lay those strips
 * out on a synthetic canvas with uniform cells, the geometry is decided by code
 * instead of guessed by the model. The model then only has to read digits.
 */

const sharp = require('sharp');
const { APP_KEYS, APP_ALIASES } = require('../utils/constants');

// Large cells matter: on hand-ruled sheets the digits are written big and
// frequently straddle a rule. A 132px cell makes a two-digit number look like
// it belongs to the neighbouring column; 190px keeps it unambiguous.
const CELL_W = 190;
const CELL_H = 84;
const GUTTER = 64; // left strip reserved for the row number
const HEADER_H = 52;

/**
 * Darkness profile along one axis, then peak picking.
 *
 * The two axes need opposite strategies:
 *  - Vertical rules are dark but the narrow app columns are full of handwriting,
 *    so only a high coverage floor separates a rule from the ink around it.
 *  - Horizontal rules are long but faint, so an adaptive (mean + k·std)
 *    threshold finds them where an absolute one would miss.
 */
async function profileLines(buffer, axis, { threshold = 160, minCoverage = 0.4, adaptive = false } = {}) {
  const { data, info } = await sharp(buffer).greyscale().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const horizontal = axis === 'y';
  // One sample per row when scanning for horizontal rules, per column otherwise.
  const span = horizontal ? height : width;
  const other = horizontal ? width : height;
  const from = Math.floor(other * 0.06);
  const to = Math.floor(other * 0.94);
  const band = Math.max(1, to - from);

  const counts = new Float32Array(span);
  for (let i = 0; i < span; i += 1) {
    let c = 0;
    if (horizontal) {
      const rowOffset = i * width * channels;
      for (let x = from; x < to; x += 1) if (data[rowOffset + x * channels] < threshold) c += 1;
    } else {
      for (let y = from; y < to; y += 1) if (data[y * width * channels + i * channels] < threshold) c += 1;
    }
    counts[i] = c;
  }

  let mean = 0;
  for (let i = 0; i < span; i += 1) mean += counts[i];
  mean /= span || 1;
  let variance = 0;
  for (let i = 0; i < span; i += 1) variance += (counts[i] - mean) ** 2;
  const std = Math.sqrt(variance / (span || 1));

  const minCount = adaptive
    ? Math.max(mean + std * 1.2, band * 0.15)
    : band * minCoverage;
  const groups = [];
  let current = [];
  for (let i = 0; i < span; i += 1) {
    if (counts[i] >= minCount) {
      current.push(i);
    } else if (current.length) {
      groups.push(current);
      current = [];
    }
  }
  if (current.length) groups.push(current);

  // A thick line produces a run of rows; the true centre is the darkest row.
  return groups
    .map((group) => group.reduce((best, y) => (counts[y] > counts[best] ? y : best), group[0]))
    .filter((y) => y > 0 && y < span - 1);
}

/**
 * The work rows always form a long run of near-equal gaps. Isolating that run
 * is far more reliable than hard-coded "drop the first two lines" offsets.
 */
function longestUniformRun(lines, { tolerance = 0.25, minRows = 5 } = {}) {
  if (lines.length < 2) return { start: 0, end: lines.length - 1, gap: 0 };

  let best = { start: 0, end: 1, gap: lines[1] - lines[0], score: 0 };
  for (let start = 0; start < lines.length - 1; start += 1) {
    let end = start + 1;
    let gap = lines[end] - lines[start];
    if (gap <= 0) continue;
    while (end + 1 < lines.length) {
      const next = lines[end + 1] - lines[end];
      if (Math.abs(next - gap) > gap * tolerance) break;
      gap = (gap * (end - start) + next) / (end - start + 1);
      end += 1;
    }
    const rows = end - start;
    if (rows >= minRows && rows > best.score) best = { start, end, gap, score: rows };
  }
  return best;
}

/**
 * A hand-ruled border often produces two peaks ~15px apart (its two edges),
 * while real neighbouring rows sit ~45-55px apart. Keeping both edges makes a
 * fake extra row and shifts the whole table by one. Drop BOTH members of any
 * suspiciously close pair — a genuine row border is never that close to its
 * neighbour.
 */
function dropDoubleEdges(lines) {
  if (lines.length < 5) return lines;
  const gaps = lines.slice(1).map((y, i) => y - lines[i]).filter((g) => g > 0);
  const sorted = [...gaps].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const cutoff = median * 0.4;
  const drop = new Set();
  for (let i = 0; i < lines.length - 1; i += 1) {
    if (lines[i + 1] - lines[i] < cutoff) {
      drop.add(i);
      drop.add(i + 1);
    }
  }
  return lines.filter((_, i) => !drop.has(i));
}

/** Detect the table geometry: column borders, header band and work rows. */
async function analyzeTable(buffer) {
  const vAll = await profileLines(buffer, 'x', { minCoverage: 0.4 });
  const hAll = await profileLines(buffer, 'y', { adaptive: true });

  // Hand-ruled forms draw each border as a thick double edge 9-10px apart.
  // Merging at 8px leaves both edges behind, which destroys the uniform row
  // spacing and makes the whole table undetectable. Real neighbouring rules
  // are ~45-50px apart, so 12px is safe for both printed and hand-drawn grids.
  const merge = (list) => {
    const out = [];
    for (const v of list) {
      if (!out.length || v - out[out.length - 1] > 12) out.push(v);
    }
    return out;
  };
  const vLines = merge(vAll);
  const hLines = dropDoubleEdges(merge(hAll));

  const run = longestUniformRun(hLines, { minRows: 8 });
  if (!vLines.length || run.score < 8) return null;

  // `run.start` is the header bottom line == top of work row 1.
  const rowTops = hLines.slice(run.start, run.end + 1);
  const rows = [];
  for (let i = 0; i < rowTops.length - 1; i += 1) {
    rows.push({ top: rowTops[i], bottom: rowTops[i + 1] });
  }

  // Header band = from the line above the work rows down to the first work row.
  const headerBottom = rowTops[0];
  // Take the header band as exactly one row-height above the first work row.
  // Using the previous detected line is unsafe on hand-ruled sheets because
  // that line may have been removed as a double edge, which would make the
  // band cover the whole title box and pollute the header-ink measurement.
  const headerTop = Math.max(0, headerBottom - Math.round(run.gap * 0.85));

  const cols = [];
  for (let i = 0; i < vLines.length - 1; i += 1) {
    cols.push({ left: vLines[i], right: vLines[i + 1], width: vLines[i + 1] - vLines[i] });
  }

  // How much ink each column carries in the PRINTED header band. A blank
  // spacer column (the print always leaves one or two before VneID) has an
  // empty header cell, while a real app column always has a printed label —
  // even if nobody worked that app. This is what separates the two.
  const grey = await sharp(buffer).greyscale().raw().toBuffer({ resolveWithObject: true });

  // Exact rule band per row. A rule spans almost the whole table width, while
  // handwriting never does, so the darkest-row detection alone is not enough:
  // the line is ~9px thick and its lower edge lands inside the cell body,
  // cutting the tops off digits. Find where the wide dark band really ends and
  // crop the cell content from just below it.
  const tableLeft = vLines[0];
  const tableRight = vLines[vLines.length - 1];
  const darkFraction = (y) => {
    if (y < 0 || y >= grey.info.height) return 0;
    const offset = y * grey.info.width * grey.info.channels;
    let c = 0;
    let n = 0;
    for (let x = tableLeft; x < tableRight; x += 2) {
      n += 1;
      if (grey.data[offset + x * grey.info.channels] < 170) c += 1;
    }
    return n ? c / n : 0;
  };

  // Measure how thick the horizontal rules are. A printed sheet has 2-3px
  // rules and needs only a small trim; a hand-ruled sheet has ~9px rules and
  // needs a deeper trim to keep the rule out of the cell body. Choosing by
  // thickness avoids cutting the tops off digits on printed sheets.
  const peakFractions = [];
  const xFrom = Math.floor(grey.info.width * 0.12);
  const xTo = Math.floor(grey.info.width * 0.88);
  const samples = Math.ceil((xTo - xFrom) / 4) || 1;
  for (const row of rows.slice(0, Math.min(6, rows.length))) {
    let peak = 0;
    for (let y = row.top - 5; y <= row.top + 9; y += 1) {
      if (y < 0 || y >= grey.info.height) continue;
      let c = 0;
      const offset = y * grey.info.width * grey.info.channels;
      for (let x = xFrom; x < xTo; x += 4) {
        if (grey.data[offset + x * grey.info.channels] < 155) c += 1;
      }
      peak = Math.max(peak, c / samples);
    }
    peakFractions.push(peak);
  }
  peakFractions.sort((a, b) => a - b);
  const medianThickness = peakFractions[Math.floor(peakFractions.length / 2)] || 0.6;
  // A printed rule covers >45% of the sampled width on its darkest row; a
  // hand-drawn one stays below that because its ink is uneven.
  const handRuled = medianThickness < 0.45;
  const ruleTrim = handRuled ? 3 : 1;
  const softenBand = 0;

  // Content band per row, excluding the rule itself. Printed rules are 2-3px
  // so a 2px trim is all that is needed; hand-ruled rules are ~9px and their
  // lower edge sits inside the next cell, which is what used to slice the tops
  // off the digits.
  const maxTrim = handRuled ? 15 : 2;
  for (const row of rows) {
    let top = row.top;
    for (let y = row.top - 8; y <= row.top + 14; y += 1) {
      if (darkFraction(y) > 0.22) top = y + 1;
    }
    let bottom = row.bottom;
    for (let y = row.bottom + 8; y >= row.bottom - 12; y -= 1) {
      if (darkFraction(y) > 0.22) bottom = y - 1;
    }
    row.contentTop = Math.min(row.top + maxTrim, Math.max(row.top - 8, top));
    row.contentBottom = Math.max(
      row.contentTop + 10,
      Math.max(row.bottom - maxTrim, Math.min(row.bottom + 8, bottom)),
    );
  }

  // Hand-ruled borders are ~8px thick. A 3px inset counts the border itself
  // as "printed text" and makes blank spacer columns look labelled.
  const bandTop = Math.min(headerBottom - 6, headerTop + 7);
  const bandBottom = Math.max(bandTop + 1, headerBottom - 6);
  for (const col of cols) {
    let dark = 0;
    for (let y = bandTop; y < bandBottom; y += 1) {
      const rowOffset = y * grey.info.width * grey.info.channels;
      for (let x = col.left + 9; x < col.right - 9; x += 1) {
        if (grey.data[rowOffset + x * grey.info.channels] < 150) dark += 1;
      }
    }
    col.headerInk = dark;

    // Ink inside the work rows. A column with virtually none is unused on this
    // sheet, so reading it with the model is a wasted (and rate-limited) call.
    let workInk = 0;
    for (const row of rows) {
      for (let y = row.top + 8; y < row.bottom - 8; y += 1) {
        const rowOffset = y * grey.info.width * grey.info.channels;
        for (let x = col.left + 9; x < col.right - 9; x += 1) {
          if (grey.data[rowOffset + x * grey.info.channels] < 150) workInk += 1;
        }
      }
    }
    col.dataInk = workInk;
  }

  return {
    width: (await sharp(buffer).metadata()).width,
    height: (await sharp(buffer).metadata()).height,
    vLines,
    hLines,
    headerTop,
    headerBottom,
    rows,
    cols,
    rowGap: Math.round(run.gap),
    ruleTrim,
    softenBand,
    medianThickness,
  };
}

/**
 * Build one image holding every column header, cropped to its own cell and
 * numbered. Reading short printed words in isolation beats asking for x
 * coordinates (which models return on inconsistent scales).
 *
 * Laid out as a grid, not a single 24:1 line: a very wide, very short image
 * falls outside what the vision encoder handles well and the model returns
 * nothing at all.
 */
async function buildHeaderStrip(buffer, table, { perRow = 6 } = {}) {
  const { cols, headerTop, headerBottom } = table;
  const pad = 4;
  const top = Math.max(0, headerTop - pad);
  const height = Math.max(20, headerBottom - top + pad);
  const cellW = 170;
  const cellH = 96;
  const labelH = 30;
  const rowH = cellH + labelH;

  const gridCols = Math.min(perRow, cols.length);
  const gridRows = Math.ceil(cols.length / gridCols);
  const canvasW = gridCols * cellW;
  const canvasH = gridRows * rowH;

  const composites = [];
  for (let i = 0; i < cols.length; i += 1) {
    const col = cols[i];
    const left = Math.max(0, col.left + 2);
    const w = Math.max(8, col.width - 4);
    const gx = (i % gridCols) * cellW;
    const gy = Math.floor(i / gridCols) * rowH;
    try {
      const cell = await sharp(buffer)
        .extract({ left, top, width: w, height })
        .resize(cellW - 12, cellH - 12, { fit: 'contain', background: '#ffffff' })
        .flatten({ background: '#ffffff' })
        .toBuffer();
      composites.push({ input: cell, left: gx + 6, top: gy + labelH + 6 });
    } catch {
      // A sliver column can fall outside the image; skip it.
    }
  }

  let svg = `<svg width="${canvasW}" height="${canvasH}" xmlns="http://www.w3.org/2000/svg">`;
  svg += `<rect width="${canvasW}" height="${canvasH}" fill="#ffffff"/>`;
  for (let i = 0; i < cols.length; i += 1) {
    const gx = (i % gridCols) * cellW;
    const gy = Math.floor(i / gridCols) * rowH;
    svg += `<rect x="${gx + 1}" y="${gy + labelH}" width="${cellW - 2}" height="${cellH}" fill="none" stroke="#64748b" stroke-width="2"/>`;
    svg += `<text x="${gx + cellW / 2}" y="${gy + 24}" font-size="22" font-weight="bold" fill="#e11d48" font-family="monospace" text-anchor="middle">${i}</text>`;
  }
  svg += '</svg>';

  return sharp({
    create: { width: canvasW, height: canvasH, channels: 3, background: '#ffffff' },
  })
    .composite([{ input: Buffer.from(svg) }, ...composites])
    .png()
    .toBuffer();
}

/** Map a printed header word onto our app column keys. */
function canonicalAppKey(label) {
  const raw = String(label || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (!raw) return null;
  if (APP_KEYS.includes(raw)) return raw;
  if (APP_ALIASES[raw]) return APP_ALIASES[raw];
  // Tolerate OCR slips such as "MBV" -> "MB W", "VNEID" -> "VNE1D".
  const fixed = raw.replace(/1/g, 'I').replace(/0/g, 'O');
  if (APP_KEYS.includes(fixed)) return fixed;
  if (APP_ALIASES[fixed]) return APP_ALIASES[fixed];
  return null;
}

/** Which detected column holds what, from the printed header labels. */
function mapColumns(labels, cols) {
  const mapped = cols.map((col, index) => {
    const label = String(labels[index] || '').trim();
    const upper = label.toUpperCase();
    let role = 'other';
    if (/^TT$/.test(upper)) role = 'index';
    else if (/(HỌ|TÊN|TEN)/.test(upper)) role = 'name';
    else if (/(DIEN|DDMM|NGAY|NGÀY|\d{2}\/\d{2})/.test(upper)) role = 'date';
    else if (/QU[ÀA]/.test(upper)) role = 'gift';
    else if (/NPH/.test(upper)) role = 'nph';
    else if (canonicalAppKey(upper)) role = 'app';
    return {
      ...col,
      index,
      label,
      role,
      appKey: role === 'app' ? canonicalAppKey(upper) : null,
    };
  });
  return mapped;
}

/**
 * Re-lay the table on a synthetic canvas: one uniform cell per (row, column),
 * row numbers on the left, app labels on top. Rows are re-scaled to identical
 * heights so a single missing/extra pixel line cannot shift the whole column.
 */
async function buildRectifiedTable(buffer, table, mappedCols) {
  const picked = mappedCols.filter((c) => ['name', 'app', 'gift', 'nph'].includes(c.role));
  if (!picked.length) return null;

  const rows = table.rows;
  // The name column is wide in print; squashing it into one cell would make the
  // handwriting unreadable, so it gets two cells of room.
  const widthOf = (col) => (col.role === 'name' ? CELL_W * 2 : CELL_W);
  const offsets = [];
  let cursor = GUTTER;
  picked.forEach((col) => {
    offsets.push(cursor);
    cursor += widthOf(col);
  });
  const canvasW = cursor + 4;
  const canvasH = HEADER_H + rows.length * CELL_H + 4;

  // Cut EVERY CELL using its own detected top/bottom rule, instead of cutting
  // the whole column once and stretching it. On hand-ruled sheets row heights
  // vary 39-57px; a single column stretch accumulates that drift, so the
  // photographed horizontal rule slides further down inside each successive
  // cell while the overlay border stays put. Per-cell cuts keep the rule on
  // the cell edge everywhere. `table.ruleTrim` is 9px for hand-ruled sheets
  // and 3px for printed ones, so digit tops survive on the latter.
  const trimTop = table.ruleTrim ?? 3;
  // Erasing by luminance beats cropping: the residual rule is light grey while
  // the handwriting is dark blue, so whitening light pixels in the top band
  // removes the rule and keeps the digit tops intact.
  const softenBand = table.softenBand ?? 0;
  const softenTop = async (input) => {
    if (softenBand <= 0) return input;
    const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const { width, height, channels } = info;
    for (let y = 0; y < Math.min(softenBand, height); y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * channels;
        if ((data[i] + data[i + 1] + data[i + 2]) / 3 > 118) {
          data[i] = 255;
          data[i + 1] = 255;
          data[i + 2] = 255;
        }
      }
    }
    return sharp(data, { raw: { width, height, channels } }).png().toBuffer();
  };

  const composites = [];
  picked.forEach((col, ci) => {
    const left = Math.max(0, col.left + 3);
    const w = Math.max(6, col.width - 6);
    const cw = widthOf(col);
    rows.forEach((row, ri) => {
      const top = row.contentTop ?? row.top + trimTop;
      const bottom = row.contentBottom ?? row.bottom - 3;
      composites.push(
        sharp(buffer)
          .extract({ left, top, width: w, height: Math.max(6, bottom - top) })
          .resize(cw - 8, CELL_H - 8, { fit: 'fill' })
          .flatten({ background: '#ffffff' })
          .toBuffer()
          .then((input) => ({ input, left: offsets[ci] + 4, top: HEADER_H + ri * CELL_H + 4 }))
      );
    });
  });

  const resolved = await Promise.all(composites);

  // Three layers, in this order: tints under the cells, the cell images, then
  // the overlay on top. Drawing the labels in the same pass as the background
  // used to hide them behind the (opaque) cell images.
  let under = `<svg width="${canvasW}" height="${canvasH}" xmlns="http://www.w3.org/2000/svg">`;
  under += `<rect width="${canvasW}" height="${canvasH}" fill="#ffffff"/>`;
  for (let r = 0; r < rows.length; r += 1) {
    picked.forEach((col, ci) => {
      if (ci % 2 === 0) return;
      under += `<rect x="${offsets[ci]}" y="${HEADER_H + r * CELL_H}" width="${widthOf(col)}" height="${CELL_H}" fill="#eef2f7"/>`;
    });
  }
  under += '</svg>';

  let svg = `<svg width="${canvasW}" height="${canvasH}" xmlns="http://www.w3.org/2000/svg">`;

  // Row numbers, anchored 1:1 to the detected work rows.
  for (let r = 0; r < rows.length; r += 1) {
    const y = HEADER_H + r * CELL_H;
    svg += `<rect x="0" y="${y}" width="${GUTTER}" height="${CELL_H}" fill="#dbeafe" stroke="#60a5fa" stroke-width="1.5"/>`;
    svg += `<text x="${GUTTER / 2}" y="${y + CELL_H / 2 + 10}" font-size="30" font-weight="bold" fill="#1d4ed8" font-family="monospace" text-anchor="middle">${r + 1}</text>`;
  }

  // Column labels.
  picked.forEach((col, ci) => {
    const x = offsets[ci];
    const cw = widthOf(col);
    const label = col.role === 'app' ? col.appKey : col.role === 'gift' ? 'QUA' : col.role === 'name' ? 'TEN' : col.label || '';
    svg += `<rect x="${x}" y="0" width="${cw}" height="${HEADER_H}" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1"/>`;
    svg += `<text x="${x + cw / 2}" y="${HEADER_H / 2 + 8}" font-size="22" font-weight="bold" fill="#0f172a" font-family="monospace" text-anchor="middle">${String(label).slice(0, 6)}</text>`;
  });

  // Cell borders + a column tag inside every cell.
  //
  // The tags matter: across 14 columns a model loses track of which header it
  // is under and reports values one or two columns off. Printing the app key in
  // every single cell makes each cell self-describing.
  for (let r = 0; r < rows.length; r += 1) {
    picked.forEach((col, ci) => {
      const x = offsets[ci];
      const y = HEADER_H + r * CELL_H;
      const cw = widthOf(col);
      // Strong vertical rules make an oversized digit that crosses the print
      // still read as belonging to the cell it is centred in.
      svg += `<rect x="${x}" y="${y}" width="${cw}" height="${CELL_H}" fill="none" stroke="#64748b" stroke-width="3"/>`;
      const tag = col.role === 'app' ? col.appKey : col.role === 'gift' ? 'QUA' : col.role === 'name' ? 'TEN' : '';
      if (tag) {
        svg += `<text x="${x + 8}" y="${y + 22}" font-size="22" font-weight="bold" fill="#475569" font-family="monospace">${tag}</text>`;
      }
    });
  }
  svg += '</svg>';

  return sharp({
    create: { width: canvasW, height: canvasH, channels: 3, background: '#ffffff' },
  })
    .composite([{ input: Buffer.from(under) }, ...resolved, { input: Buffer.from(svg) }])
    .png()
    .toBuffer();
}

/**
 * Locate the contiguous block of equal-width narrow columns that holds the app
 * columns. The block LENGTH is what identifies the template (10 = old sheet,
 * 12 = new sheet with TE/PV), so callers must not guess it from the total
 * column count — a photo of the old sheet still has ~18 columns because of
 * TT/name/date/VneID/Quà/NPH.
 */
function findAppBlock(table) {
  const narrow = table.cols.filter((c) => c.width < table.width * 0.12 && c.width > 20);
  if (narrow.length < 3) return null;

  const widths = narrow.map((c) => c.width).sort((a, b) => a - b);
  const median = widths[Math.floor(widths.length / 2)];

  // Longest run of consecutive columns whose widths match the median.
  let best = { start: -1, end: -1, len: 0 };
  let runStart = -1;
  for (let i = 0; i < table.cols.length; i += 1) {
    const c = table.cols[i];
    const matches = Math.abs(c.width - median) <= median * 0.2;
    if (matches && runStart < 0) runStart = i;
    if (!matches && runStart >= 0) {
      if (i - runStart > best.len) best = { start: runStart, end: i - 1, len: i - runStart };
      runStart = -1;
    }
  }
  if (runStart >= 0 && table.cols.length - runStart > best.len) {
    best = { start: runStart, end: table.cols.length - 1, len: table.cols.length - runStart };
  }
  if (best.len < 3) return null;

  // The equal-width run usually swallows the blank spacer column(s) printed
  // just before VneID, which would shift every app label to the left. Trim
  // trailing columns whose printed header cell carries no ink at all.
  if (best.end > best.start) {
    let maxInk = 0;
    for (let i = best.start; i <= best.end; i += 1) maxInk = Math.max(maxInk, table.cols[i].headerInk || 0);
    if (maxInk > 0) {
      while (best.end > best.start && (table.cols[best.end].headerInk || 0) < maxInk * 0.25) {
        best.end -= 1;
      }
    }
  }

  best.len = best.end - best.start + 1;
  return best.len >= 3 ? best : null;
}

/**
 * Fallback mapping that needs no model at all.
 *
 * On every template the app columns are printed as one contiguous block of
 * equal-width narrow columns (MB, MSB, MBV, LP, VP, TP, VIB, ...). Everything
 * wider is TT / name / date / gift, so the block can be found geometrically and
 * labelled from the template order.
 */
function inferColumnsStructural(table, templateKeys) {
  const best = findAppBlock(table);
  if (!best) return null;

  // A run can absorb one extra narrow column (the unlabeled gutter before
  // VneID). The template caps how many app columns can exist, so trim.
  if (best.len > templateKeys.length) {
    best = { start: best.start, end: best.start + templateKeys.length - 1, len: templateKeys.length };
  }

  // The template lists app columns in printed order; use as many as we found.
  const keys = templateKeys.slice(0, best.len);
  const tailCount = table.cols.length - 1 - best.end;
  // After the app block the print always ends with VneID / Quà / NPH.
  const tailRoles = tailCount >= 3
    ? { [table.cols.length - 3]: 'app', [table.cols.length - 2]: 'gift', [table.cols.length - 1]: 'nph' }
    : {};

  return table.cols.map((col, index) => {
    const inBlock = index >= best.start && index <= best.end;
    const width = col.width;
    let role = 'other';
    let appKey = null;
    if (inBlock) {
      appKey = keys[index - best.start];
      role = 'app';
    } else if (index === 1 && width > table.width * 0.15) {
      role = 'name';
    } else if (tailRoles[index]) {
      role = tailRoles[index];
      if (role === 'app') appKey = 'VNEID';
    }
    return { ...col, index, label: appKey || '', role, appKey };
  });
}

module.exports = {
  analyzeTable,
  buildHeaderStrip,
  buildRectifiedTable,
  findAppBlock,
  mapColumns,
  inferColumnsStructural,
  canonicalAppKey,
  CELL_W,
  CELL_H,
  GUTTER,
  HEADER_H,
};
