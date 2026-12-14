import * as XLSX from 'xlsx';
import { computeReconciliation } from '../../src/engine/financialEngine.ts';
import { parseGridRows, parsePlainTextTrialBalance } from '../../src/engine/textParser.ts';
import { extractTrialBalanceWithGemini } from '../../server/geminiClient.ts';
import {
  ALLOWED_EXTENSIONS,
  MAX_UPLOAD_BYTES,
  extractDocxXmlContent,
  getFileExtension,
  getGeminiConfigFromEnv,
  jsonResponse,
  uint8ToBase64,
  type PagesFunctionContext,
} from '../_shared.ts';

export const onRequestPost = async (context: PagesFunctionContext): Promise<Response> => {
  try {
    const geminiConfig = getGeminiConfigFromEnv(context.env);
    const contentType = context.request.headers.get('content-type') || '';

    // 1. Multipart file upload (PDF, Excel, CSV, Word, Images)
    if (contentType.includes('multipart/form-data')) {
      const formData = await context.request.formData();
      const uploaded = formData.get('file');
      const preferAI = String(formData.get('preferAI') ?? 'false') === 'true';

      if (!(uploaded instanceof File)) {
        return jsonResponse({ error: 'Please select a Trial Balance file to upload.' }, 400);
      }

      if (uploaded.size > MAX_UPLOAD_BYTES) {
        return jsonResponse({ error: 'Uploaded file exceeds the 15 MB size limit.' }, 400);
      }

      const originalName = uploaded.name || 'trial-balance';
      const mimeType = uploaded.type || '';
      const ext = getFileExtension(originalName);

      if (!ALLOWED_EXTENSIONS.has(ext)) {
        return jsonResponse(
          {
            error: `Unsupported file extension .${ext || 'unknown'}. Supported formats: PDF, XLSX, XLS, CSV, DOCX, DOC, PNG, JPG, TXT.`,
          },
          400
        );
      }

      const bytes = new Uint8Array(await uploaded.arrayBuffer());

      // A. Excel workbooks (.xlsx, .xls)
      if (ext === 'xlsx' || ext === 'xls' || mimeType.includes('spreadsheet') || mimeType.includes('excel')) {
        const workbook = XLSX.read(bytes, { type: 'array', raw: false });
        const firstSheetName = workbook.SheetNames[0];
        if (!firstSheetName) {
          return jsonResponse({ error: 'The uploaded Excel workbook contains no sheets.' }, 422);
        }
        const sheet = workbook.Sheets[firstSheetName];
        const grid = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, {
          header: 1,
          defval: '',
        });

        const parsed = parseGridRows(grid);
        if (parsed.lines.length > 0 && !preferAI) {
          return jsonResponse({
            lines: parsed.lines,
            reconciliation: computeReconciliation(parsed.lines),
            detectedCurrencySymbol: parsed.detectedCurrencySymbol,
            detectedCurrencyCode: parsed.detectedCurrencyCode,
            hasExplicitCurrency: parsed.hasExplicitCurrency,
            detectedCompanyName: parsed.detectedCompanyName,
            detectedPeriod: parsed.detectedPeriod,
            parserMethod: 'deterministic_excel',
            warnings: parsed.warnings,
          });
        }

        const csvText = XLSX.utils.sheet_to_csv(sheet);
        const aiResult = await extractTrialBalanceWithGemini(
          { rawText: csvText, fileName: originalName },
          geminiConfig
        );
        return jsonResponse({
          lines: aiResult.lines,
          reconciliation: computeReconciliation(aiResult.lines),
          detectedCurrencySymbol: aiResult.currencySymbol || '$',
          detectedCurrencyCode: aiResult.currencyCode || 'USD',
          hasExplicitCurrency: Boolean(aiResult.currencyCode),
          detectedCompanyName: aiResult.companyName,
          detectedPeriod: aiResult.reportingPeriod,
          parserMethod: 'gemini_text_extraction',
          warnings: aiResult.warnings,
        });
      }

      // B. CSV / TSV / Plain text files
      if (ext === 'csv' || ext === 'tsv' || ext === 'txt' || mimeType.startsWith('text/')) {
        const text = new TextDecoder('utf-8').decode(bytes);
        return await handleRawText(text, preferAI, originalName, geminiConfig);
      }

      // C. MS Word (.docx, .doc)
      if (
        ext === 'docx' ||
        ext === 'doc' ||
        mimeType.includes('wordprocessingml') ||
        mimeType === 'application/msword'
      ) {
        if (ext === 'docx') {
          const { rows, rawText } = await extractDocxXmlContent(bytes);
          if (rows.length >= 2 && !preferAI) {
            const parsed = parseGridRows(rows);
            if (parsed.lines.length > 0) {
              return jsonResponse({
                lines: parsed.lines,
                reconciliation: computeReconciliation(parsed.lines),
                detectedCurrencySymbol: parsed.detectedCurrencySymbol,
                detectedCurrencyCode: parsed.detectedCurrencyCode,
                hasExplicitCurrency: parsed.hasExplicitCurrency,
                detectedCompanyName: parsed.detectedCompanyName,
                detectedPeriod: parsed.detectedPeriod,
                parserMethod: 'deterministic_docx',
                warnings: parsed.warnings,
              });
            }
          }

          if (rawText.trim() && !preferAI) {
            const detParsed = parsePlainTextTrialBalance(rawText);
            if (detParsed.lines.length >= 2) {
              return jsonResponse({
                lines: detParsed.lines,
                reconciliation: computeReconciliation(detParsed.lines),
                detectedCurrencySymbol: detParsed.detectedCurrencySymbol,
                detectedCurrencyCode: detParsed.detectedCurrencyCode,
                hasExplicitCurrency: detParsed.hasExplicitCurrency,
                detectedCompanyName: detParsed.detectedCompanyName,
                detectedPeriod: detParsed.detectedPeriod,
                parserMethod: 'deterministic_docx',
                warnings: detParsed.warnings,
              });
            }
          }

          const aiResult = await extractTrialBalanceWithGemini(
            { rawText, fileName: originalName },
            geminiConfig
          );
          return jsonResponse({
            lines: aiResult.lines,
            reconciliation: computeReconciliation(aiResult.lines),
            detectedCurrencySymbol: aiResult.currencySymbol || '$',
            detectedCurrencyCode: aiResult.currencyCode || 'USD',
            detectedCompanyName: aiResult.companyName,
            detectedPeriod: aiResult.reportingPeriod,
            parserMethod: 'gemini_text_extraction',
            warnings: aiResult.warnings,
          });
        }

        // Legacy binary .doc fallback
        const roughText = new TextDecoder('latin1')
          .decode(bytes)
          .replace(/[^\x20-\x7E\r\n\t]/g, ' ');
        const aiResult = await extractTrialBalanceWithGemini(
          { rawText: roughText, fileName: originalName },
          geminiConfig
        );
        return jsonResponse({
          lines: aiResult.lines,
          reconciliation: computeReconciliation(aiResult.lines),
          detectedCurrencySymbol: aiResult.currencySymbol || '$',
          detectedCurrencyCode: aiResult.currencyCode || 'USD',
          detectedCompanyName: aiResult.companyName,
          detectedPeriod: aiResult.reportingPeriod,
          parserMethod: 'gemini_text_extraction',
          warnings: [
            ...aiResult.warnings,
            'Legacy .doc binary parsed via AI extraction; review figures carefully.',
          ],
        });
      }

      // D. PDF Documents (native Gemini multimodal PDF extraction for digital & scanned PDFs)
      if (ext === 'pdf' || mimeType === 'application/pdf') {
        const aiResult = await extractTrialBalanceWithGemini(
          {
            mimeType: 'application/pdf',
            base64Data: uint8ToBase64(bytes),
            fileName: originalName,
          },
          geminiConfig
        );
        return jsonResponse({
          lines: aiResult.lines,
          reconciliation: computeReconciliation(aiResult.lines),
          detectedCurrencySymbol: aiResult.currencySymbol || '$',
          detectedCurrencyCode: aiResult.currencyCode || 'USD',
          detectedCompanyName: aiResult.companyName,
          detectedPeriod: aiResult.reportingPeriod,
          parserMethod: 'gemini_vision_ocr',
          warnings: aiResult.warnings,
        });
      }

      // E. Images (PNG, JPG, JPEG, WEBP)
      if (['png', 'jpg', 'jpeg', 'webp'].includes(ext) || mimeType.startsWith('image/')) {
        const normalizedMime =
          mimeType && mimeType.startsWith('image/')
            ? mimeType
            : ext === 'png'
              ? 'image/png'
              : ext === 'webp'
                ? 'image/webp'
                : 'image/jpeg';

        const aiResult = await extractTrialBalanceWithGemini(
          {
            mimeType: normalizedMime,
            base64Data: uint8ToBase64(bytes),
            fileName: originalName,
          },
          geminiConfig
        );
        return jsonResponse({
          lines: aiResult.lines,
          reconciliation: computeReconciliation(aiResult.lines),
          detectedCurrencySymbol: aiResult.currencySymbol || '$',
          detectedCurrencyCode: aiResult.currencyCode || 'USD',
          detectedCompanyName: aiResult.companyName,
          detectedPeriod: aiResult.reportingPeriod,
          parserMethod: 'gemini_vision_ocr',
          warnings: aiResult.warnings,
        });
      }

      return jsonResponse(
        { error: `Unsupported file format (.${ext || 'unknown'}).` },
        400
      );
    }

    // 2. JSON body with pasted plain text / CSV / browser-extracted PDF text
    const body = (await context.request.json().catch(() => null)) as {
      rawText?: string;
      preferAI?: boolean;
      fileName?: string;
    } | null;

    const rawText = typeof body?.rawText === 'string' ? body.rawText : '';
    const preferAI = body?.preferAI === true;
    const fileName =
      typeof body?.fileName === 'string' && body.fileName.trim()
        ? body.fileName.trim()
        : 'pasted-trial-balance.txt';

    if (!rawText.trim()) {
      return jsonResponse(
        { error: 'Please upload a Trial Balance file or provide pasted text.' },
        400
      );
    }
    if (rawText.length > 500_000) {
      return jsonResponse({ error: 'Pasted text exceeds the 500KB limit.' }, 400);
    }

    return await handleRawText(rawText, preferAI, fileName, geminiConfig);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to parse Trial Balance.';
    return jsonResponse({ error: message }, 422);
  }
};

async function handleRawText(
  rawText: string,
  preferAI: boolean,
  fileName: string,
  geminiConfig: ReturnType<typeof getGeminiConfigFromEnv>
): Promise<Response> {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return jsonResponse({ error: 'Pasted trial balance text is empty.' }, 400);
  }

  if (!preferAI) {
    const parsed = parsePlainTextTrialBalance(trimmed);
    if (parsed.lines.length > 0) {
      return jsonResponse({
        lines: parsed.lines,
        reconciliation: computeReconciliation(parsed.lines),
        detectedCurrencySymbol: parsed.detectedCurrencySymbol,
        detectedCurrencyCode: parsed.detectedCurrencyCode,
        hasExplicitCurrency: parsed.hasExplicitCurrency,
        detectedCompanyName: parsed.detectedCompanyName,
        detectedPeriod: parsed.detectedPeriod,
        parserMethod: 'deterministic_csv_text',
        warnings: parsed.warnings,
      });
    }
  }

  const aiResult = await extractTrialBalanceWithGemini(
    { rawText: trimmed, fileName },
    geminiConfig
  );
  return jsonResponse({
    lines: aiResult.lines,
    reconciliation: computeReconciliation(aiResult.lines),
    detectedCurrencySymbol: aiResult.currencySymbol || '$',
    detectedCurrencyCode: aiResult.currencyCode || 'USD',
    hasExplicitCurrency: Boolean(aiResult.currencyCode),
    detectedCompanyName: aiResult.companyName,
    detectedPeriod: aiResult.reportingPeriod,
    parserMethod: 'gemini_text_extraction',
    warnings: aiResult.warnings,
  });
}
