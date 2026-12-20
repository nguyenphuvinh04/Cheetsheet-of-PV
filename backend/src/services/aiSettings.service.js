const fs = require('fs');
const path = require('path');
const env = require('../config/env');

// Runtime AI settings are stored next to the other JSON data files so the user
// can configure OCR from the Settings page without editing .env and restarting.
const settingsPath = path.resolve(process.cwd(), '..', 'database', 'ai-settings.json');

const PROVIDERS = ['openai-responses', 'openai-chat', 'gemini', 'ollama'];

function defaults() {
  return {
    provider: 'openai-responses',
    apiUrl: env.aiApiUrl || 'https://api.openai.com/v1/responses',
    model: env.aiModel || 'gpt-4.1-mini',
    apiKey: env.aiApiKey || '',
  };
}

function ensureDir() {
  const dir = path.dirname(settingsPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function readSettings() {
  const base = defaults();
  if (!fs.existsSync(settingsPath)) return base;

  try {
    const raw = fs.readFileSync(settingsPath, 'utf8').trim();
    if (!raw) return base;
    return { ...base, ...JSON.parse(raw) };
  } catch (error) {
    console.warn('Could not read ai-settings.json, using defaults:', error.message);
    return base;
  }
}

function saveSettings(next) {
  const current = readSettings();
  const updated = {
    provider: PROVIDERS.includes(next.provider) ? next.provider : current.provider,
    apiUrl: String(next.apiUrl || current.apiUrl || '').trim(),
    model: String(next.model || current.model || '').trim(),
    apiKey: next.apiKey === undefined ? current.apiKey : String(next.apiKey).trim(),
  };

  if (!/^https?:\/\//i.test(updated.apiUrl)) {
    const error = new Error('API URL phải bắt đầu bằng http:// hoặc https://');
    error.status = 400;
    throw error;
  }
  if (!updated.model) {
    const error = new Error('Vui lòng nhập tên model.');
    error.status = 400;
    throw error;
  }

  ensureDir();
  fs.writeFileSync(settingsPath, JSON.stringify(updated, null, 2), 'utf8');
  return updated;
}

function maskKey(key) {
  const value = String(key || '');
  if (!value) return '';
  if (value.length <= 8) return '*'.repeat(value.length);
  return `${value.slice(0, 4)}${'*'.repeat(Math.min(8, value.length - 8))}${value.slice(-4)}`;
}

function getAiConfig() {
  return readSettings();
}

function getPublicConfig() {
  const config = readSettings();
  return {
    provider: config.provider,
    apiUrl: config.apiUrl,
    model: config.model,
    // Ollama runs locally and needs no API key.
    configured: Boolean(config.apiKey) || config.provider === 'ollama',
    maskedKey: maskKey(config.apiKey),
  };
}

module.exports = {
  PROVIDERS,
  getAiConfig,
  getPublicConfig,
  saveSettings,
  maskKey,
};
