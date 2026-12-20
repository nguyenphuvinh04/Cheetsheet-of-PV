const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const path = require('path');
const env = require('./config/env');
const { connectDb } = require('./config/db');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const aiRoutes = require('./routes/ai.routes');
const citizenRoutes = require('./routes/citizen.routes');
const workLogRoutes = require('./routes/worklog.routes');
const excelRoutes = require('./routes/excel.routes');

const app = express();

app.use(cors());
app.use(helmet());
app.use(morgan('dev'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
// Uploaded files (notably the rectified OCR grid) are displayed by the React
// dev server on a different origin. Helmet's default CORP is `same-origin`,
// which makes Chromium refuse to render those <img> tags.
app.use(
  '/uploads',
  express.static(path.resolve(process.cwd(), '..', 'uploads'), {
    setHeaders: (res) => res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'),
  }),
);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

app.use('/api/ai', aiRoutes);
app.use('/api/citizens', citizenRoutes);
app.use('/api/worklogs', workLogRoutes);
app.use('/api/excel', excelRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

async function bootstrap() {
  let dbConnected = false;
  try {
    await connectDb(env.mongoUri);
    dbConnected = true;
  } catch (error) {
    console.warn('MongoDB unavailable, switching to local JSON storage mode.');
    console.warn(error.message);
  }

  app.listen(env.port, () => {
    console.log(`Backend running on http://localhost:${env.port} (dbConnected=${dbConnected})`);
  });
}

bootstrap();
