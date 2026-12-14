/**
 * Layout-preserving tabular PDF text extractor built on `unpdf`.
 *
 * Groups PDF text fragments by vertical baseline (Y) and separates distant
 * horizontal columns (X) with tab characters (`\t`) so financial tables such
 * as Trial Balances (Tally, Zoho, QuickBooks, Xero, SAP, Excel-to-PDF) retain
 * their Debit/Credit column structure for deterministic parsing.
 */

export interface ExtractedPdfText {
  text: string;
  pageCount: number;
  hasTextLayer: boolean;
}

interface TextItemLike {
  str?: string;
  transform?: number[];
  width?: number;
}

interface PositionedToken {
  text: string;
  x: number;
  y: number;
  width: number;
}

const MAX_PAGES_TO_EXTRACT = 50;
const ROW_Y_TOLERANCE_PT = 3.5;
const COLUMN_GAP_THRESHOLD_PT = 10;

export async function extractTabularPdfText(bytes: Uint8Array): Promise<ExtractedPdfText> {
  const { getDocumentProxy } = await import('unpdf');
  // Pass a fresh copy so PDF.js worker transfer cannot detach caller's buffer
  const pdf = await getDocumentProxy(new Uint8Array(bytes));

  try {
    const totalPages = Math.min(pdf.numPages || 0, MAX_PAGES_TO_EXTRACT);
    const pageLines: string[] = [];
    let nonWhitespaceChars = 0;

    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      const rawItems = (textContent?.items ?? []) as TextItemLike[];

      const tokens: PositionedToken[] = [];
      for (const item of rawItems) {
        if (typeof item.str !== 'string') continue;
        const cleaned = item.str.replace(/\s+/g, ' ').trim();
        if (!cleaned) continue;
        const transform = Array.isArray(item.transform) ? item.transform : [];
        const x = typeof transform[4] === 'number' ? transform[4] : 0;
        const y = typeof transform[5] === 'number' ? transform[5] : 0;
        const width = typeof item.width === 'number' ? item.width : cleaned.length * 4.5;
        tokens.push({ text: cleaned, x, y, width });
        nonWhitespaceChars += cleaned.replace(/\s+/g, '').length;
      }

      if (tokens.length === 0) continue;

      // Sort top-to-bottom (higher PDF Y is higher on page), then left-to-right
      tokens.sort((a, b) => {
        if (Math.abs(b.y - a.y) > ROW_Y_TOLERANCE_PT) {
          return b.y - a.y;
        }
        return a.x - b.x;
      });

      // Cluster into horizontal table rows
      const rows: Array<{ y: number; items: PositionedToken[] }> = [];
      for (const token of tokens) {
        const match = rows.find((r) => Math.abs(r.y - token.y) <= ROW_Y_TOLERANCE_PT);
        if (match) {
          match.items.push(token);
        } else {
          rows.push({ y: token.y, items: [token] });
        }
      }

      rows.sort((a, b) => b.y - a.y);

      for (const row of rows) {
        row.items.sort((a, b) => a.x - b.x);
        let line = '';
        let prevEndX: number | null = null;

        for (const item of row.items) {
          if (prevEndX === null) {
            line = item.text;
          } else {
            const gap = item.x - prevEndX;
            if (gap >= COLUMN_GAP_THRESHOLD_PT) {
              line += `\t${item.text}`;
            } else if (gap >= 1.2) {
              line += ` ${item.text}`;
            } else {
              line += item.text;
            }
          }
          prevEndX = item.x + item.width;
        }

        const trimmed = line.trim();
        if (trimmed) {
          pageLines.push(trimmed);
        }
      }
    }

    const text = pageLines.join('\n');
    return {
      text,
      pageCount: pdf.numPages || 0,
      hasTextLayer: nonWhitespaceChars >= 40 && pageLines.length >= 2,
    };
  } finally {
    const destroyFn = (pdf as unknown as { destroy?: () => Promise<void> }).destroy;
    if (typeof destroyFn === 'function') {
      await destroyFn.call(pdf).catch(() => undefined);
    }
  }
}
