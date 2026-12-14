/**
 * Safely parses JSON from fetch responses so empty, HTML, or Cloudflare timeout (524)
 * responses produce a clear, actionable error instead of cryptic JSON parse failures.
 */
export async function readApiJson<T>(res: Response, fallbackMessage: string): Promise<T> {
  if (res.status === 524 || res.status === 504) {
    throw new Error(
      'Request timed out at Cloudflare (HTTP 524 — 100-second edge limit). For very large scanned PDFs, try uploading the Trial Balance as Excel (.xlsx) or CSV, or split the PDF into smaller page ranges.'
    );
  }

  const raw = await res.text();
  if (!raw || !raw.trim()) {
    throw new Error(
      `${fallbackMessage} (Server returned HTTP ${res.status} with an empty response. If deployed on Cloudflare Pages, ensure Pages Functions are deployed and GEMINI_API_KEY is saved in Settings → Variables and Secrets.)`
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const snippet = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
    if (/\b524\b|error code:\s*524/i.test(snippet)) {
      throw new Error(
        'Request timed out at Cloudflare (HTTP 524 — 100-second edge limit). For large scanned PDFs, try uploading as Excel (.xlsx)/CSV or splitting into fewer pages.'
      );
    }
    throw new Error(
      `${fallbackMessage} (HTTP ${res.status}: ${snippet || 'Non-JSON response received from API endpoint.'})`
    );
  }

  if (!res.ok) {
    const errObj = parsed as { error?: string | { message?: string }; message?: string };
    const extracted =
      typeof errObj?.error === 'string'
        ? errObj.error
        : typeof errObj?.error === 'object' && errObj.error?.message
          ? errObj.error.message
          : errObj?.message;

    if (extracted && /\b524\b|error code:\s*524/i.test(extracted)) {
      throw new Error(
        'AI extraction timed out at Cloudflare (HTTP 524 — 100-second limit). Digital PDFs are parsed directly in your browser; for large scanned PDFs, try splitting into smaller pages or uploading Excel/CSV.'
      );
    }
    throw new Error(extracted || `${fallbackMessage} (HTTP ${res.status})`);
  }

  return parsed as T;
}
