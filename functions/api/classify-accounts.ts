import type { TrialBalanceLine } from '../../src/types/financial.ts';
import { classifyAccountsWithGemini } from '../../server/geminiClient.ts';
import {
  getGeminiConfigFromEnv,
  jsonResponse,
  type PagesFunctionContext,
} from '../_shared.ts';

export const onRequestPost = async (context: PagesFunctionContext): Promise<Response> => {
  try {
    const body = (await context.request.json().catch(() => null)) as {
      lines?: TrialBalanceLine[];
    } | null;

    const lines = body?.lines;
    if (!Array.isArray(lines) || lines.length === 0) {
      return jsonResponse(
        { error: 'No trial balance accounts provided for classification.' },
        400
      );
    }
    if (lines.length > 500) {
      return jsonResponse(
        { error: 'Maximum 500 trial balance lines supported per AI classification pass.' },
        400
      );
    }

    const classifiedLines = await classifyAccountsWithGemini(
      lines,
      getGeminiConfigFromEnv(context.env)
    );
    return jsonResponse({ lines: classifiedLines });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'AI classification failed.';
    return jsonResponse({ error: message }, 502);
  }
};
