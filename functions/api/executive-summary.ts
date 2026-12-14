import type {
  CompanyMetadata,
  ComputedFinancialPackage,
} from '../../src/types/financial.ts';
import { generateExecutiveSummaryWithGemini } from '../../server/geminiClient.ts';
import {
  getGeminiConfigFromEnv,
  jsonResponse,
  type PagesFunctionContext,
} from '../_shared.ts';

export const onRequestPost = async (context: PagesFunctionContext): Promise<Response> => {
  try {
    const body = (await context.request.json().catch(() => null)) as {
      metadata?: CompanyMetadata;
      financialPackage?: ComputedFinancialPackage;
    } | null;

    const metadata = body?.metadata;
    const financialPackage = body?.financialPackage;

    if (!metadata || !financialPackage) {
      return jsonResponse(
        { error: 'Missing metadata or computed financial package.' },
        400
      );
    }

    const commentary = await generateExecutiveSummaryWithGemini(
      metadata,
      financialPackage,
      getGeminiConfigFromEnv(context.env)
    );
    return jsonResponse({ commentary });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Executive commentary generation failed.';
    return jsonResponse({ error: message }, 502);
  }
};
