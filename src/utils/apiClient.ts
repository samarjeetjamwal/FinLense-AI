/**
 * Safely parses JSON from fetch responses so empty or non-JSON server/proxy
 * responses produce a clear, actionable error instead of "Unexpected end of JSON input".
 */
export async function readApiJson<T>(res: Response, fallbackMessage: string): Promise<T> {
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
    throw new Error(
      `${fallbackMessage} (HTTP ${res.status}: ${snippet || 'Non-JSON response received from API endpoint.'})`
    );
  }

  if (!res.ok) {
    const errObj = parsed as { error?: string; message?: string };
    throw new Error(errObj?.error || errObj?.message || `${fallbackMessage} (HTTP ${res.status})`);
  }

  return parsed as T;
}
