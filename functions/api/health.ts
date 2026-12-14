import { jsonResponse, type PagesFunctionContext } from '../_shared.ts';

export const onRequestGet = async (context: PagesFunctionContext): Promise<Response> => {
  return jsonResponse({
    ok: true,
    service: 'finlens-ai',
    runtime: 'cloudflare-pages',
    aiConfigured: Boolean(context.env.GEMINI_API_KEY && context.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    aiGatewayEnabled: Boolean(context.env.CLOUDFLARE_AI_GATEWAY_URL),
  });
};
