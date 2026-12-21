const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const axios = require('axios');
const Tesseract = require('tesseract.js');
const sharp = require('sharp');
const { APP_KEYS, APP_ALIASES } = require('../utils/constants');
const { getAiConfig } = require('./aiSettings.service');
const rectify = require('./tableRectify.service');

// Tesseract config optimized for handwritten Vietnamese
const TESSERACT_PARAMS = {
  tessedit_pageseg_mode: '6', // Assume a single uniform block of text
  preserve_interword_spaces: '1',
  user_defined_dpi: '300',
};

// Header-agnostic: the model reads the printed labels themselves and returns
// aligned (headers, cells) pairs. No template enumeration — any layout works.
// Kept only as a fallback when a model omits `headers`.
const AI_CELL_KEYS_BY_TEMPLATE = {
  new: ['MB', 'MSB', 'MBV', 'LP', 'VP', 'TP', 'VIB', 'TE', 'PV', 'VIKKI', 'SHB', 'VCB', 'BA', 'EX', 'VNEID'],
  old: ['MB', 'MSB', 'MBV', 'LP', 'VP', 'TP', 'VIB', 'VIKKI', 'SHB', 'VCB', 'VNEID'],
  'te-late': ['MB', 'MSB', 'MBV', 'LP', 'VP', 'TP', 'VIB', 'VIKKI', 'SHB', 'VCB', 'TE', 'VNEID'],
};
const AI_CELL_ORDER = AI_CELL_KEYS_BY_TEMPLATE.new;

// Read the photo in three narrower passes. Each pass repeats TT/TEN so the
// model can anchor rows locally; one wide sheet made counts drift onto the
// wrong name in the lower half of the page.
const APP_READ_GROUPS = [
  ['MB', 'MSB', 'MBV', 'LP', 'VP'],
  ['TP', 'VIB', 'VIKKI', 'SHB', 'VCB'],
  ['VNEID'],
];

const AI_TABLE_PROMPT = `Bạn là chuyên gia OCR bảng chấm công viết tay. Ưu tiên số một: đọc ĐÚNG số ở các cột app và chữ ở cột Quà. Họ tên vẫn cần có trong kết quả (đọc tốt nhất có thể, không cần chính xác tuyệt đối), nhưng TUYỆT ĐỐI không được để phần tên/ngày làm lệch ô số.

Bạn nhận được MỘT ảnh đã được cân chỉnh kích thước/tương phản. Đọc trực tiếp trên ảnh này.

CÁCH TRẢ KẾT QUẢ (quan trọng nhất):
1. "headers" = MẢNG các nhãn TIÊU ĐỀ APP ĐANG CÓ TRONG ẢNH NÀY, đúng thứ tự khung từ trái sang phải. (Ảnh này có thể chỉ chứa MỘT NHÓM cột app, không nhất thiết có MB..VNEID.) KHÔNG gồm TT, TEN, NGAY, Quà, NPH.
2. "cells" = MẢNG số viết tay tương ứng, CÙNG SỐ LƯỢNG PHẦN TỬ VÀ CÙNG THỨ TỰ với headers. Ô trống = "".
3. Không cần biết phiếu là bản nào. Cứ đọc tiêu đề thật trong ảnh rồi ghép từng cặp "tiêu đề ↔ số".
4. Nếu ảnh gồm NHIỀU KHUNG đứng riêng, ảnh đã CẮT BỎ hàng tiêu đề in — chỉ dùng NHÃN ở đầu khung làm chuẩn:
   - Khung "TT": số thứ tự. Khung "TEN": HỌ TÊN (mờ thì ghi "Không rõ tên", KHÔNG để trống). Khung "NGAY": ngày sinh. Khung "QUA": quà (BHĐ, BHX, quà...).
   - Các khung mang nhãn MB, MSB, MBV, LP, VPE, TP, VIB, VK, SH, VC, BA, EX, VNEID... là CỘT APP. Với MỖI DÒNG: "headers" = đúng danh sách nhãn app theo thứ tự khung (KHÔNG gồm TT/TEN/NGAY/QUA/NPH); "cells" = số viết tay trong từng khung ấy, CÙNG SỐ LƯỢNG, ô trống = "".
   - Dùng khung "TT" và các SỐ DÒNG màu xanh ở mép trái MỖI KHUNG làm mốc: số 1 khớp dòng 1, số 2 khớp dòng 2... KHÔNG dời số lên/xuống dòng khác.
   - Mỗi khung APP có 2 ĐƯỜNG ĐỎ DỌC đánh dấu đúng ô của cột đó. Chỉ đọc chữ số có TÂM nằm GIỮA 2 đường đỏ. Số có tâm nằm ngoài đường đỏ thuộc cột bên cạnh — BỎ QUA. Số viết tràn qua đường đỏ nhưng tâm ở trong ô vẫn tính cho cột này.
   - MỖI KHUNG LÀ MỘT CỘT ĐỘC LẬP. TUYỆT ĐỐI không ghép chữ số giữa hai khung, không dời số sang khung khác dù khung trước đó trống (không biến "1" và "5" thành "15", không biến "6" và "15" thành "61"). Tên/ngày/quà phải căn theo CÙNG DÒNG với các số. Thêm "rowIndex" = số TT của dòng đó (hoặc số thứ tự 1..N nếu TT mờ).
5. Nếu ảnh vẫn là ảnh thường có đường đỏ dọc, mỗi số phải nằm giữa hai đường đỏ — bám vào đó để xác định cột.

VÍ DỤ 1 — tiêu đề in: MB | MSB | MBV | LP | VPE | TP | VIB | VK | SH | VC | TE | VNEID. Dòng chỉ có số 7 dưới MSB:
  headers = ["MB","MSB","MBV","LP","VPE","TP","VIB","VK","SH","VC","TE","VNEID"]
  cells   = ["","7","","","","","","","","","",""]

VÍ DỤ 2 — cùng tiêu đề đó, dòng có 6(MB), 8(MBV), 6(LP), 15(VPE), 4(TP), 6(VIB), 7(VK):
  cells   = ["6","","8","6","15","4","6","7","","","",""]

QUY TẮC BẮT BUỘC:
- TUYỆT ĐỐI KHÔNG dồn số sang trái để lấp ô trống. Mỗi tiêu đề in ra có ĐÚNG MỘT phần tử, dù ô đó trống.
- "1" ở LP và "5" ở VPE là HAI phần tử riêng ("1" và "5"), KHÔNG được ghép thành "15". Ngược lại, "15" viết trong MỘT ô là một phần tử "15".
- Nếu ô mờ hoặc không chắc >90% -> vẫn điền số tốt nhất VÀ thêm nhãn tiêu đề cột đó vào uncertainFields (vd "VIB", "TE", "VK").
- Quà: BHĐ, BHX, hoặc chữ bắt đầu bằng "quà" -> giftNotes. Không cho ngày sinh/SDT vào giftNotes.
- Mỗi phần tử JSON = MỘT DÒNG CÓ TÊN, kể cả dòng đó KHÔNG có số và KHÔNG có quà (cells vẫn đầy đủ phần tử, toàn bộ là ""). Bỏ dòng tiêu đề, dòng ghi chú và dòng trắng hoàn toàn. KHÔNG được bỏ dòng chỉ vì ô số trống — điều đó làm lệch tên với các dòng bên dưới.
- Chỉ trả về JSON array hợp lệ, không markdown, không giải thích:
[
  {
    "headers": ["MB","MSB","MBV","LP","VPE","TP","VIB","VK","SH","VC","VNEID"],
    "cells": ["","","","","","","","","","","",""],
    "fullName": "tên đọc được hoặc Không rõ tên",
    "dateOfBirth": "",
    "phone": "",
    "giftNotes": "",
    "partnerName": "",
    "uncertainFields": []
  }
]`;

const AI_VERIFY_PROMPT = `${AI_TABLE_PROMPT}

LẦN ĐỌC KIỂM CHỨNG ĐỘC LẬP: đọc lại TIÊU ĐỀ và từng ô từ đầu, trả về cặp headers/cells cho TOÀN BỘ các dòng. Nếu có khung "TEN" thì đọc lại tên theo từng dòng (mờ thì ghi "Không rõ tên"). Không bỏ dòng, không dồn ô trống. Chỉ ghi số bạn thực sự thấy trong từng ô.`;

const AI_HEADER_POS_PROMPT = `Nhìn HÀNG TIÊU ĐỀ IN ở trên cùng của bảng. Trả về JSON array gồm MỌI CỘT APP từ MB đến hết (gồm cả VNEID nếu có), kể cả cột bên dưới đang trống, mỗi phần tử:
{"label":"nhãn in","x":vị trí TÂM của nhãn tính theo % chiều ngang ảnh, làm tròn số nguyên}
BỎ QUA các cột TT, Họ tên, DD/MM/YYYY, Quà, NPH. Không đọc số viết tay. Giữ đúng thứ tự trái → phải. Chỉ trả về JSON array, không giải thích.`;

const AI_TEXT_PROMPT = 'Đọc nội dung chữ viết tay tiếng Việt trong ảnh. Trả về văn bản thuần, giữ nguyên định dạng dòng. Không suy đoán thông tin mơ. Chỉ trả về nội dung thấy được trong ảnh.';

/** Header cells, laid out numbered, so reading them is a pure transcription. */
const AI_HEADER_STRIP_PROMPT = (count) => `Ảnh gồm ${count} ô vuông, mỗi ô là một tiêu đề cột đã cắt sẵn, phía trên mỗi ô có số đỏ từ 0 đến ${count - 1}.

Đọc CHÍNH XÁC chữ IN trong từng ô và trả về DUY NHẤT JSON:
{"headers":["...", "..."]}

Quy tắc bắt buộc:
- Mảng phải có ĐÚNG ${count} phần tử.
- Phần tử thứ i là chữ trong ô số i.
- Ô trống hoặc không đọc được thì dùng chuỗi rỗng "".
- Chỉ đọc chữ in, bỏ qua chữ viết tay.
- Không thêm, không bớt phần tử.`;

// Re-uploading the same photo (very common when a user retries) should be
// instant. Key by file CONTENT + model + verify mode, with a short TTL.
const OCR_CACHE_TTL_MS = 10 * 60 * 1000;
const ocrCache = new Map();
// Bump this whenever the prompt / preprocessing / mapping changes. Without it,
// a re-uploaded photo keeps returning results from an older, buggy pipeline.
const OCR_PIPELINE_VERSION = '2026-12-04-rule-band-crop-v10';

function getOcrCacheKey(filePath, verify) {
  const config = getAiConfig();
  const hash = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
  return `${hash}:${verify ? 'verify' : 'single'}:${config.model}:${config.apiUrl}:${OCR_PIPELINE_VERSION}`;
}

function readOcrCache(key) {
  const hit = ocrCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > OCR_CACHE_TTL_MS) {
    ocrCache.delete(key);
    return null;
  }
  return hit.value;
}

function writeOcrCache(key, value) {
  ocrCache.set(key, { at: Date.now(), value });
  while (ocrCache.size > 60) {
    ocrCache.delete(ocrCache.keys().next().value);
  }
}

// Force Gemini to fill the exact schema instead of inventing keys such as
// "VPE"/"VK" in the JSON. This fixes structure errors without an extra read.
const AI_ROW_SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      templateVersion: { type: 'STRING' },
      rowIndex: { type: 'STRING' },
      fullName: { type: 'STRING' },
      dateOfBirth: { type: 'STRING' },
      phone: { type: 'STRING' },
      giftNotes: { type: 'STRING' },
      partnerName: { type: 'STRING' },
      headers: {
        type: 'ARRAY',
        items: { type: 'STRING' },
      },
      cells: {
        type: 'ARRAY',
        items: { type: 'STRING' },
      },
      uncertainFields: { type: 'ARRAY', items: { type: 'STRING' } },
    },
    required: ['headers', 'cells', 'fullName', 'dateOfBirth', 'phone', 'giftNotes', 'partnerName', 'uncertainFields'],
  },
};

async function extractTextFromImageLocal(filePath) {
  // Point langPath to backend dir where vie.traineddata is located
  const langPath = path.resolve(__dirname, '..', '..');

  let data;
  try {
    ({ data } = await Tesseract.recognize(filePath, 'vie', {
      langPath,
      logger: () => {},
      // Without this, a corrupt image makes tesseract.js throw from a worker
      // thread and kills the whole backend process.
      errorHandler: (err) => console.warn('Tesseract worker error:', err),
      tessedit_pageseg_mode: TESSERACT_PARAMS.tessedit_pageseg_mode,
      preserve_interword_spaces: TESSERACT_PARAMS.preserve_interword_spaces,
      user_defined_dpi: TESSERACT_PARAMS.user_defined_dpi,
    }));
  } catch (error) {
    console.warn('Local OCR failed:', error.message);
    const wrapped = new Error('Không đọc được ảnh này. Hãy thử ảnh khác hoặc kiểm tra file ảnh.');
    wrapped.status = 400;
    throw wrapped;
  }

  return data?.text || '';
}

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  return 'image/jpeg';
}

/** Detect vertical table grid lines by dark-pixel projection. */
async function detectGridLines(buffer) {
  try {
    const { data, info } = await sharp(buffer).greyscale().raw().toBuffer({ resolveWithObject: true });
    const { width, height, channels } = info;
    const yStart = Math.floor(height * 0.18);
    const yEnd = Math.floor(height * 0.98);
    const counts = new Float32Array(width);

    for (let y = yStart; y < yEnd; y += 1) {
      const rowOffset = y * width * channels;
      for (let x = 0; x < width; x += 1) {
        if (data[rowOffset + x * channels] < 150) counts[x] += 1;
      }
    }

    let mean = 0;
    for (let x = 0; x < width; x += 1) mean += counts[x];
    mean /= width || 1;
    let variance = 0;
    for (let x = 0; x < width; x += 1) variance += (counts[x] - mean) ** 2;
    const std = Math.sqrt(variance / (width || 1));
    const threshold = Math.max(mean + std * 1.6, (yEnd - yStart) * 0.22);

    const peaks = [];
    let start = -1;
    for (let x = 0; x <= width; x += 1) {
      const hit = x < width && counts[x] >= threshold;
      if (hit && start < 0) start = x;
      if (!hit && start >= 0) {
        peaks.push((start + x - 1) / 2);
        start = -1;
      }
    }

    const minGap = Math.max(12, Math.floor(width / 70));
    const lines = [];
    for (const peak of peaks) {
      if (!lines.length || peak - lines[lines.length - 1] > minGap) lines.push(peak);
    }
    return lines.length >= 5 && lines.length <= 24 ? lines : [];
  } catch (error) {
    console.warn('Grid line detection failed:', error.message);
    return [];
  }
}

/** Detect printed horizontal row lines so every strip can show row numbers. */
async function detectHorizontalLines(buffer, { raw = false } = {}) {
  try {
    const { data, info } = await sharp(buffer).greyscale().raw().toBuffer({ resolveWithObject: true });
    const { width, height, channels } = info;
    const xStart = Math.floor(width * 0.05);
    const xEnd = Math.floor(width * 0.95);
    const counts = new Float32Array(height);

    for (let y = 0; y < height; y += 1) {
      const rowOffset = y * width * channels;
      for (let x = xStart; x < xEnd; x += 1) {
        if (data[rowOffset + x * channels] < 150) counts[y] += 1;
      }
    }

    let mean = 0;
    for (let y = 0; y < height; y += 1) mean += counts[y];
    mean /= height || 1;
    let variance = 0;
    for (let y = 0; y < height; y += 1) variance += (counts[y] - mean) ** 2;
    const std = Math.sqrt(variance / (height || 1));
    const threshold = Math.max(mean + std * 1.6, (xEnd - xStart) * 0.18);

    const peaks = [];
    let start = -1;
    for (let y = 0; y <= height; y += 1) {
      const hit = y < height && counts[y] >= threshold;
      if (hit && start < 0) start = y;
      if (!hit && start >= 0) {
        peaks.push((start + y - 1) / 2);
        start = -1;
      }
    }

    const minGap = Math.max(12, Math.floor(height / 90));
    const lines = [];
    for (const peak of peaks) {
      if (!lines.length || peak - lines[lines.length - 1] > minGap) lines.push(peak);
    }
    // The first line after the header band is the BOTTOM of the header row,
    // not the top of work row 1. Drop it or every blue number is shifted +1.
    const dataLines = lines.filter((y) => y >= height * 0.1 && y <= height * 0.96);
    if (raw) return dataLines;
    // Drop table-top and header-bottom lines; then gap 0 is work row 1.
    return dataLines.length > 6 ? dataLines.slice(2) : dataLines;
  } catch (error) {
    console.warn('Horizontal line detection failed:', error.message);
    return [];
  }
}

/**
 * Locate the app-column area using Tesseract on the PRINTED header row.
 * Without this, grid detection also cuts TT / name / date columns and the
 * numbered strips no longer match the app columns.
 */
async function detectAppHeaderBounds(buffer) {
  try {
    const meta = await sharp(buffer).metadata();
    const width = meta.width || 0;
    const height = meta.height || 0;
    const headerHeight = Math.max(60, Math.round(height * 0.16));
    const scaleWidth = Math.min(Math.max(width * 2, 1800), 3000);
    const headerBuffer = await sharp(buffer)
      .extract({ left: 0, top: 0, width, height: headerHeight })
      .resize({ width: scaleWidth, kernel: 'lanczos3' })
      .greyscale()
      .normalize()
      .png()
      .toBuffer();

    const langPath = path.resolve(__dirname, '..', '..');
    const { data } = await Tesseract.recognize(headerBuffer, 'vie', {
      langPath,
      logger: () => {},
      errorHandler: (err) => console.warn('Header OCR worker error:', err),
      tessedit_pageseg_mode: '11',
    });

    const words = data?.words || [];
    const clean = (word) => String(word.text || '').toUpperCase().replace(/[^A-Z0-9]/g, '').trim();
    const scale = width / scaleWidth;
    const mb = words.find((word) => clean(word) === 'MB');
    if (!mb) return null;

    const last = words.find((word) => {
      const text = clean(word);
      return text === 'VNEID' || text === 'QUA' || text === 'NPH';
    });
    const start = Math.max(0, (mb.bbox?.x0 || 0) * scale - 8);
    const end = Math.min(width, last ? (last.bbox?.x1 || width) * scale + 8 : width * 0.86);
    if (end - start < width * 0.25) return null;
    return { start, end };
  } catch (error) {
    console.warn('Header bound detection failed:', error.message);
    return null;
  }
}

/**
 * Rebuild the photo as separate column strips with wide white gaps, each with
 * its own printed header still visible and an index label on top. The vision
 * model can no longer merge two adjacent cells or skip an empty one.
 */
async function buildColumnContactSheet(buffer, lines, options = {}) {
  try {
    if (!lines || lines.length < 5) return null;
    const meta = await sharp(buffer).metadata();
    const width = meta.width || 0;
    const cellW = 110;
    const cellH = 600;
    const gap = 40;
    const labelH = 48;
    const gutter = 20;
    // Crop to the table body only. Stretching a full page height into a strip
    // distorted handwriting ~6x horizontally and caused misreads.
    // Start BELOW the printed header row. On this form the printed headers are
    // misaligned with the data columns (a strip labeled LP shows "MBV" above
    // it), so the model must use our overlaid labels only.
    const cropTop = options.cropTop ?? Math.round(meta.height * 0.17);
    const cropH = Math.max(200, Math.round(meta.height * 0.96) - cropTop);
    const rowLines = Array.isArray(options.rowLines) ? options.rowLines : [];

    // Add a narrow left gutter with row numbers read from the table's printed
    // horizontal lines. This pins every handwritten count to an explicit row.
    const makeStrip = async (crop, guides = null) => {
      const hasRows = rowLines.length >= 5;
      if (!hasRows && !guides) return crop;
      const stripBg = await sharp({
        create: { width: cellW, height: cellH, channels: 3, background: '#ffffff' },
      }).jpeg().toBuffer();
      let svg = `<svg width="${cellW}" height="${cellH}" xmlns="http://www.w3.org/2000/svg">`;
      if (hasRows) {
        for (let r = 0; r < rowLines.length - 1; r += 1) {
          const yMid = (((rowLines[r] + rowLines[r + 1]) / 2 - cropTop) / cropH) * cellH;
          if (yMid < 4 || yMid > cellH - 4) continue;
          svg += `<text x="3" y="${yMid + 5}" font-size="15" font-family="Arial" font-weight="bold" `
            + `fill="#1565c0">${r + 1}</text>`;
        }
      }
      if (guides) {
        const usable = cellW - gutter;
        const x1 = gutter + (guides.left / guides.srcWidth) * usable;
        const x2 = gutter + (guides.right / guides.srcWidth) * usable;
        svg += `<line x1="${x1}" y1="0" x2="${x1}" y2="${cellH}" stroke="#e11d48" stroke-width="3" stroke-opacity="0.9"/>`;
        svg += `<line x1="${x2}" y1="0" x2="${x2}" y2="${cellH}" stroke="#e11d48" stroke-width="3" stroke-opacity="0.9"/>`;
      }
      svg += '</svg>';
      return sharp(stripBg)
        .composite([{ input: crop, left: gutter, top: 0 }, { input: Buffer.from(svg), left: 0, top: 0 }])
        .jpeg({ quality: 92 })
        .toBuffer();
    };

    const crops = [];
    const strips = options.strips || [];

    if (strips.length >= 3) {
      // Explicit strips from AI header detection + grid lines. Every strip is
      // labelled with its real app key or field name, so the model no longer
      // has to guess which column it is looking at.
      for (const strip of strips) {
        const left = Math.max(0, Math.round(strip.left));
        const right = Math.min(width, Math.round(strip.right) - 1);
        const colWidth = right - left;
        if (colWidth < 10) continue;

        // Handwritten digits often cross the printed column line. Give each
        // app strip ~45% padding on both sides, then draw the true cell
        // boundaries in red so the model can use the digit's CENTER.
        const isApp = APP_KEYS.includes(strip.label);
        let cropLeft = left;
        let cropRight = right;
        let guides = null;
        if (isApp) {
          const pad = Math.max(10, Math.round(colWidth * 0.45));
          cropLeft = Math.max(0, left - pad);
          cropRight = Math.min(width, right + pad);
          guides = {
            left: left - cropLeft,
            right: right - cropLeft,
            srcWidth: cropRight - cropLeft,
          };
        }

        const crop = await sharp(buffer)
          .extract({ left: cropLeft, top: cropTop, width: cropRight - cropLeft, height: cropH })
          .resize({ width: cellW - gutter, height: cellH, fit: 'fill' })
          .jpeg({ quality: 92 })
          .toBuffer();
        crops.push({ label: strip.label, buffer: await makeStrip(crop, guides) });
      }
    } else {
      // Fallback for photos without a usable header-position read: keep one
      // separate name strip and index the remaining columns.
      const nameWidth = Math.max(0, Math.round(lines[0]) - 2);
      if (nameWidth >= 24) {
        const nameCrop = await sharp(buffer)
          .extract({ left: 0, top: cropTop, width: nameWidth, height: cropH })
          .resize({ width: cellW - gutter, height: cellH, fit: 'fill' })
          .jpeg({ quality: 92 })
          .toBuffer();
        crops.push({ label: 'TEN', buffer: await makeStrip(nameCrop) });
      }
      for (let i = 0; i < lines.length - 1; i += 1) {
        const left = Math.max(0, Math.round(lines[i]));
        const right = Math.min(width, Math.round(lines[i + 1]));
        const colWidth = right - left;
        if (colWidth < 12) continue;
        const crop = await sharp(buffer)
          .extract({ left, top: cropTop, width: colWidth, height: cropH })
          .resize({ width: cellW - gutter, height: cellH, fit: 'fill' })
          .jpeg({ quality: 92 })
          .toBuffer();
        crops.push({ label: String(i), buffer: await makeStrip(crop) });
      }
    }
    if (crops.length < 5) return null;

    const canvasW = crops.length * (cellW + gap) + gap;
    const canvasH = cellH + labelH + gap;
    const background = await sharp({
      create: { width: canvasW, height: canvasH, channels: 3, background: '#ffffff' },
    }).jpeg().toBuffer();

    const composites = crops.map((item, i) => ({
      input: item.buffer,
      left: gap + i * (cellW + gap),
      top: labelH,
    }));

    let labelSvg = `<svg width="${canvasW}" height="${canvasH}" xmlns="http://www.w3.org/2000/svg">`;
    crops.forEach((item, i) => {
      const label = String(item.label || i).replace(/[<>&]/g, '').slice(0, 8);
      const fontSize = label.length >= 6 ? 20 : label.length >= 4 ? 24 : 28;
      labelSvg += `<text x="${gap + i * (cellW + gap) + cellW / 2}" y="34" `
        + `font-size="${fontSize}" font-family="Arial" font-weight="bold" text-anchor="middle" fill="#d81b60">${label}</text>`;
    });
    labelSvg += '</svg>';
    composites.push({ input: Buffer.from(labelSvg), left: 0, top: 0 });

    return await sharp(background).composite(composites).jpeg({ quality: 92 }).toBuffer();
  } catch (error) {
    console.warn('Column contact sheet failed:', error.message);
    return null;
  }
}

/** Fallback: draw red vertical guides on the original image. */
async function addColumnGuides(buffer, lines) {
  try {
    if (!lines || lines.length < 5) return buffer;
    const { width, height } = await sharp(buffer).metadata();
    const stroke = Math.max(2, Math.round(width / 700));
    const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">`
      + lines.map((x) => `<line x1="${x}" y1="0" x2="${x}" y2="${height}" stroke="#ff2d55" stroke-width="${stroke}" stroke-opacity="0.5"/>`).join('')
      + '</svg>';
    return await sharp(buffer)
      .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
      .jpeg({ quality: 90 })
      .toBuffer();
  } catch (error) {
    console.warn('Column guide overlay failed:', error.message);
    return buffer;
  }
}

/**
 * Speed-optimized single-image preprocessing.
 */
async function prepareImageForAi(filePath, { plain = false, bounds = null, group = null } = {}) {
  try {
    const meta = await sharp(filePath, { failOn: 'none' }).metadata();
    const width = meta.width || 0;
    // Keep colour: grid lines and pen strokes are easier to separate than in
    // a flattened grayscale image. 2200px is sharp without the 3000px payload.
    const targetWidth = Math.min(Math.max(width || 1800, 1800), 2200);

    const base = await sharp(filePath, { failOn: 'none' })
      .resize({ width: targetWidth, kernel: 'lanczos3' })
      .normalize()
      .sharpen({ sigma: 0.8 })
      .jpeg({ quality: 90 })
      .toBuffer();

    // Header-position call needs the untouched photo, not the column strips.
    if (plain) {
      return { label: 'Ảnh gốc đã cân chỉnh', mimeType: 'image/jpeg', buffer: base };
    }

    let lines = [];
    let strips = null;
    const gridLines = await detectGridLines(base);
    const detectedRows = await detectHorizontalLines(base);
    const rowGap = detectedRows.length > 1 ? detectedRows[1] - detectedRows[0] : 60;
    const dataTop = detectedRows.length ? Math.round(Math.max(0, detectedRows[0] - rowGap)) : 0;
    const rowLines = detectedRows.length ? [dataTop, ...detectedRows] : [];

    if (bounds?.lines?.length >= 5) {
      // Snap every app strip to the table's printed grid lines, not to the
      // midpoint between header labels.
      lines = bounds.lines.filter((x) => Number.isFinite(x) && x >= 0 && x <= targetWidth);
      const appLabels = bounds.labels || [];
      const cells = bounds.cells?.length
        ? bounds.cells
        : appLabels.map((label, i) => ({ label, left: lines[i], right: lines[i + 1] }));
      strips = [];

      const appLeft = cells[0]?.left ?? lines[0];
      const appRight = cells[cells.length - 1]?.right ?? lines[lines.length - 1];
      const leftGrid = gridLines.filter((x) => x < appLeft - 8).sort((a, b) => a - b);
      if (leftGrid.length >= 3) {
        strips.push({ left: 0, right: leftGrid[1], label: 'TT' });
        strips.push({ left: leftGrid[1], right: leftGrid[2], label: 'TEN' });
        strips.push({ left: leftGrid[2], right: appLeft, label: 'NGAY' });
      } else {
        strips.push({ left: 0, right: appLeft, label: 'TEN' });
      }

      for (const cell of cells) {
        strips.push({ left: cell.left, right: cell.right, label: cell.label });
      }

      const rightGrid = gridLines.filter((x) => x >= appRight - 25).sort((a, b) => a - b);
      strips.push({
        left: rightGrid[0] || appRight,
        right: rightGrid[1] || Math.min(targetWidth, appRight + 180),
        label: 'QUA',
      });
    }

    if (lines.length < 5) {
      lines = gridLines.length ? gridLines : await detectGridLines(base);
      const effectiveBounds = bounds || await detectAppHeaderBounds(base);
      if (effectiveBounds && lines.length) {
        lines = lines.filter((x) => x >= effectiveBounds.start - 12 && x <= effectiveBounds.end + 12);
        if (!lines.length || lines[0] > effectiveBounds.start + 30) lines.unshift(effectiveBounds.start);
        if (lines[lines.length - 1] < effectiveBounds.end - 30) lines.push(effectiveBounds.end);
      }
    }
    if (Array.isArray(group) && group.length && strips?.length) {
      // Repeat TT/TEN in every pass so rows can be merged by rowIndex.
      const keep = new Set(['TT', 'TEN', ...group]);
      if (group.includes('MB')) keep.add('NGAY');
      if (group.includes('VNEID')) keep.add('QUA');
      const grouped = strips.filter((strip) => keep.has(strip.label));
      if (grouped.length >= 4) strips = grouped;
    }

    const separated = await buildColumnContactSheet(base, lines, { strips, rowLines, cropTop: dataTop });
    const buffer = separated || await addColumnGuides(base, lines);

    return {
      label: separated
        ? `Các cột đã tách riêng, dán nhãn ${group ? group.join('/') : 'TT/TEN/NGAY/QUA + app'} — mỗi khung là một ô độc lập`
        : 'Ảnh phiếu đã cân chỉnh (có đường kẻ dọc hỗ trợ)',
      mimeType: 'image/jpeg',
      buffer,
    };
  } catch (error) {
    console.warn('Image preprocessing failed, using raw file:', error.message);
    return {
      label: 'Ảnh gốc',
      mimeType: getMimeType(filePath),
      buffer: fs.readFileSync(filePath),
    };
  }
}

/** Lightweight quality hint so the UI can advise re-taking a bad photo. */
async function getImageQuality(filePath) {
  try {
    const image = sharp(filePath, { failOn: 'none' });
    const [meta, stats] = await Promise.all([image.metadata(), image.stats()]);
    const contrast = Number((stats.channels?.[0]?.stdev || 0).toFixed(1));
    let warning = '';
    if ((meta.width || 0) < 1200 || (meta.height || 0) < 800) {
      warning = 'Ảnh quá nhỏ hoặc bị cắt cục bộ — AI rất dễ dồn số sang ô bên cạnh. Hãy tải ảnh gốc toàn bộ phiếu (tối thiểu 1200px), đừng gửi ảnh chụp màn hình/cắt cục bộ.';
    } else if (contrast < 18) {
      warning = 'Ảnh có vẻ mờ hoặc thiếu tương phản — nên chụp lại thẳng, đủ sáng và lấy nét vào bảng.';
    }
    return { width: meta.width || 0, height: meta.height || 0, contrast, warning };
  } catch {
    return null;
  }
}

/** Reject obviously invalid uploads before handing them to the OCR worker. */
function validateImageFile(filePath) {
  const fd = fs.openSync(filePath, 'r');
  let header;
  try {
    header = Buffer.alloc(12);
    fs.readSync(fd, header, 0, 12, 0);
  } finally {
    fs.closeSync(fd);
  }

  const isPng = header.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isJpeg = header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  const isWebp = header.subarray(0, 4).toString('ascii') === 'RIFF'
    && header.subarray(8, 12).toString('ascii') === 'WEBP';
  const isGif = header.subarray(0, 3).toString('ascii') === 'GIF';

  if (!isPng && !isJpeg && !isWebp && !isGif) {
    const error = new Error('File ảnh không hợp lệ. Vui lòng dùng ảnh JPG, PNG, WEBP hoặc GIF.');
    error.status = 400;
    throw error;
  }
}

/**
 * Detect which AI API format to use based on the URL.
 * - OpenAI Responses API: /v1/responses
 * - OpenAI Chat Completions: /v1/chat/completions
 * - Google Gemini: /v1beta/models/.../generateContent
 */
function detectApiFormat(url, provider) {
  if (['openai-responses', 'openai-chat', 'gemini', 'ollama'].includes(provider)) return provider;

  const lower = (url || '').toLowerCase();
  if (lower.includes(':11434') || lower.includes('ollama')) return 'ollama';
  if (lower.includes('/v1/responses')) return 'openai-responses';
  if (lower.includes('/chat/completions')) return 'openai-chat';
  if (lower.includes('generativelanguage.googleapis.com') || lower.includes('/generatecontent')) return 'gemini';
  return 'openai-responses'; // default
}

/**
 * Parse AI response that may contain markdown code fences or extra prose.
 */
function extractJsonArray(rawText) {
  if (!rawText) return null;

  try {
    const parsed = JSON.parse(rawText.trim());
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // continue
  }

  // Handle ```json fences
  const fenceMatch = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    try {
      const parsed = JSON.parse(fenceMatch[1].trim());
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // continue
    }
  }

  // Handle JSON array embedded in prose
  const arrayMatch = rawText.match(/\[[\s\S]*\]/);
  if (arrayMatch) {
    try {
      const parsed = JSON.parse(arrayMatch[0]);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // continue
    }
  }

  return null;
}

function markUncertain(list, field) {
  const value = String(field || '').trim();
  if (value && !list.includes(value)) list.push(value);
}

/**
 * AI sometimes returns "1,0", "10 đ", " 7 " etc. Counts must be plain
 * integers; anything unusual is kept but flagged for human review.
 */
function sanitizeCount(value, canonical, uncertain) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) {
    markUncertain(uncertain, canonical);
    return '';
  }
  const num = Number(digits);
  if (num > 999) {
    markUncertain(uncertain, `Số bất thường: ${canonical}`);
    return '';
  }
  if (digits !== raw) markUncertain(uncertain, canonical);
  return String(num);
}

/**
 * Normalize AI-returned rows to match the internal citizen shape.
 * Crucially, uncertainFields from the model are PRESERVED (they used to be
 * thrown away), so the UI can highlight cells that need a human check.
 */
function normalizeAiRows(rows) {
  if (!Array.isArray(rows)) return [];

  return rows
    .map((row) => {
      const appUsage = Object.fromEntries(APP_KEYS.map((k) => [k, '']));
      const cells = Array.isArray(row.cells) ? row.cells : null;
      const headers = Array.isArray(row.headers) ? row.headers : null;
      const rawUsage = row.appUsage && typeof row.appUsage === 'object' ? row.appUsage : null;

      const uncertain = (Array.isArray(row.uncertainFields) ? row.uncertainFields : [])
        .map((field) => {
          const text = String(field).trim();
          const upper = text.toUpperCase();
          return APP_ALIASES[upper] || text;
        })
        .filter(Boolean);

      if (headers && cells && headers.length === cells.length) {
        // BEST PATH: trust the header labels read from the photo itself.
        headers.forEach((rawHeader, index) => {
          const upper = String(rawHeader || '').toUpperCase().trim();
          const canonical = APP_ALIASES[upper] || upper;
          if (APP_KEYS.includes(canonical)) {
            const cleaned = sanitizeCount(cells[index], canonical, uncertain);
            if (cleaned) appUsage[canonical] = cleaned;
          }
        });
      } else {
        // Fallback for models that omit headers: guess by known template.
        const template = String(row.templateVersion || '').trim().toLowerCase();
        const keysForTemplate = AI_CELL_KEYS_BY_TEMPLATE[template] || AI_CELL_ORDER;
        if (cells && cells.length >= keysForTemplate.length) {
          keysForTemplate.forEach((key, index) => {
            const cleaned = sanitizeCount(cells[index], key, uncertain);
            if (cleaned) appUsage[key] = cleaned;
          });
        } else if (rawUsage) {
          for (const [key, value] of Object.entries(rawUsage)) {
            const upper = key.toUpperCase().trim();
            const canonical = APP_ALIASES[upper] || upper;
            if (APP_KEYS.includes(canonical) && value !== null && value !== undefined) {
              const cleaned = sanitizeCount(value, canonical, uncertain);
              if (cleaned) appUsage[canonical] = cleaned;
            }
          }
        }
      }

      return {
        templateVersion: String(row.templateVersion || '').trim().toLowerCase(),
        rowIndex: String(row.rowIndex || '').trim(),
        fullName: String(row.fullName || '').trim(),
        dateOfBirth: String(row.dateOfBirth || '').trim(),
        phone: String(row.phone || '').trim(),
        notes: '',
        giftNotes: String(row.giftNotes || '').trim(),
        partnerName: String(row.partnerName || '').trim(),
        appUsage,
        uncertainFields: uncertain,
      };
    })
    .filter((row) => row.fullName || Object.values(row.appUsage).some(Boolean) || row.giftNotes || row.partnerName);
}

const COMPARED_TEXT_FIELDS = ['templateVersion', 'fullName', 'dateOfBirth', 'giftNotes', 'partnerName'];

/**
 * Compare two independent AI reads of the same image. Any disagreement is
 * marked as uncertain on the primary row instead of being silently accepted.
 */
function reconcileAiRows(primary, secondary) {
  const mismatches = [];
  let compared = 0;

  const max = Math.max(primary.length, secondary.length);
  for (let i = 0; i < max; i += 1) {
    const a = primary[i];
    const b = secondary[i];
    if (!a || !b) {
      mismatches.push(`Dòng ${i + 1}: chỉ xuất hiện ở một lần đọc`);
      if (a) markUncertain(a.uncertainFields, 'fullName');
      compared += 1;
      continue;
    }

    for (const field of COMPARED_TEXT_FIELDS) {
      compared += 1;
      if ((a[field] || '') !== (b[field] || '')) {
        markUncertain(a.uncertainFields, field);
        mismatches.push(`Dòng ${i + 1}: ${field}`);
      }
    }
    for (const key of APP_KEYS) {
      compared += 1;
      if ((a.appUsage[key] || '') !== (b.appUsage[key] || '')) {
        markUncertain(a.uncertainFields, key);
        mismatches.push(`Dòng ${i + 1}: ${key}`);
      }
    }
  }

  const agreement = compared
    ? Math.max(0, Number((((compared - mismatches.length) / compared) * 100).toFixed(1)))
    : 100;

  return { mismatches, mismatchCount: mismatches.length, compared, agreement };
}

/**
 * Call AI vision API and return raw text response.
 * Supports OpenAI Responses API, OpenAI Chat Completions, and Google Gemini.
 * If the configured Gemini model is retired (404) or overloaded (503),
 * automatically retries with known-good fallback models.
 */
const GEMINI_FALLBACK_MODELS = [
  'gemini-3.5-flash',
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-flash-latest',
];

function modelNameFromUrl(apiUrl) {
  const match = String(apiUrl || '').match(/models\/([^:]+):/);
  return match ? match[1] : '';
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function postGemini(apiUrl, apiKey, payload, timeout = 90000) {
  const urlWithKey = apiUrl.includes('?key=') ? apiUrl : `${apiUrl}${apiUrl.includes('?') ? '&' : '?'}key=${apiKey}`;
  let lastError = null;
  // Retry overloaded/busy models (503/429) up to 2 attempts with backoff
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      return await axios.post(urlWithKey, payload, {
        headers: { 'Content-Type': 'application/json' },
        timeout,
      });
    } catch (error) {
      lastError = error;
      const status = error.response?.status;
      if (![429, 503].includes(status) || attempt === 2) throw error;
      await sleep(2000);
    }
  }
  throw lastError;
}

/**
 * Local, free OCR through Ollama (e.g. qwen3-vl:2b). No API key, no quota.
 * Uses /api/chat with an inline base64 image and JSON-mode output.
 */
async function callOllamaVision({ apiUrl, model, prompt, imageBase64, jsonSchema, timeout }) {
  const base = String(apiUrl || 'http://127.0.0.1:11434')
    .replace(/\/+$/, '')
    .replace(/\/api\/(chat|generate)$/i, '')
    .replace(/\/v1$/i, '');

  try {
    await axios.get(`${base}/api/version`, { timeout: 4000 });
  } catch (error) {
    const err = new Error(
      'Ollama chưa chạy. Mở Ollama (hoặc chạy "ollama serve") rồi thử lại. Nếu chưa có model, chạy "ollama pull qwen3-vl:2b".'
    );
    err.status = 503;
    throw err;
  }

  const payload = {
    model,
    stream: false,
    // Ollama's structured-output mode: forces valid JSON, no markdown fences.
    ...(jsonSchema ? { format: 'json' } : {}),
    options: {
      temperature: 0,
      num_ctx: 8192,
      num_predict: 4096,
    },
    messages: [
      {
        role: 'user',
        content: prompt,
        images: [imageBase64],
      },
    ],
  };

  let lastError = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const response = await axios.post(`${base}/api/chat`, payload, {
        headers: { 'Content-Type': 'application/json' },
        timeout: timeout || 180000,
        maxBodyLength: Infinity,
        maxContentLength: Infinity,
      });
      const text = response.data?.message?.content || '';
      if (!text.trim()) throw new Error('Ollama trả về nội dung rỗng.');
      return text;
    } catch (error) {
      lastError = error;
      const status = error.response?.status;
      // 404 = model not pulled yet → tell the user exactly what to run.
      if (status === 404) {
        const detail = JSON.stringify(error.response?.data || {}).slice(0, 300);
        const err = new Error(
          `Ollama chưa có model "${model}". Chạy: ollama pull ${model}  (${detail})`
        );
        err.status = 503;
        throw err;
      }
      if (attempt === 2) break;
      await sleep(1500);
    }
  }

  throw new Error(`Gọi Ollama thất bại: ${lastError?.message || 'không rõ lỗi'}`);
}

async function callAiVision(filePath, prompt, { jsonSchema = null, timeout = 90000, plain = false, bounds = null, group = null, imageOverride = null } = {}) {
  const config = getAiConfig();
  const apiUrl = config.apiUrl || 'https://api.openai.com/v1/responses';
  const apiFormat = detectApiFormat(apiUrl, config.provider);
  const model = config.model || 'gpt-4.1-mini';

  if (!config.apiKey && apiFormat !== 'ollama') {
    throw new Error('Chưa cấu hình khóa AI. Vào Cài đặt → Khóa AI để nhập API key.');
  }

  // `imageOverride` lets callers hand in an already-built image (e.g. the
  // rectified table or a header band) instead of the preprocessed photo.
  const image = imageOverride
    ? { buffer: imageOverride.buffer, mimeType: imageOverride.mimeType || 'image/jpeg' }
    : await prepareImageForAi(filePath, { plain, bounds, group });
  const imageBase64 = image.buffer.toString('base64');

  if (apiFormat === 'ollama') {
    return callOllamaVision({ apiUrl, model, prompt, imageBase64, jsonSchema, timeout });
  }

  if (apiFormat === 'gemini') {
    // Google Gemini format
    const payload = {
      contents: [
        {
          parts: [
            { text: prompt },
            { inlineData: { mimeType: image.mimeType, data: imageBase64 } },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingBudget: 0 },
        ...(jsonSchema ? { responseSchema: jsonSchema } : {}),
      },
    };

    // Build candidate list: configured model first, then fallbacks
    // (Google retires old models like gemini-2.0-flash → HTTP 404).
    const candidates = [];
    const configuredModel = modelNameFromUrl(apiUrl) || model;
    if (configuredModel && !GEMINI_FALLBACK_MODELS.includes(configuredModel)) {
      candidates.push(configuredModel);
    }
    candidates.push(...GEMINI_FALLBACK_MODELS.filter((m) => m !== configuredModel));

    let lastError = null;
    for (const candidate of candidates) {
      const candidateUrl = `https://generativelanguage.googleapis.com/v1beta/models/${candidate}:generateContent`;
      try {
        const response = await postGemini(candidateUrl, config.apiKey, payload, timeout);
        const parts = response.data?.candidates?.[0]?.content?.parts || [];
        const text = parts.map((p) => p.text || '').join('\n');
        if (candidate !== configuredModel) {
          console.warn(`Gemini model "${configuredModel}" failed (${lastError?.status}); used fallback "${candidate}".`);
        }
        return text;
      } catch (error) {
        const status = error.response?.status;
        lastError = { status, message: error.message };
        if (status === 400) {
          console.warn('Gemini 400 details:', JSON.stringify(error.response?.data || {}).slice(0, 1200));
        }
        // 404 = model retired, 503/429 = overloaded, 400 = the current model
        // rejects this request → try the next known-good model.
        if (![400, 404, 503, 429].includes(status)) throw error;
      }
    }

    const error = new Error(
      `Không gọi được AI (model ${configuredModel} lỗi ${lastError?.status || 'không rõ'} và các model dự phòng cũng quá tải). Thử lại sau ít phút.`
    );
    error.status = 502;
    throw error;
  }

  if (apiFormat === 'openai-chat') {
    // OpenAI Chat Completions API format (also compatible with many other providers)
    const payload = {
      model,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            {
              type: 'image_url',
              image_url: { url: `data:${image.mimeType};base64,${imageBase64}` },
            },
          ],
        },
      ],
      temperature: 0.1,
      max_tokens: 4000,
    };

    const response = await axios.post(apiUrl, payload, {
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      timeout,
    });

    return response.data?.choices?.[0]?.message?.content || '';
  }

  // Default: OpenAI Responses API format
  const payload = {
    model,
    input: [
      {
        role: 'user',
        content: [
          { type: 'input_text', text: prompt },
          {
            type: 'input_image',
            image_url: `data:${image.mimeType};base64,${imageBase64}`,
          },
        ],
      },
    ],
  };

  const response = await axios.post(apiUrl, payload, {
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
    },
    timeout: 120000,
  });

  return response.data?.output_text || '';
}

/**
 * Ask the model where the printed app headers sit (x percentage). This is a
 * plain, unpreprocessed image — the column-strip image would hide the headers.
 */
async function detectAppBoundsWithAi(filePath) {
  try {
    const raw = await callAiVision(filePath, AI_HEADER_POS_PROMPT, {
      plain: true,
      timeout: 30000,
    });
    const items = extractJsonArray(raw);
    if (!Array.isArray(items) || items.length < 3) return null;

    // Gemini often answers on a 0–1000 grid instead of 0–100 even when asked
    // for percent ("MB":463). Accept both scales, otherwise every value is
    // filtered out and we silently fall back to the broken grid splitter.
    const rawXs = items.map((item) => Number(item?.x)).filter((x) => Number.isFinite(x) && x >= 0);
    if (rawXs.length < 3) return null;
    const divisor = Math.max(...rawXs) <= 100 ? 100 : 1000;

    const parsed = items.map((item) => {
      const rawX = Number(item?.x);
      const label = String(item?.label || '').toUpperCase().trim();
      const canonical = APP_ALIASES[label] || label;
      if (!Number.isFinite(rawX) || !APP_KEYS.includes(canonical)) return null;
      return { label: canonical, x: (rawX / divisor) * 100 };
    }).filter(Boolean).sort((a, b) => a.x - b.x);
    if (parsed.length < 3) return null;

    const meta = await sharp(filePath, { failOn: 'none' }).metadata();
    const width = Math.min(Math.max(meta.width || 1800, 1800), 2200);
    const centers = parsed.map((item) => (item.x / 100) * width);

    // Snap each header centre to the nearest pair of PRINTED grid lines.
    // Midpoint boundaries let a digit written near a line leak into the
    // adjacent app strip — the main cause of the remaining ghost numbers.
    const base = await sharp(filePath, { failOn: 'none' })
      .resize({ width, kernel: 'lanczos3' })
      .normalize()
      .sharpen({ sigma: 0.8 })
      .jpeg({ quality: 90 })
      .toBuffer();
    const grid = (await detectGridLines(base)).filter((x) => x >= 0 && x <= width).sort((a, b) => a - b);

    const cells = parsed.map((item, index) => {
      const center = centers[index];
      const left = grid.filter((x) => x <= center + 2).pop() ?? center - 28;
      const right = grid.find((x) => x > center - 2) ?? center + 28;
      return { label: item.label, left, right };
    }).filter((cell) => cell.right - cell.left >= 15);
    if (cells.length < 3) return null;

    const lines = [cells[0].left];
    cells.forEach((cell) => lines.push(cell.right));
    const start = Math.max(0, lines[0]);
    const end = Math.min(width, lines[lines.length - 1]);
    if (end - start < width * 0.2) return null;
    return {
      start,
      end,
      lines,
      labels: cells.map((cell) => cell.label),
      cells,
    };
  } catch (error) {
    console.warn('AI header bounds failed:', error.message, JSON.stringify(error.response?.data || {}));
    return null;
  }
}

/**
 * Merge the three narrow app-group reads by TT row number. Names/gifts come
 * from the left/right passes; every app value keeps its own column key.
 */
function mergeGroupRows(results) {
  const merged = new Map();

  for (const result of results) {
    let order = 0;
    for (const row of result.rows || []) {
      order += 1;
      const parsed = parseInt(String(row.rowIndex || '').replace(/[^\d]/g, ''), 10);
      const key = Number.isInteger(parsed) && parsed > 0 && parsed <= 60 ? parsed : order;
      if (!merged.has(key)) {
        merged.set(key, {
          templateVersion: '',
          rowIndex: String(key),
          fullName: '',
          dateOfBirth: '',
          phone: '',
          notes: '',
          giftNotes: '',
          partnerName: '',
          appUsage: Object.fromEntries(APP_KEYS.map((k) => [k, ''])),
          uncertainFields: [],
        });
      }
      const target = merged.get(key);
      if (!target.fullName && row.fullName) target.fullName = row.fullName;
      if (!target.dateOfBirth && row.dateOfBirth) target.dateOfBirth = row.dateOfBirth;
      if (!target.giftNotes && row.giftNotes) target.giftNotes = row.giftNotes;
      if (!target.partnerName && row.partnerName) target.partnerName = row.partnerName;
      for (const appKey of APP_KEYS) {
        const value = row.appUsage?.[appKey];
        if (value) target.appUsage[appKey] = value;
      }
      for (const field of row.uncertainFields || []) {
        if (!target.uncertainFields.includes(field)) target.uncertainFields.push(field);
      }
    }
  }

  return [...merged.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, row]) => row);
}

/** Template print order for the old (10 app) and new (12 app) sheets. */
const APP_ORDER_OLD = ['MB', 'MSB', 'MBV', 'LP', 'VP', 'TP', 'VIB', 'VIKKI', 'SHB', 'VCB'];
const APP_ORDER_NEW = ['MB', 'MSB', 'MBV', 'LP', 'VP', 'TP', 'VIB', 'TE', 'PV', 'VIKKI', 'SHB', 'VCB'];

const AI_RECTIFIED_PROMPT = `Ảnh là bảng chấm công đã được cắt lại thành lưới đều.
- Hàng trên cùng (nền xám) là TÊN CỘT.
- Cột xanh bên trái là SỐ THỨ TỰ HÀNG.
- Mỗi ô vuông có chữ NHỎ MÀU XÁM ở góc trên bên trái ghi TÊN CỘT của chính ô đó.
- Mỗi ô có thể chứa MỘT số viết tay, hoặc để trống.

Đọc các số viết tay và trả về DUY NHẤT JSON:
{"rows":[{"row":1,"name":"Nguyễn Văn A","gift":"BHĐ","values":{"LP":1}},{"row":3,"name":"Trần Thị B","gift":"","values":{"LP":3,"VP":1}}]}

Quy tắc bắt buộc:
- "row" là số ghi trong cột xanh bên trái.
- Key trong "values" là TÊN CỘT ghi ngay trong ô đó (chữ xám góc trên trái), KHÔNG phải cột bên cạnh.
- "name" là chữ viết tay trong cột TEN (cột rộng thứ hai). Chép đúng như nhìn thấy, không sửa chính tả, không đoán. Không đọc được thì để "".
- "gift" là chữ trong cột QUA (ví dụ BHĐ, BHX, BHĐX). Chép đúng chữ nhìn thấy. Ô trống thì để "". KHÔNG lấy số ở cột VNEID làm quà.
- CHỈ ghi ô có số. Bỏ qua ô trống, không ghi 0.
- Giá trị là số nguyên, không kèm chữ.
- Không bịa số không nhìn thấy trong ảnh.`;

/**
 * Reading one app column at a time removes the last source of column drift:
 * the model never sees a neighbouring column, so an oversized handwritten
 * digit simply cannot be attributed to it. Costs one small call per column.
 */
function aiColumnPrompt(key, rowCount) {
  return `Ảnh là một cột duy nhất của bảng chấm công (${key}), cộng với cột TEN rộng và cột QUA. Cột xanh bên trái là số hàng 1-${rowCount}.

Trả về DUY NHẤT JSON:
{"names":{"1":"Họ tên"},"gifts":{"1":"BHĐ"},"values":{"1":3,"4":7}}

Quy tắc:
- "values": CHỈ số viết tay trong cột ${key}. Bỏ hàng trống. Không đọc cột TEN hay QUA.
- "names": chữ trong cột TEN, chép nguyên, không đoán; ô trống thì bỏ qua.
- "gifts": chữ trong cột QUA (BHĐ, BHX...); ô trống thì bỏ qua.
- Key là số hàng (chuỗi), value là số nguyên.`;
}

function parseRectifiedResult(rawText) {
  if (!rawText) return null;
  let text = String(rawText).trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * Persist the rectified grid so the UI can show it next to the number table.
 * The grid is the exact image the model read, so a mismatch the user sees on
 * screen is a mismatch in the data — no mental re-mapping of a skewed photo.
 */
async function saveRectifiedGrid(imageBuffer) {
  const hash = crypto.createHash('sha256').update(imageBuffer).digest('hex').slice(0, 20);
  const dir = path.resolve(process.cwd(), '..', 'uploads', 'rectified');
  await fs.promises.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${hash}.png`);
  await fs.promises.writeFile(file, imageBuffer);

  // Keep the folder bounded — these are throwaway review images, not archives.
  try {
    const names = await fs.promises.readdir(dir);
    if (names.length > 40) {
      const stats = await Promise.all(
        names.map(async (name) => ({ name, at: (await fs.promises.stat(path.join(dir, name))).mtimeMs })),
      );
      stats.sort((a, b) => a.at - b.at);
      await Promise.all(
        stats.slice(0, stats.length - 40).map((item) => fs.promises.unlink(path.join(dir, item.name)).catch(() => {})),
      );
    }
  } catch {
    // Pruning is best-effort; never fail a read because of housekeeping.
  }

  return `/uploads/rectified/${hash}.png`;
}

/**
 * Rebuild the sheet on a uniform grid, then read it. Every column is cut by the
 * detected printed rule, so a digit physically cannot be reported under the
 * wrong app — which is the failure mode that made earlier attempts unusable.
 */
async function extractRowsRectified(filePath) {
  const source = await sharp(filePath)
    .rotate()
    .resize({ width: 1800, withoutEnlargement: false })
    .jpeg({ quality: 94 })
    .toBuffer();

  const table = await rectify.analyzeTable(source);
  if (!table || table.rows.length < 3 || table.cols.length < 5) return null;

  // Column roles. The geometric rule is free and correct for both known
  // templates, so only pay for a header read when the block length is unusual.
  // The template is chosen by how many app columns were actually found: the old
  // sheet has 10 (no TE/PV), the new one 12. Total column count is NOT a
  // reliable signal — both templates end with TT/name/date/VneID/Quà/NPH.
  const block = rectify.findAppBlock(table);
  const structuralKeys = block && block.len >= 11 ? APP_ORDER_NEW : APP_ORDER_OLD;
  let mapped = rectify.inferColumnsStructural(table, structuralKeys);

  if (!mapped) {
    try {
      const strip = await rectify.buildHeaderStrip(source, table);
      const raw = await callAiVision(filePath, AI_HEADER_STRIP_PROMPT(table.cols.length), {
        imageOverride: { buffer: strip, mimeType: 'image/png' },
        timeout: 120000,
      });
      const parsed = parseRectifiedResult(raw);
      const labels = Array.isArray(parsed?.headers) ? parsed.headers : null;
      if (labels && labels.length >= table.cols.length * 0.8) {
        const candidate = rectify.mapColumns(labels, table.cols);
        if (candidate.filter((c) => c.role === 'app').length >= 3) mapped = candidate;
      }
    } catch (error) {
      console.warn('Header label read failed, using geometric mapping:', error.message);
    }
  }
  if (!mapped) return null;

  const image = await rectify.buildRectifiedTable(source, table, mapped);
  if (!image) return null;

  const byRow = new Map();
  const touch = (rowNo) => {
    const key = String(rowNo || '').trim();
    if (!key || !/^\d+$/.test(key)) return null;
    if (!byRow.has(key)) byRow.set(key, { rowIndex: key, fullName: '', giftNotes: '', appUsage: {}, uncertainFields: [] });
    return byRow.get(key);
  };

  // Primary path: one narrow read per app column. The model sees the blue row
  // numbers, the wide name column, the QUA column and ONLY this app column, so
  // an oversized digit can no longer be credited to its neighbour. Two calls
  // at a time keeps Gemini's rate limit happy while staying fast.
  // VNEID pays 0 and on these forms its cell often holds the handwritten word
  // "Sai" (wrong), which the model turns into a fake number. Skip that column.
  const apps = mapped.filter(
    (col) => col.role === 'app' && col.appKey && col.appKey !== 'VNEID' && (col.dataInk ?? 999) > 40,
  );
  let failedColumns = 0;
  let cursor = 0;
  const readColumn = async (appCol) => {
    const picked = mapped.filter((col) => col.role === 'name' || col.role === 'gift' || col === appCol);
    const colImage = await rectify.buildRectifiedTable(source, table, picked);
    if (!colImage) throw new Error('empty column image');
    const raw = await callAiVision(filePath, aiColumnPrompt(appCol.appKey, table.rows.length), {
      imageOverride: { buffer: colImage, mimeType: 'image/png' },
      timeout: 120000,
    });
    const parsed = parseRectifiedResult(raw);
    if (!parsed) throw new Error('no JSON from column read');

    for (const [rowNo, value] of Object.entries(parsed.values || {})) {
      const target = touch(rowNo);
      if (!target) continue;
      const cleaned = sanitizeCount(value, appCol.appKey, []);
      if (cleaned) target.appUsage[appCol.appKey] = cleaned;
    }
    for (const [rowNo, name] of Object.entries(parsed.names || {})) {
      const target = touch(rowNo);
      if (target && name) target.fullName = String(name).trim();
    }
    for (const [rowNo, gift] of Object.entries(parsed.gifts || {})) {
      const target = touch(rowNo);
      if (target && gift) target.giftNotes = String(gift).trim();
    }
  };

  const workers = Array.from({ length: Math.min(2, apps.length) }, async () => {
    while (cursor < apps.length) {
      const appCol = apps[cursor];
      cursor += 1;
      try {
        await readColumn(appCol);
      } catch (error) {
        failedColumns += 1;
        console.warn(`Column ${appCol.appKey} read failed:`, error.message);
      }
    }
  });
  await Promise.all(workers);

  // One full-grid read serves two purposes: an independent cross-check that
  // highlights disputed cells in yellow, and a fallback when per-column reads
  // mostly fail. Accept both known JSON shapes.
  const absorbInto = (target, raw) => {
    const parsed = parseRectifiedResult(raw);
    if (!parsed) return false;
    const get = (rowNo) => {
      const key = String(rowNo || '').trim();
      if (!key || !/^\d+$/.test(key)) return null;
      if (!target.has(key)) target.set(key, { rowIndex: key, fullName: '', giftNotes: '', appUsage: {}, uncertainFields: [] });
      return target.get(key);
    };
    if (Array.isArray(parsed.rows)) {
      for (const item of parsed.rows) {
        const row = get(item?.row ?? item?.rowIndex);
        if (!row) continue;
        if (item?.name) row.fullName = String(item.name).trim();
        if (item?.gift) row.giftNotes = String(item.gift).trim();
        for (const [key, value] of Object.entries(item.values || {})) {
          const upper = String(key).toUpperCase().trim();
          const canonical = APP_ALIASES[upper] || upper;
          if (canonical === 'QUA' || canonical === 'GIFT') {
            const text = String(value ?? '').trim();
            if (text) row.giftNotes = text;
          } else if (APP_KEYS.includes(canonical)) {
            const cleaned = sanitizeCount(value, canonical, []);
            if (cleaned) row.appUsage[canonical] = cleaned;
          }
        }
      }
      return true;
    }
    if (Array.isArray(parsed.cells)) {
      for (const item of parsed.cells) {
        const row = get(item?.row);
        if (!row) continue;
        const upper = String(item?.col || item?.column || '').toUpperCase().trim();
        const canonical = APP_ALIASES[upper] || upper;
        if (canonical === 'QUA' || canonical === 'GIFT') {
          const text = String(item?.value ?? '').trim();
          if (text) row.giftNotes = text;
        } else if (APP_KEYS.includes(canonical)) {
          const cleaned = sanitizeCount(item?.value, canonical, []);
          if (cleaned) row.appUsage[canonical] = cleaned;
        }
      }
      return true;
    }
    return false;
  };

  let crossRows = null;
  try {
    const raw = await callAiVision(filePath, AI_RECTIFIED_PROMPT, {
      imageOverride: { buffer: image, mimeType: 'image/png' },
      timeout: 240000,
    });
    const candidate = new Map();
    if (absorbInto(candidate, raw)) crossRows = candidate;
  } catch (error) {
    console.warn('Full grid cross-check failed:', error.message);
  }

  if (failedColumns > Math.ceil(apps.length / 2) || byRow.size < 3) {
    if (crossRows?.size) {
      byRow.clear();
      for (const [key, value] of crossRows) byRow.set(key, value);
    }
  } else if (crossRows?.size) {
    for (const [key, row] of byRow) {
      const other = crossRows.get(key);
      if (!other) continue;
      for (const appKey of APP_KEYS) {
        const a = row.appUsage[appKey];
        const b = other.appUsage[appKey];
        if (a && b && a !== b) row.uncertainFields.push(appKey);
      }
    }
  }

  const rows = [...byRow.values()]
    .filter((row) => Object.keys(row.appUsage).length || row.giftNotes || row.fullName)
    .sort((a, b) => Number(a.rowIndex) - Number(b.rowIndex));

  // Layout facts the review screen needs to draw a highlight over the row the
  // user is editing. Percentages are derived on the client from these pixels.
  const picked = mapped.filter((col) => ['name', 'app', 'gift', 'nph'].includes(col.role));
  const grid = {
    url: await saveRectifiedGrid(image),
    headerH: rectify.HEADER_H,
    cellH: rectify.CELL_H,
    gutter: rectify.GUTTER,
    cellW: rectify.CELL_W,
    rowCount: table.rows.length,
    columns: picked.map((col) => ({
      key: col.role === 'app' ? col.appKey : col.role === 'gift' ? 'QUA' : col.role,
      width: col.role === 'name' ? rectify.CELL_W * 2 : rectify.CELL_W,
    })),
  };

  return { rows: normalizeAiRows(rows), grid };
}

/**
 * Extract structured citizen rows using AI vision.
 * The photo is read in three narrow app groups and merged by TT row number,
 * which keeps numbers on the same line as the correct name.
 */
async function extractRowsWithAi(filePath, { verify = false } = {}) {
  const settings = getAiConfig();
  if (!settings.apiKey && settings.provider !== 'ollama') {
    throw new Error('Chưa cấu hình khóa AI. Vào Cài đặt → Khóa AI để nhập API key.');
  }

  const cacheKey = getOcrCacheKey(filePath, verify);
  const cached = readOcrCache(cacheKey);
  if (cached) return cached;

  // Preferred path: rebuild the table on a uniform grid first, so the model
  // cannot move a number into a neighbouring column.
  //
  // Only a null result (grid not found) falls through to the older group read.
  // An API error is rethrown: the group path would burn the same quota and fail
  // the same way, and a confusing second error is worse than the first.
  let rectified = null;
  try {
    rectified = await extractRowsRectified(filePath);
  } catch (error) {
    error.message = `Đọc bảng theo lưới thất bại: ${error.message}`;
    throw error;
  }
  if (rectified && rectified.rows?.length) {
    const result = {
      rows: rectified.rows,
      rawText: '',
      verification: { enabled: false, mismatchCount: 0, mismatches: [], agreement: 100 },
      grid: rectified.grid,
    };
    writeOcrCache(cacheKey, result);
    return result;
  }

  // One extra small call finds the real MB→VNEID header positions. It adds ~3s
  // but is the only way to stop the strip splitter from eating TT/name/date on
  // full-page photos, which was shifting every number into the wrong column.
  const bounds = await detectAppBoundsWithAi(filePath);

  const labels = bounds?.labels || [];
  // Without reliable header positions we cannot crop per group; make a single
  // full-sheet read instead of three identical, slow calls.
  const groups = bounds
    ? APP_READ_GROUPS
      .map((group) => group.filter((key) => !labels.length || labels.includes(key)))
      .filter((group) => group.length)
    : [null];

  const readOnce = async (prompt, options = {}) => {
    const results = [];
    let lastGroupError = null;
    for (const group of groups) {
      try {
        const groupPrompt = group && group.length
          ? `${prompt}\n\nẢNH NÀY CHỈ CÓ ${group.length} CỘT APP. "headers" PHẢI LÀ CHÍNH XÁC: ${JSON.stringify(group)} (${group.length} phần tử, đúng thứ tự này). KHÔNG thêm cột app nào khác dù bạn nhớ template đầy đủ. "cells" cũng phải có đúng ${group.length} phần tử.`
          : prompt;
        const rawText = await callAiVision(filePath, groupPrompt, {
          jsonSchema: AI_ROW_SCHEMA,
          bounds,
          group,
          timeout: options.timeout || 60000,
        });
        results.push({ rawText, rows: normalizeAiRows(extractJsonArray(rawText)) });
      } catch (error) {
        console.warn('AI group read failed:', group?.join('/') || 'full', error.message);
        lastGroupError = error;
      }
    }
    if (!results.length) throw lastGroupError || new Error('Không đọc được ảnh bằng AI.');
    return {
      rawText: results.map((item) => item.rawText).join('\n'),
      rows: mergeGroupRows(results),
    };
  };

  // Primary read always runs. A failed second read must never lose the first
  // result — two parallel calls also trigger rate limiting on Gemini.
  const first = await readOnce(AI_TABLE_PROMPT);
  let verification = { enabled: false, mismatchCount: 0, mismatches: [], agreement: 100 };

  if (verify) {
    verification = { enabled: true, mismatchCount: 0, mismatches: [], agreement: 100 };
    try {
      const second = await readOnce(AI_VERIFY_PROMPT, { timeout: 45000 });
      const secondRows = second.rows;
      if (secondRows.length) {
        verification = { ...verification, ...reconcileAiRows(first.rows, secondRows) };
      } else {
        verification.message = 'Lần đọc kiểm chứng không trả về dữ liệu — chỉ dùng kết quả lần 1.';
      }
    } catch (error) {
      console.warn('AI verification pass failed:', error.message);
      verification.message = `Không thể đọc kiểm chứng lần 2 (${error.message || 'lỗi không rõ'}). Đã giữ kết quả lần 1.`;
    }
  }

  const result = { rows: first.rows, rawText: first.rawText, verification };
  writeOcrCache(cacheKey, result);
  return result;
}

/**
 * Extract plain text using AI vision (fallback when JSON parsing fails).
 */
async function extractTextWithAi(filePath) {
  return callAiVision(filePath, AI_TEXT_PROMPT);
}

async function extractTextFromImage(filePath) {
  // Try AI first if API key is configured
  if (getAiConfig().apiKey) {
    try {
      const aiText = await extractTextWithAi(filePath);
      if (aiText && aiText.trim()) {
        return { text: aiText, provider: 'ai' };
      }
    } catch (error) {
      console.warn('AI OCR failed, fallback to tesseract:', error.message);
    }
  }

  // Fallback to local tesseract
  const localText = await extractTextFromImageLocal(filePath);
  return { text: localText, provider: 'tesseract' };
}

module.exports = {
  validateImageFile,
  extractTextFromImage,
  extractRowsWithAi,
  normalizeAiRows,
  extractJsonArray,
  extractTextWithAi,
  callAiVision,
  detectApiFormat,
  getImageQuality,
  prepareImageForAi,
  detectGridLines,
  detectAppHeaderBounds,
  buildColumnContactSheet,
  detectAppBoundsWithAi,
  mergeGroupRows,
  detectHorizontalLines,
  extractRowsRectified,
};
