import { z } from "zod";

/** Zod schemas for every structured Gemini response and every API request body. */

export const DEPTHS = ["quick", "standard", "deep"] as const;
export type Depth = (typeof DEPTHS)[number];

/* ---------- API request bodies ---------- */

const priceInput = z.object({
  price: z.number().positive().max(10_000_000),
  currency: z.string().regex(/^[A-Z]{3}$/),
  asOf: z.string().max(40),
  status: z.enum(["manual", "delayed"]),
  sourceName: z.string().max(120),
  sourceUrl: z.string().max(300).optional(),
});

const manualDataset = z.object({
  id: z.string().max(80),
  name: z.string().min(1).max(160),
  ticker: z.string().max(12).optional(),
  industry: z.string().max(160).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  scale: z.number().positive(),
  sharesOutstanding: z.number().nullable().optional(),
  sourceNote: z.string().max(400).optional(),
  updatedAt: z.string().max(40),
  years: z
    .array(z.object({ fiscalYear: z.number().int().min(1900).max(2200), periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), values: z.record(z.string(), z.number().nullable()) }))
    .min(1)
    .max(12),
});

export const researchRequestSchema = z.object({
  query: z.string().max(600).optional().default(""),
  companyName: z.string().max(160).optional().default(""),
  ticker: z.string().max(12).optional().default(""),
  exchange: z.string().max(80).optional().default(""),
  timeframe: z.string().max(80).optional().default("Long term (5+ years)"),
  depth: z.enum(DEPTHS).optional().default("standard"),
  /** Set after the user picks a company from a clarification prompt. */
  cik: z.string().regex(/^\d{1,10}$/).optional(),
  competitors: z.array(z.string().max(12)).max(4).optional().default([]),
  price: priceInput.nullable().optional(),
  manual: manualDataset.optional(),
  model: z.string().max(90).optional(),
  useSearchGrounding: z.boolean().optional().default(false),
});
export type ResearchRequest = z.infer<typeof researchRequestSchema>;

/* ---------- Gemini structured outputs ---------- */

export const requirementSchema = z.object({
  isCompanyResearchRequest: z.boolean().describe("False if the text is not a request to research a company."),
  companyName: z.string().describe("Company name as the user wrote or clearly implied it. Empty if none."),
  ticker: z.string().describe("Ticker only if the user wrote it explicitly, or you are certain of it. Otherwise empty."),
  tickerStatedByUser: z.boolean(),
  exchangeOrCountry: z.string(),
  objective: z.string().describe("One sentence restating the research objective."),
  timeHorizon: z.string(),
  focusAreas: z.array(z.string()).max(6),
});
export type Requirement = z.infer<typeof requirementSchema>;

const basis = z
  .enum(["filing", "reported_data", "ai_interpretation"])
  .describe("filing = stated in the provided filing excerpt; reported_data = follows directly from the provided financial figures; ai_interpretation = your own judgement or general knowledge.");

const insight = z.object({
  text: z.string(),
  basis,
  reference: z.string().describe("For filing or reported_data: where it comes from, e.g. 'Form 10-K, Item 1' or 'Revenue FY2024 to FY2025'. Empty for ai_interpretation."),
});
export type Insight = z.infer<typeof insight>;

export const businessSchema = z.object({
  overview: z.string().describe("Two to four sentences on what the company does."),
  businessModel: z.array(insight).max(6),
  productsAndServices: z.array(z.object({ name: z.string(), description: z.string() })).max(8),
  revenueStreams: z.array(insight).max(6),
  customerSegments: z.array(insight).max(5),
  competitivePositioning: z.array(insight).max(5),
  industryDynamics: z.array(insight).max(6),
  growthDrivers: z.array(insight).max(6),
  strengths: z.array(insight).max(5),
  weaknesses: z.array(insight).max(5),
  competitors: z
    .array(z.object({ name: z.string(), ticker: z.string().describe("US-listed ticker if you are confident of it, otherwise empty."), rationale: z.string() }))
    .max(5),
});
export type BusinessAnalysis = z.infer<typeof businessSchema>;

export const financialSchema = z.object({
  performanceSummary: z.string(),
  revenueAndProfitability: z.array(insight).max(7),
  balanceSheet: z.array(insight).max(6),
  cashFlow: z.array(insight).max(6),
  valuation: z.object({
    summary: z.string(),
    points: z.array(insight).max(6),
    assumptions: z.array(z.string()).max(6),
    unavailable: z.array(z.string()).max(8).describe("Valuation inputs or comparisons that could not be assessed with the provided data."),
  }),
  dataGaps: z.array(z.string()).max(8),
});
export type FinancialAnalysis = z.infer<typeof financialSchema>;

const level = z.enum(["low", "medium", "high"]);
export const RISK_CATEGORIES = ["business", "financial", "competitive", "regulatory", "industry", "market", "governance"] as const;
export const riskSchema = z.object({
  risks: z
    .array(
      z.object({
        category: z.enum(RISK_CATEGORIES),
        title: z.string(),
        description: z.string(),
        likelihood: level,
        impact: level,
        basis,
        reference: z.string(),
      }),
    )
    .max(14),
});
export type RiskAnalysis = z.infer<typeof riskSchema>;

const caseItem = z.object({ title: z.string(), argument: z.string() });
export const synthesisSchema = z.object({
  executiveSummary: z.string().describe("Four to seven sentences. No recommendation to buy, sell or hold. No price target."),
  keyTakeaways: z.array(z.string()).max(6),
  bullCase: z.array(caseItem).max(5),
  bearCase: z.array(caseItem).max(5),
  growthOpportunities: z.array(insight).max(6),
  competitiveComparison: z.string().describe("Narrative comparison with the peers in the provided peer table. Empty if no peer data was provided."),
  limitations: z.array(z.string()).max(8),
});
export type Synthesis = z.infer<typeof synthesisSchema>;

export const REVIEW_TYPES = ["unsupported_claim", "missing_data", "period_inconsistency", "contradiction", "calculation", "missing_citation", "unclear_assumption"] as const;
export const reviewSchema = z.object({
  overallAssessment: z.string(),
  issues: z
    .array(
      z.object({
        type: z.enum(REVIEW_TYPES),
        severity: level,
        section: z.string(),
        description: z.string(),
        suggestion: z.string(),
      }),
    )
    .max(12),
});
export type Review = z.infer<typeof reviewSchema>;

export const documentAnswerSchema = z.object({
  answer: z.string().describe("Answer grounded only in the provided document pages."),
  answeredFromDocuments: z.boolean().describe("False if the documents do not contain the answer."),
  citations: z
    .array(z.object({ document: z.string(), page: z.number().int(), quote: z.string().describe("Short verbatim quote (under 30 words) from that page that supports the answer.") }))
    .max(8),
  notCovered: z.array(z.string()).max(5).describe("Parts of the question the documents do not cover."),
});
export type DocumentAnswer = z.infer<typeof documentAnswerSchema>;

export const compareInsightSchema = z.object({
  summary: z.string(),
  positioning: z.array(z.object({ company: z.string(), assessment: z.string() })).max(5),
  caveats: z.array(z.string()).max(6),
});
export type CompareInsight = z.infer<typeof compareInsightSchema>;
