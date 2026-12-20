const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4000),
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/checksheet',
  uploadsDir: process.env.UPLOADS_DIR || path.resolve(process.cwd(), '..', 'uploads'),
  sourceExcelDir: process.env.SOURCE_EXCEL_DIR || path.resolve(process.cwd(), '..', 'uploads', 'excel-sources'),
  outputExcelDir: process.env.OUTPUT_EXCEL_DIR || path.resolve(process.cwd(), '..', 'uploads', 'excel-outputs'),
  backupExcelDir: process.env.BACKUP_EXCEL_DIR || path.resolve(process.cwd(), '..', 'uploads', 'excel-backups'),
  aiProvider: process.env.AI_PROVIDER || 'openai',
  aiApiKey: process.env.AI_API_KEY || '',
  aiApiUrl: process.env.AI_API_URL || 'https://api.openai.com/v1/responses',
  aiModel: process.env.AI_MODEL || 'gpt-4.1-mini',
};

module.exports = env;
