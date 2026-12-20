const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const axios = require('axios');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const PYTHON = path.join(ROOT, '.venv-ocr', 'Scripts', 'python.exe');
const SCRIPT = path.resolve(__dirname, '..', '..', 'ocr', 'vietocr_server.py');
const PORT = Number(process.env.VIETOCR_PORT || 5010);
const BASE_URL = `http://127.0.0.1:${PORT}`;

let child = null;
let starting = null;

async function isReady() {
  try {
    const response = await axios.get(`${BASE_URL}/health`, { timeout: 1200 });
    return response.data?.ok === true;
  } catch {
    return false;
  }
}

async function ensureServer() {
  if (await isReady()) return;
  if (starting) return starting;

  starting = (async () => {
    if (!fs.existsSync(PYTHON)) {
      throw new Error(
        'Chưa cài VietOCR. Chạy: python -m venv .venv-ocr && .venv-ocr\\Scripts\\pip install torch torchvision vietocr'
      );
    }
    if (!fs.existsSync(SCRIPT)) {
      throw new Error(`Không tìm thấy ${SCRIPT}`);
    }

    child = spawn(PYTHON, [SCRIPT], {
      cwd: ROOT,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, VIETOCR_PORT: String(PORT), PYTHONIOENCODING: 'utf-8' },
    });
    child.stdout.on('data', (data) => {
      const text = String(data || '').trim();
      if (text) console.log('[vietocr]', text);
    });
    child.stderr.on('data', (data) => {
      const text = String(data || '').trim();
      if (text) console.warn('[vietocr]', text);
    });
    child.on('exit', (code) => {
      console.warn(`[vietocr] exited with code ${code}`);
      child = null;
    });

    // First start loads torch + model weights, so allow up to 3 minutes.
    for (let i = 0; i < 180; i += 1) {
      if (await isReady()) return;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new Error('VietOCR không khởi động được sau 180 giây.');
  })();

  try {
    await starting;
  } finally {
    starting = null;
  }
}

/**
 * Read a batch of cell crops with the local VietOCR model.
 * @param {Buffer} imageBuffer resized page image
 * @param {Array<{id:string,left:number,top:number,right:number,bottom:number}>} cells
 * @returns {Promise<Array<{id:string,text:string}>>}
 */
async function ocrCells(imageBuffer, cells) {
  await ensureServer();
  const response = await axios.post(
    `${BASE_URL}/ocr-cells`,
    { image: imageBuffer.toString('base64'), cells },
    { timeout: 300000, maxBodyLength: Infinity, maxContentLength: Infinity }
  );
  return response.data?.results || [];
}

function stopServer() {
  if (child && !child.killed) child.kill();
  child = null;
}

module.exports = { ensureServer, ocrCells, stopServer, isReady };
