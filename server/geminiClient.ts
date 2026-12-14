import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AccountCategory,
  ComputedFinancialPackage,
  CompanyMetadata,
  CostBehavior,
  ExecutiveCommentary,
  TrialBalanceLine,
} from '../src/types/financial.ts';
import { ACCOUNT_CATEGORIES, COST_BEHAVIORS } from '../src/types/financial.ts';
import { classifyAccountDeterministic, defaultSubTypeForCategory } from '../src/engine/classifier.ts';

const DEFAULT_MODEL_NAME = 'gemini-4-hydrogen';

export interface GeminiRuntimeConfig {
  apiKey?: string;
  gatewayUrl?: string;
  gatewayToken?: string;
  model?: string;
}

function getProcessEnv(key: string): string | undefined {
  if (typeof process !== 'undefined' && process.env) {
    return process.env[key];
  }
  return undefined;
}

function resolveModelName(config?: GeminiRuntimeConfig): string {
  return (config?.model || getProcessEnv('GEMINI_MODEL') || DEFAULT_MODEL_NAME).trim();
}

function getAiClient(config?: GeminiRuntimeConfig): GoogleGenAI {
  const apiKey = (config?.apiKey ?? getProcessEnv('GEMINI_API_KEY') ?? '').trim();
  const gatewayUrl = (config?.gatewayUrl ?? getProcessEnv('CLOUDFLARE_AI_GATEWAY_URL') ?? '').trim();
  const gatewayToken = (config?.gatewayToken ?? getProcessEnv('CF_AIG_TOKEN') ?? '').trim();

  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Save your Google AI Studio API key in Cloudflare Settings > Variables and Secrets (or AI Studio Settings > Secrets) to enable AI extraction and CFO commentary.'
    );
  }

  const headers: Record<string, string> = {
    'User-Agent': 'aistudio-build',
  };
  if (gatewayToken) {
    headers['cf-aig-authorization'] = `Bearer ${gatewayToken}`;
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      ...(gatewayUrl ? { baseUrl: gatewayUrl.replace(/\/+$/, '') } : {}),
      headers,
    },
  });
}

function sanitizeCategory(raw: string, fallback: AccountCategory): AccountCategory {
  const match = ACCOUNT_CATEGORIES.find(
    (c) => c.toLowerCase() === String(raw || '').trim().toLowerCase()
  );
  return match ?? fallback;
}

function sanitizeCostBehavior(raw: string, fallback: CostBehavior): CostBehavior {
  const match = COST_BEHAVIORS.find(
    (b) => b.toLowerCase() === String(raw || '').trim().toLowerCase()
  );
  return match ?? fallback;
}

export interface AIExtractedTrialBalance {
  companyName?: string;
  reportingPeriod?: string;
  currencySymbol?: string;
  currencyCode?: string;
  lines: TrialBalanceLine[];
  warnings: string[];
}

export async function extractTrialBalanceWithGemini(
  params: {
    mimeType?: string;
    base64Data?: string;
    rawText?: string;
    fileName?: string;
  },
  runtimeConfig?: GeminiRuntimeConfig
): Promise<AIExtractedTrialBalance> {
  const ai = getAiClient(runtimeConfig);
  const modelName = resolveModelName(runtimeConfig);

  const promptText = `You are a Principal Chartered Accountant & IFRS 18 Specialist.
Extract EVERY account row from the provided Trial Balance document/image/text.
Rules:
1. Ignore header rows, subtotal rows, and Grand Total rows.
2. Extract accountCode (if present, else ""), accountName, debit (non-negative number, 0 if credit), credit (non-negative number, 0 if debit), and optional priorDebit / priorCredit if comparative period columns exist.
3. Convert Indian numbering (e.g., 12,34,567), parentheses negatives, and Dr/Cr suffixes into clean positive numeric debit or credit columns.
4. Classify each account into one of the exact 9 IFRS categories:
   "Revenue", "Direct Costs / COGS", "Indirect Operating Expenses", "Finance Costs", "Non-Current Assets", "Current Assets", "Equity", "Non-Current Liabilities", "Current Liabilities"
5. Tag expense accounts' costBehavior as "Fixed", "Variable", or "Semi-Variable" (and "N/A" for Balance Sheet & Revenue items).
6. Also detect companyName, reportingPeriod, currencySymbol (e.g. "$", "₹", "€", "KSh", "£"), and currencyCode (e.g. "USD", "INR", "EUR", "KES", "GBP").`;

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (params.base64Data && params.mimeType) {
    parts.push({
      inlineData: {
        mimeType: params.mimeType,
        data: params.base64Data,
      },
    });
  }

  parts.push({
    text: params.rawText
      ? `${promptText}\n\nDocument (${params.fileName ?? 'raw text'}):\n${params.rawText.slice(0, 45000)}`
      : `${promptText}\n\nSource File: ${params.fileName ?? 'Uploaded Document'}`,
  });

  const response = await ai.models.generateContent({
    model: modelName,
    contents: { parts },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          companyName: { type: Type.STRING },
          reportingPeriod: { type: Type.STRING },
          currencySymbol: { type: Type.STRING },
          currencyCode: { type: Type.STRING },
          warnings: { type: Type.ARRAY, items: { type: Type.STRING } },
          rows: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                accountCode: { type: Type.STRING },
                accountName: { type: Type.STRING },
                debit: { type: Type.NUMBER },
                credit: { type: Type.NUMBER },
                priorDebit: { type: Type.NUMBER },
                priorCredit: { type: Type.NUMBER },
                category: { type: Type.STRING },
                costBehavior: { type: Type.STRING },
              },
              required: ['accountName', 'debit', 'credit', 'category', 'costBehavior'],
            },
          },
        },
        required: ['rows'],
      },
    },
  });

  const rawJson = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawJson) as {
    companyName?: string;
    reportingPeriod?: string;
    currencySymbol?: string;
    currencyCode?: string;
    warnings?: string[];
    rows?: Array<{
      accountCode?: string;
      accountName: string;
      debit: number;
      credit: number;
      priorDebit?: number;
      priorCredit?: number;
      category: string;
      costBehavior: string;
    }>;
  };

  const rows = Array.isArray(parsed.rows) ? parsed.rows : [];
  const lines: TrialBalanceLine[] = rows
    .filter((r) => r && r.accountName && ((Number(r.debit) || 0) !== 0 || (Number(r.credit) || 0) !== 0))
    .map((r, idx) => {
      const debit = Math.max(0, Number(r.debit) || 0);
      const credit = Math.max(0, Number(r.credit) || 0);
      const det = classifyAccountDeterministic(r.accountName, debit, credit, r.accountCode ?? '');
      const category = sanitizeCategory(r.category, det.category);
      const costBehavior = sanitizeCostBehavior(r.costBehavior, det.costBehavior);
      const subType = category === det.category ? det.subType : defaultSubTypeForCategory(category);

      return {
        id: `ai-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        accountCode: (r.accountCode || String(1000 + idx * 10)).trim(),
        accountName: r.accountName.trim(),
        debit: Math.round(debit * 100) / 100,
        credit: Math.round(credit * 100) / 100,
        priorDebit: r.priorDebit ? Math.round(Math.max(0, Number(r.priorDebit)) * 100) / 100 : undefined,
        priorCredit: r.priorCredit ? Math.round(Math.max(0, Number(r.priorCredit)) * 100) / 100 : undefined,
        category,
        subType,
        costBehavior,
        semiVariablePct: costBehavior === 'Semi-Variable' ? 50 : undefined,
      };
    });

  return {
    companyName: parsed.companyName?.trim() || undefined,
    reportingPeriod: parsed.reportingPeriod?.trim() || undefined,
    currencySymbol: parsed.currencySymbol?.trim() || '$',
    currencyCode: parsed.currencyCode?.trim() || 'USD',
    lines,
    warnings: Array.isArray(parsed.warnings) ? parsed.warnings : [],
  };
}

export async function classifyAccountsWithGemini(
  lines: TrialBalanceLine[],
  runtimeConfig?: GeminiRuntimeConfig
): Promise<TrialBalanceLine[]> {
  const ai = getAiClient(runtimeConfig);
  const modelName = resolveModelName(runtimeConfig);
  const compactRows = lines.slice(0, 300).map((l) => ({
    id: l.id,
    code: l.accountCode,
    name: l.accountName,
    debit: l.debit,
    credit: l.credit,
  }));

  const response = await ai.models.generateContent({
    model: modelName,
    contents: `Classify these trial balance accounts according to IFRS 18 and Marginal Costing principles.
Allowed categories: ${ACCOUNT_CATEGORIES.join(', ')}.
Allowed costBehavior: ${COST_BEHAVIORS.join(', ')} (use "N/A" for Assets, Liabilities, Equity, Revenue; use "Fixed", "Variable", or "Semi-Variable" for Costs/Expenses).
Accounts JSON:
${JSON.stringify(compactRows)}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            category: { type: Type.STRING },
            costBehavior: { type: Type.STRING },
          },
          required: ['id', 'category', 'costBehavior'],
        },
      },
    },
  });

  const classified = JSON.parse((response.text ?? '[]').trim()) as Array<{
    id: string;
    category: string;
    costBehavior: string;
  }>;
  const map = new Map(classified.map((item) => [item.id, item]));

  return lines.map((line) => {
    const aiItem = map.get(line.id);
    if (!aiItem) return line;
    const det = classifyAccountDeterministic(line.accountName, line.debit, line.credit, line.accountCode);
    const category = sanitizeCategory(aiItem.category, line.category);
    const costBehavior = sanitizeCostBehavior(aiItem.costBehavior, line.costBehavior);
    const subType = category === det.category ? det.subType : defaultSubTypeForCategory(category);
    return {
      ...line,
      category,
      subType,
      costBehavior,
      semiVariablePct: costBehavior === 'Semi-Variable' ? (line.semiVariablePct ?? 50) : undefined,
    };
  });
}

export async function generateExecutiveSummaryWithGemini(
  metadata: CompanyMetadata,
  pkg: ComputedFinancialPackage,
  runtimeConfig?: GeminiRuntimeConfig
): Promise<ExecutiveCommentary> {
  const ai = getAiClient(runtimeConfig);
  const modelName = resolveModelName(runtimeConfig);

  const snapshot = {
    company: metadata.companyName,
    period: metadata.reportingPeriod,
    currency: `${metadata.currencyCode} (${metadata.currencySymbol})`,
    incomeStatementIFRS18: {
      revenueFromOperations: pkg.incomeStatement.revenueFromOperations,
      cogs: pkg.incomeStatement.cogs,
      grossProfit: pkg.incomeStatement.grossProfit,
      ebitda: pkg.incomeStatement.ebitda,
      operatingProfitIFRS18: pkg.incomeStatement.operatingProfit,
      investingIncome: pkg.incomeStatement.investingIncome,
      profitBeforeFinancingAndTaxIFRS18: pkg.incomeStatement.profitBeforeFinancingAndTax,
      financeCosts: pkg.incomeStatement.financeCosts,
      ebt: pkg.incomeStatement.ebt,
      taxExpense: pkg.incomeStatement.taxExpense,
      netProfit: pkg.incomeStatement.netProfit,
    },
    balanceSheet: {
      totalAssets: pkg.balanceSheet.totalAssets,
      totalNonCurrentAssets: pkg.balanceSheet.totalNonCurrentAssets,
      totalCurrentAssets: pkg.balanceSheet.totalCurrentAssets,
      cashAndEquivalents: pkg.balanceSheet.cashAndEquivalents,
      totalEquity: pkg.balanceSheet.totalShareholdersFunds,
      totalNonCurrentLiabilities: pkg.balanceSheet.totalNonCurrentLiabilities,
      totalCurrentLiabilities: pkg.balanceSheet.totalCurrentLiabilities,
      isBalanced: pkg.balanceSheet.isBalanced,
    },
    cashFlowIAS7: {
      mode: pkg.cashFlow.mode,
      cfo: pkg.cashFlow.netCashFromOperating,
      cfi: pkg.cashFlow.netCashFromInvesting,
      cff: pkg.cashFlow.netCashFromFinancing,
      netChangeInCash: pkg.cashFlow.netChangeInCash,
    },
    ratios: pkg.ratios.map((r) => ({
      name: r.name,
      category: r.category,
      value: r.formattedValue,
      health: r.health,
    })),
    marginalCosting: {
      pvRatioPct: pkg.marginalCosting.pvRatioPct,
      breakEvenSales: pkg.marginalCosting.breakEvenSales,
      marginOfSafetyPct: pkg.marginalCosting.marginOfSafetyPct,
      contributionMargin: pkg.marginalCosting.contributionMargin,
      fixedCosts: pkg.marginalCosting.fixedCosts,
    },
    duPont: pkg.duPont,
    altmanZ: pkg.altmanZ,
  };

  const response = await ai.models.generateContent({
    model: modelName,
    contents: `You are a seasoned CFO and Chartered Financial Analyst (CFA). Prepare an institutional, board-ready Executive Financial Commentary based strictly on the IFRS 18 & IAS 7 financial data provided below.
Cite exact computed figures and currency symbols from the data—do not invent numbers.
Keep prose crisp, analytical, and executive-grade.

Financial Package Snapshot:
${JSON.stringify(snapshot)}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          headline: { type: Type.STRING, description: 'Single crisp executive headline summarizing overall financial health' },
          executiveOverview: { type: Type.STRING, description: '2-3 sentence CFO synthesis citing exact revenue, operating profit, net profit, and cash/solvency posture' },
          keyStrengths: { type: Type.ARRAY, items: { type: Type.STRING }, description: '3-4 bullet points citing exact ratios/figures' },
          redFlagsAndRisks: { type: Type.ARRAY, items: { type: Type.STRING }, description: '2-4 specific financial risks or watch items grounded in the data' },
          workingCapitalEfficiency: { type: Type.STRING, description: 'Focused paragraph on liquidity, CCC/DSO/DIO/DPO, and IAS 7 operating cash conversion' },
          profitabilityDrivers: { type: Type.ARRAY, items: { type: Type.STRING }, description: '3-4 bullets referencing IFRS 18 operating margin, DuPont ROE levers, and CVP P/V ratio' },
          strategicRecommendations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                priority: { type: Type.STRING, description: 'Must be Immediate, Near-Term, or Strategic' },
                action: { type: Type.STRING },
                expectedImpact: { type: Type.STRING },
              },
              required: ['priority', 'action', 'expectedImpact'],
            },
          },
        },
        required: [
          'headline',
          'executiveOverview',
          'keyStrengths',
          'redFlagsAndRisks',
          'workingCapitalEfficiency',
          'profitabilityDrivers',
          'strategicRecommendations',
        ],
      },
    },
  });

  const data = JSON.parse((response.text ?? '{}').trim()) as Omit<ExecutiveCommentary, 'generatedAt'>;

  return {
    headline: data.headline || 'Executive Financial Assessment',
    executiveOverview: data.executiveOverview || '',
    keyStrengths: Array.isArray(data.keyStrengths) ? data.keyStrengths : [],
    redFlagsAndRisks: Array.isArray(data.redFlagsAndRisks) ? data.redFlagsAndRisks : [],
    workingCapitalEfficiency: data.workingCapitalEfficiency || '',
    profitabilityDrivers: Array.isArray(data.profitabilityDrivers) ? data.profitabilityDrivers : [],
    strategicRecommendations: (Array.isArray(data.strategicRecommendations)
      ? data.strategicRecommendations
      : []
    ).map((rec) => ({
      priority:
        rec.priority === 'Immediate' || rec.priority === 'Near-Term' || rec.priority === 'Strategic'
          ? rec.priority
          : 'Near-Term',
      action: rec.action || '',
      expectedImpact: rec.expectedImpact || '',
    })),
    generatedAt: new Date().toISOString(),
  };
}
