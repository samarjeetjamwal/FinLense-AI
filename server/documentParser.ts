import * as XLSX from 'xlsx';
import mammoth from 'mammoth';
import type { ReconciliationSummary, TrialBalanceLine } from '../src/types/financial.ts';
import { computeReconciliation } from '../src/engine/financialEngine.ts';
import { extractTabularPdfText } from '../src/engine/pdfExtractor.ts';
import { parseGridRows, parsePlainTextTrialBalance } from '../src/engine/textParser.ts';
import { extractTrialBalanceWithGemini } from './geminiClient.ts';

export interface IngestionResponse {
  lines: TrialBalanceLine[];
  reconciliation: ReconciliationSummary;
  detectedCurrencySymbol: string;
  detectedCurrencyCode: string;
  hasExplicitCurrency?: boolean;
  detectedCompanyName?: string;
  detectedPeriod?: string;
  parserMethod: 'deterministic_excel' | 'deterministic_csv_text' | 'deterministic_docx' | 'deterministic_pdf_text' | 'gemini_vision_ocr' | 'gemini_text_extraction';
  warnings: string[];
}

function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx + 1).toLowerCase() : '';
}

function extractHtmlTableGrid(html: string): string[][] {
  const rows: string[][] = [];
  const rowMatches = html.match(/<tr[\s\S]*?<\/tr>/gi);
  if (!rowMatches) return rows;

  for (const rowHtml of rowMatches) {
    const cellMatches = rowHtml.match(/<(?:td|th)[\s\S]*?<\/(?:td|th)>/gi);
    if (!cellMatches) continue;
    const cells = cellMatches.map((cell) =>
      cell
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/\s+/g, ' ')
        .trim()
    );
    if (cells.some((c) => c.length > 0)) {
      rows.push(cells);
    }
  }
  return rows;
}

export async function ingestUploadedFile(params: {
  buffer: Buffer;
  originalName: string;
  mimeType: string;
  preferAI?: boolean;
}): Promise<IngestionResponse> {
  const ext = getExtension(params.originalName);
  const warnings: string[] = [];

  // 1. Excel workbooks (.xlsx, .xls)
  if (ext === 'xlsx' || ext === 'xls' || params.mimeType.includes('spreadsheet') || params.mimeType.includes('excel')) {
    const workbook = XLSX.read(params.buffer, { type: 'buffer', raw: false });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new Error('The uploaded Excel workbook contains no sheets.');
    }
    const sheet = workbook.Sheets[firstSheetName];
    const grid = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, {
      header: 1,
      defval: '',
    });

    const parsed = parseGridRows(grid);
    if (parsed.lines.length > 0 && !params.preferAI) {
      return {
        lines: parsed.lines,
        reconciliation: computeReconciliation(parsed.lines),
        detectedCurrencySymbol: parsed.detectedCurrencySymbol,
        detectedCurrencyCode: parsed.detectedCurrencyCode,
        hasExplicitCurrency: parsed.hasExplicitCurrency,
        detectedCompanyName: parsed.detectedCompanyName,
        detectedPeriod: parsed.detectedPeriod,
        parserMethod: 'deterministic_excel',
        warnings: parsed.warnings,
      };
    }

    // Fallback to Gemini structured extraction if layout is unconventional
    const csvText = XLSX.utils.sheet_to_csv(sheet);
    const aiResult = await extractTrialBalanceWithGemini({
      rawText: csvText,
      fileName: params.originalName,
    });
    return {
      lines: aiResult.lines,
      reconciliation: computeReconciliation(aiResult.lines),
      detectedCurrencySymbol: aiResult.currencySymbol || '$',
      detectedCurrencyCode: aiResult.currencyCode || 'USD',
      hasExplicitCurrency: Boolean(aiResult.currencyCode),
      detectedCompanyName: aiResult.companyName,
      detectedPeriod: aiResult.reportingPeriod,
      parserMethod: 'gemini_text_extraction',
      warnings: aiResult.warnings,
    };
  }

  // 2. CSV / TSV / Plain Text files
  if (ext === 'csv' || ext === 'tsv' || ext === 'txt' || params.mimeType.startsWith('text/')) {
    const text = params.buffer.toString('utf8');
    return ingestRawText(text, params.preferAI, params.originalName);
  }

  // 3. MS Word (.docx, .doc)
  if (
    ext === 'docx' ||
    ext === 'doc' ||
    params.mimeType.includes('wordprocessingml') ||
    params.mimeType === 'application/msword'
  ) {
    if (ext === 'docx') {
      const htmlResult = await mammoth.convertToHtml({ buffer: params.buffer });
      const tableGrid = extractHtmlTableGrid(htmlResult.value);
      if (tableGrid.length >= 2 && !params.preferAI) {
        const parsed = parseGridRows(tableGrid);
        if (parsed.lines.length > 0) {
          return {
            lines: parsed.lines,
            reconciliation: computeReconciliation(parsed.lines),
            detectedCurrencySymbol: parsed.detectedCurrencySymbol,
            detectedCurrencyCode: parsed.detectedCurrencyCode,
            hasExplicitCurrency: parsed.hasExplicitCurrency,
            detectedCompanyName: parsed.detectedCompanyName,
            detectedPeriod: parsed.detectedPeriod,
            parserMethod: 'deterministic_docx',
            warnings: parsed.warnings,
          };
        }
      }

      const rawTextResult = await mammoth.extractRawText({ buffer: params.buffer });
      const detParsed = parsePlainTextTrialBalance(rawTextResult.value);
      if (detParsed.lines.length >= 2 && !params.preferAI) {
        return {
          lines: detParsed.lines,
          reconciliation: computeReconciliation(detParsed.lines),
          detectedCurrencySymbol: detParsed.detectedCurrencySymbol,
          detectedCurrencyCode: detParsed.detectedCurrencyCode,
          hasExplicitCurrency: detParsed.hasExplicitCurrency,
          detectedCompanyName: detParsed.detectedCompanyName,
          detectedPeriod: detParsed.detectedPeriod,
          parserMethod: 'deterministic_docx',
          warnings: detParsed.warnings,
        };
      }

      // Unstructured Word doc -> Gemini extraction
      const aiResult = await extractTrialBalanceWithGemini({
        rawText: rawTextResult.value,
        fileName: params.originalName,
      });
      return {
        lines: aiResult.lines,
        reconciliation: computeReconciliation(aiResult.lines),
        detectedCurrencySymbol: aiResult.currencySymbol || '$',
        detectedCurrencyCode: aiResult.currencyCode || 'USD',
        detectedCompanyName: aiResult.companyName,
        detectedPeriod: aiResult.reportingPeriod,
        parserMethod: 'gemini_text_extraction',
        warnings: aiResult.warnings,
      };
    }

    // Legacy binary .doc fallback: extract readable ASCII/UTF-8 chunks and use Gemini
    const roughText = params.buffer.toString('latin1').replace(/[^\x20-\x7E\r\n\t]/g, ' ');
    const aiResult = await extractTrialBalanceWithGemini({
      rawText: roughText,
      fileName: params.originalName,
    });
    return {
      lines: aiResult.lines,
      reconciliation: computeReconciliation(aiResult.lines),
      detectedCurrencySymbol: aiResult.currencySymbol || '$',
      detectedCurrencyCode: aiResult.currencyCode || 'USD',
      detectedCompanyName: aiResult.companyName,
      detectedPeriod: aiResult.reportingPeriod,
      parserMethod: 'gemini_text_extraction',
      warnings: [...aiResult.warnings, 'Legacy .doc binary parsed via AI extraction; review figures carefully.'],
    };
  }

  // 4. PDF Documents (fast tabular text extraction first; compact text or Vision OCR fallback)
  if (ext === 'pdf' || params.mimeType === 'application/pdf') {
    let extractedPdfText = '';
    let hasTextLayer = false;
    try {
      const pdfData = await extractTabularPdfText(new Uint8Array(params.buffer));
      extractedPdfText = pdfData.text.trim();
      hasTextLayer = pdfData.hasTextLayer;
    } catch {
      warnings.push('PDF digital text layer could not be read directly; routing to Gemini Vision OCR.');
    }

    // Try deterministic parser first if digital text is present and preferAI is not forced
    if (hasTextLayer && !params.preferAI) {
      const detParsed = parsePlainTextTrialBalance(extractedPdfText);
      const rec = computeReconciliation(detParsed.lines);
      if (detParsed.lines.length >= 3 && rec.isBalanced) {
        return {
          lines: detParsed.lines,
          reconciliation: rec,
          detectedCurrencySymbol: detParsed.detectedCurrencySymbol,
          detectedCurrencyCode: detParsed.detectedCurrencyCode,
          hasExplicitCurrency: detParsed.hasExplicitCurrency,
          detectedCompanyName: detParsed.detectedCompanyName,
          detectedPeriod: detParsed.detectedPeriod,
          parserMethod: 'deterministic_pdf_text',
          warnings: detParsed.warnings,
        };
      }
    }

    // If the PDF has a digital text layer, send compact extracted text to Gemini (10x faster than raw PDF binary!)
    if (hasTextLayer && extractedPdfText.length > 60) {
      const aiResult = await extractTrialBalanceWithGemini({
        rawText: extractedPdfText,
        fileName: params.originalName,
      });
      return {
        lines: aiResult.lines,
        reconciliation: computeReconciliation(aiResult.lines),
        detectedCurrencySymbol: aiResult.currencySymbol || '$',
        detectedCurrencyCode: aiResult.currencyCode || 'USD',
        hasExplicitCurrency: Boolean(aiResult.currencyCode),
        detectedCompanyName: aiResult.companyName,
        detectedPeriod: aiResult.reportingPeriod,
        parserMethod: 'gemini_text_extraction',
        warnings: [...warnings, ...aiResult.warnings],
      };
    }

    // Scanned / image-only PDF -> Gemini multimodal native PDF OCR
    const aiResult = await extractTrialBalanceWithGemini({
      mimeType: 'application/pdf',
      base64Data: params.buffer.toString('base64'),
      fileName: params.originalName,
    });
    return {
      lines: aiResult.lines,
      reconciliation: computeReconciliation(aiResult.lines),
      detectedCurrencySymbol: aiResult.currencySymbol || '$',
      detectedCurrencyCode: aiResult.currencyCode || 'USD',
      hasExplicitCurrency: Boolean(aiResult.currencyCode),
      detectedCompanyName: aiResult.companyName,
      detectedPeriod: aiResult.reportingPeriod,
      parserMethod: 'gemini_vision_ocr',
      warnings: [...warnings, ...aiResult.warnings],
    };
  }

  // 5. Images (PNG, JPG, JPEG, WEBP — photos/screenshots of printed or handwritten Trial Balances)
  if (
    ['png', 'jpg', 'jpeg', 'webp'].includes(ext) ||
    params.mimeType.startsWith('image/')
  ) {
    const normalizedMime =
      params.mimeType && params.mimeType.startsWith('image/')
        ? params.mimeType
        : ext === 'png'
          ? 'image/png'
          : ext === 'webp'
            ? 'image/webp'
            : 'image/jpeg';

    const aiResult = await extractTrialBalanceWithGemini({
      mimeType: normalizedMime,
      base64Data: params.buffer.toString('base64'),
      fileName: params.originalName,
    });
    return {
      lines: aiResult.lines,
      reconciliation: computeReconciliation(aiResult.lines),
      detectedCurrencySymbol: aiResult.currencySymbol || '$',
      detectedCurrencyCode: aiResult.currencyCode || 'USD',
      detectedCompanyName: aiResult.companyName,
      detectedPeriod: aiResult.reportingPeriod,
      parserMethod: 'gemini_vision_ocr',
      warnings: aiResult.warnings,
    };
  }

  throw new Error(
    `Unsupported file format (.${ext || 'unknown'}). Please upload PDF, Excel (.xlsx/.xls), CSV, Word (.docx/.doc), or Image (PNG/JPG).`
  );
}

export async function ingestRawText(
  rawText: string,
  preferAI = false,
  fileName = 'pasted-trial-balance.txt'
): Promise<IngestionResponse> {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Pasted trial balance text is empty.');
  }

  if (!preferAI) {
    const parsed = parsePlainTextTrialBalance(trimmed);
    if (parsed.lines.length > 0) {
      return {
        lines: parsed.lines,
        reconciliation: computeReconciliation(parsed.lines),
        detectedCurrencySymbol: parsed.detectedCurrencySymbol,
        detectedCurrencyCode: parsed.detectedCurrencyCode,
        hasExplicitCurrency: parsed.hasExplicitCurrency,
        detectedCompanyName: parsed.detectedCompanyName,
        detectedPeriod: parsed.detectedPeriod,
        parserMethod: 'deterministic_csv_text',
        warnings: parsed.warnings,
      };
    }
  }

  const aiResult = await extractTrialBalanceWithGemini({
    rawText: trimmed,
    fileName,
  });
  return {
    lines: aiResult.lines,
    reconciliation: computeReconciliation(aiResult.lines),
    detectedCurrencySymbol: aiResult.currencySymbol || '$',
    detectedCurrencyCode: aiResult.currencyCode || 'USD',
    hasExplicitCurrency: Boolean(aiResult.currencyCode),
    detectedCompanyName: aiResult.companyName,
    detectedPeriod: aiResult.reportingPeriod,
    parserMethod: 'gemini_text_extraction',
    warnings: aiResult.warnings,
  };
}
