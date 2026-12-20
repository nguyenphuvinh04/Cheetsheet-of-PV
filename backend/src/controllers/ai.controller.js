const path = require('path');
const { parseNaturalInput } = require('../services/parser.service');
const {
  extractTextFromImage,
  extractRowsWithAi,
  normalizeAiRows,
  extractJsonArray,
  validateImageFile,
  getImageQuality,
} = require('../services/ocr.service');
const {
  getAiConfig,
  getPublicConfig,
  saveSettings,
} = require('../services/aiSettings.service');
const {
  isImageFile,
  extractTextFromFile,
  extractRowsFromExcel,
} = require('../services/document.service');

const NO_KEY_WARNING = 'Chưa cấu hình khóa AI — đang dùng nhận diện cơ bản, độ chính xác với chữ viết tay rất thấp. Vào Cài đặt → Khóa AI để thêm API key.';

async function parseText(req, res, next) {
  try {
    const { inputText } = req.body;
    if (!inputText || !String(inputText).trim()) {
      return res.status(400).json({ message: 'inputText is required' });
    }

    const rows = parseNaturalInput(inputText);
    return res.json({ rows });
  } catch (error) {
    return next(error);
  }
}

function shouldVerify(req) {
  // multipart fields arrive as strings. Single read is the fast default;
  // the second read is opt-in because parallel calls hit the AI rate limit.
  const raw = req?.body?.verify;
  return String(raw) === '1' || String(raw) === 'true';
}

function buildOcrWarning({ config, quality, verification }) {
  const parts = [];
  if (!config.apiKey) parts.push(NO_KEY_WARNING);
  if (quality?.warning) parts.push(quality.warning);
  if (verification?.enabled && verification.mismatchCount > 0) {
    parts.push(
      `Kiểm chứng kép: ${verification.mismatchCount} ô khác nhau giữa 2 lần đọc (${verification.agreement}% khớp) — đã tô vàng để bạn kiểm tra trước khi lưu.`,
    );
  }
  if (verification?.message) parts.push(verification.message);
  return parts.join(' ');
}

/** Process several uploads concurrently instead of waiting for each one. */
async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

async function processImageFile(file, config, { verify = false } = {}) {
  validateImageFile(file.path);
  const quality = await getImageQuality(file.path);

  // Prefer AI vision for structured table extraction when API key is available
  if (config.apiKey || config.provider === 'ollama') {
    try {
      const { rows: aiRows, rawText, verification, grid } = await extractRowsWithAi(file.path, { verify });
      // Even 0 rows from AI is more trustworthy than tesseract garbage on
      // handwritten forms — return it instead of falling back.
      return { rows: aiRows, provider: 'ai-table', text: rawText, verification, quality, grid };
    } catch (error) {
      console.warn('AI table parse failed:', error.message);
      const wrapped = new Error(
        `Không đọc được ảnh bằng AI (${error.message || 'lỗi không rõ'}). Server AI đôi khi quá tải — vui lòng thử lại.`,
      );
      wrapped.status = 502;
      throw wrapped;
    }
  }

  // No API key configured — local tesseract as basic (low accuracy) fallback
  const ocr = await extractTextFromImage(file.path);
  return {
    rows: parseNaturalInput(ocr.text),
    provider: ocr.provider,
    text: ocr.text,
    verification: null,
    quality,
  };
}

async function parseImages(req, res, next) {
  try {
    const files = req.files || [];
    if (!files.length) {
      return res.status(400).json({ message: 'At least one image is required' });
    }

    const config = getAiConfig();
    const verify = shouldVerify(req);

    const outcomes = await mapWithConcurrency(files, 3, async (file) => {
      try {
        const result = await processImageFile(file, config, { verify });
        const { rows, provider, text, verification, quality, grid } = result;
        return {
          rows: rows.map((row) => ({
            ...row,
            sourceImages: [file.path],
            sourceType: 'ai-image',
          })),
          meta: {
            fileName: file.originalname,
            provider,
            text,
            rowCount: rows.length,
            verification: verification || null,
            quality: quality || null,
            grid: grid || null,
            warning: buildOcrWarning({ config, quality, verification }),
          },
        };
      } catch (error) {
        // One broken/failed image must not fail the whole batch.
        return {
          rows: [],
          meta: {
            fileName: file.originalname,
            provider: 'error',
            text: '',
            rowCount: 0,
            warning: error.message || 'Không đọc được ảnh này.',
          },
        };
      }
    });

    return res.json({
      rows: outcomes.flatMap((outcome) => outcome.rows),
      ocrResults: outcomes.map((outcome) => outcome.meta),
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * Mixed-file data entry: images, DOCX, DOC, PDF, TXT and Excel workbooks.
 * Every file is processed independently and the results are merged into one
 * editable table on the frontend.
 */
async function parseFiles(req, res, next) {
  try {
    const files = req.files || [];
    if (!files.length) {
      return res.status(400).json({ message: 'Cần ít nhất một file để phân tích.' });
    }

    const config = getAiConfig();
    const verify = shouldVerify(req);

    const outcomes = await mapWithConcurrency(files, 3, async (file) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const image = isImageFile(file);
      let provider = ext.replace('.', '') || 'file';
      let rows = [];
      let text = '';
      let warning = '';
      let verification = null;
      let quality = null;
      let grid = null;

      try {
        if (image) {
          const result = await processImageFile(file, config, { verify });
          rows = result.rows;
          provider = result.provider;
          text = result.text;
          verification = result.verification || null;
          quality = result.quality || null;
          grid = result.grid || null;
          warning = buildOcrWarning({ config, quality, verification });
        } else if (ext === '.xlsx' || ext === '.xlsm') {
          rows = await extractRowsFromExcel(file.path);
          if (!rows.length) {
            text = await extractTextFromFile(file.path);
            rows = parseNaturalInput(text);
          }
        } else {
          text = await extractTextFromFile(file.path);
          rows = parseNaturalInput(text);
        }
      } catch (error) {
        console.warn(`Failed to parse file ${file.originalname}:`, error.message);
        return {
          rows: [],
          meta: {
            fileName: file.originalname,
            provider,
            text: '',
            rowCount: 0,
            warning: error.message || 'Không đọc được file này.',
          },
        };
      }

      return {
        rows: rows.map((row) => ({
          ...row,
          sourceImages: [file.path],
          sourceType: image ? 'ai-image' : 'document',
        })),
        meta: {
          fileName: file.originalname,
          provider,
          text: text.slice(0, 2000),
          rowCount: rows.length,
          verification,
          quality,
          grid,
          warning,
        },
      };
    });

    return res.json({
      rows: outcomes.flatMap((outcome) => outcome.rows),
      ocrResults: outcomes.map((outcome) => outcome.meta),
    });
  } catch (error) {
    return next(error);
  }
}

async function getConfig(req, res, next) {
  try {
    return res.json(getPublicConfig());
  } catch (error) {
    return next(error);
  }
}

async function updateConfig(req, res, next) {
  try {
    const { provider, apiUrl, model, apiKey } = req.body || {};
    saveSettings({ provider, apiUrl, model, apiKey });
    return res.json(getPublicConfig());
  } catch (error) {
    return next(error);
  }
}

module.exports = { parseText, parseImages, parseFiles, getConfig, updateConfig };
