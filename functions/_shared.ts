import type { GeminiRuntimeConfig } from '../server/geminiClient.ts';

export interface CloudflareEnv {
  GEMINI_API_KEY?: string;
  CLOUDFLARE_AI_GATEWAY_URL?: string;
  CF_AIG_TOKEN?: string;
  GEMINI_MODEL?: string;
}

export interface PagesFunctionContext {
  request: Request;
  env: CloudflareEnv;
}

export const ALLOWED_EXTENSIONS = new Set([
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

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15MB hard cap

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function getGeminiConfigFromEnv(env: CloudflareEnv): GeminiRuntimeConfig {
  return {
    apiKey: env.GEMINI_API_KEY,
    gatewayUrl: env.CLOUDFLARE_AI_GATEWAY_URL,
    gatewayToken: env.CF_AIG_TOKEN,
    model: env.GEMINI_MODEL,
  };
}

export function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx + 1).toLowerCase() : '';
}

/**
 * Stack-safe base64 encoder for Uint8Array in Cloudflare Workers & browsers.
 */
export function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

/**
 * Lightweight zero-dependency DOCX (ZIP -> word/document.xml) extractor using
 * Web Standard DecompressionStream so Cloudflare Pages Functions do not need
 * Node-only stream libraries for .docx parsing.
 */
async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const writePromise = writer.write(new Uint8Array(compressed)).then(() => writer.close());
  const chunks: Uint8Array[] = [];
  const reader = ds.readable.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  await writePromise;
  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return merged;
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)));
}

export async function extractDocxXmlContent(
  bytes: Uint8Array
): Promise<{ rows: string[][]; rawText: string }> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-8');
  let xmlText = '';

  // Locate End of Central Directory (EOCD) signature 0x06054b50 from end of ZIP
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    return { rows: [], rawText: '' };
  }

  const centralDirOffset = view.getUint32(eocdOffset + 16, true);
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  let ptr = centralDirOffset;

  for (let entry = 0; entry < totalEntries && ptr + 46 <= bytes.length; entry++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const compressionMethod = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const fileNameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const fileName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + fileNameLen));
    ptr += 46 + fileNameLen + extraLen + commentLen;

    if (fileName === 'word/document.xml') {
      const localNameLen = view.getUint16(localHeaderOffset + 26, true);
      const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const slice = bytes.subarray(dataStart, dataStart + compressedSize);
      const contentBytes =
        compressionMethod === 0
          ? slice
          : compressionMethod === 8
            ? await inflateRawBytes(slice)
            : new Uint8Array();
      xmlText = decoder.decode(contentBytes);
      break;
    }
  }

  if (!xmlText) {
    return { rows: [], rawText: '' };
  }

  // Extract Word tables (<w:tr> -> <w:tc>)
  const rows: string[][] = [];
  const trMatches = xmlText.match(/<w:tr\b[\s\S]*?<\/w:tr>/g) ?? [];
  for (const tr of trMatches) {
    const tcMatches = tr.match(/<w:tc\b[\s\S]*?<\/w:tc>/g) ?? [];
    if (tcMatches.length === 0) continue;
    const cells = tcMatches.map((tc) => {
      const texts = Array.from(tc.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)).map((m) =>
        decodeXmlEntities(m[1])
      );
      return texts.join('').replace(/\s+/g, ' ').trim();
    });
    if (cells.some((c) => c.length > 0)) {
      rows.push(cells);
    }
  }

  // Extract plain paragraph lines
  const pMatches = xmlText.match(/<w:p\b[\s\S]*?<\/w:p>/g) ?? [];
  const lines = pMatches
    .map((p) =>
      Array.from(p.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g))
        .map((m) => decodeXmlEntities(m[1]))
        .join('')
        .trim()
    )
    .filter(Boolean);

  return { rows, rawText: lines.join('\n') };
}
