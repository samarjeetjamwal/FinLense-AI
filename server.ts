import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { ingestRawText, ingestUploadedFile } from './server/documentParser.ts';
import {
  classifyAccountsWithGemini,
  generateExecutiveSummaryWithGemini,
} from './server/geminiClient.ts';
import type {
  CompanyMetadata,
  ComputedFinancialPackage,
  TrialBalanceLine,
} from './src/types/financial.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_EXTENSIONS = new Set([
  'pdf',
  'xlsx',
  'xls',
  'csv',
  'tsv',
  'txt',
  'docx',
  'doc',
  'png',
  'jpg',
  'jpeg',
  'webp',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15MB hard cap
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = file.originalname.split('.').pop()?.toLowerCase() ?? '';
    if (ALLOWED_EXTENSIONS.has(ext)) {
      cb(null, true);
    } else {
      cb(
        new Error(
          `Unsupported file extension .${ext}. Supported formats: PDF, XLSX, XLS, CSV, DOCX, DOC, PNG, JPG, TXT.`
        )
      );
    }
  },
});

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'finlens-ai' });
  });

  // 1. Universal Trial Balance Ingestion Endpoint (File upload OR raw text)
  app.post('/api/parse-trial-balance', (req, res, next) => {
    const contentType = req.headers['content-type'] || '';
    if (contentType.includes('multipart/form-data')) {
      upload.single('file')(req, res, (err) => {
        if (err) {
          res.status(400).json({ error: err.message || 'File upload failed.' });
          return;
        }
        next();
      });
    } else {
      next();
    }
  }, async (req, res) => {
    try {
      const preferAI =
        req.body?.preferAI === true ||
        req.body?.preferAI === 'true';

      if (req.file) {
        const result = await ingestUploadedFile({
          buffer: req.file.buffer,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          preferAI,
        });
        res.json(result);
        return;
      }

      const rawText = typeof req.body?.rawText === 'string' ? req.body.rawText : '';
      const fileName =
        typeof req.body?.fileName === 'string' && req.body.fileName.trim()
          ? req.body.fileName.trim()
          : 'pasted-trial-balance.txt';
      if (!rawText.trim()) {
        res.status(400).json({
          error: 'Please upload a Trial Balance file or provide pasted text.',
        });
        return;
      }
      if (rawText.length > 500_000) {
        res.status(400).json({ error: 'Pasted text exceeds the 500KB limit.' });
        return;
      }

      const result = await ingestRawText(rawText, preferAI, fileName);
      res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to parse Trial Balance.';
      res.status(422).json({ error: message });
    }
  });

  // 2. AI Intelligent IFRS 18 & Cost Behavior Re-Classification Endpoint
  app.post('/api/classify-accounts', async (req, res) => {
    try {
      const lines = req.body?.lines as TrialBalanceLine[] | undefined;
      if (!Array.isArray(lines) || lines.length === 0) {
        res.status(400).json({ error: 'No trial balance accounts provided for classification.' });
        return;
      }
      if (lines.length > 500) {
        res.status(400).json({ error: 'Maximum 500 trial balance lines supported per AI classification pass.' });
        return;
      }

      const classifiedLines = await classifyAccountsWithGemini(lines);
      res.json({ lines: classifiedLines });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'AI classification failed.';
      res.status(502).json({ error: message });
    }
  });

  // 3. CFO-Grade AI Executive Financial Commentary Endpoint
  app.post('/api/executive-summary', async (req, res) => {
    try {
      const metadata = req.body?.metadata as CompanyMetadata | undefined;
      const financialPackage = req.body?.financialPackage as ComputedFinancialPackage | undefined;

      if (!metadata || !financialPackage) {
        res.status(400).json({ error: 'Missing metadata or computed financial package.' });
        return;
      }

      const commentary = await generateExecutiveSummaryWithGemini(metadata, financialPackage);
      res.json({ commentary });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Executive commentary generation failed.';
      res.status(502).json({ error: message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FinLens AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start FinLens AI server:', err);
  process.exit(1);
});
