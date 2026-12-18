import type { BusinessAnalysis, Depth, FinancialAnalysis, Requirement, Review, RiskAnalysis, Synthesis } from "@/lib/ai/schemas";
import type { CompanyFinancials, CompanyIdentity, CompanyMatch, DataPoint, SourceRef, Valuation } from "@/lib/data/types";

export const STAGES = [
  { id: "requirements", label: "Requirement analysis", ai: true },
  { id: "identification", label: "Company identification", ai: false },
  { id: "data", label: "Data collection", ai: false },
  { id: "business", label: "Business analysis", ai: true },
  { id: "financial", label: "Financial analysis", ai: true },
  { id: "valuation", label: "Valuation analysis", ai: false },
  { id: "competitive", label: "Competitive analysis", ai: false },
  { id: "risk", label: "Risk analysis", ai: true },
  { id: "review", label: "AI research review", ai: true },
  { id: "report", label: "Final research report", ai: true },
] as const;
export type StageId = (typeof STAGES)[number]["id"];
export type StageStatus = "pending" | "running" | "done" | "skipped" | "error";

export interface StageState {
  id: StageId;
  label: string;
  status: StageStatus;
  detail?: string;
}

export type ResearchEvent =
  | { type: "stage"; stage: StageState }
  | { type: "clarify"; message: string; candidates: CompanyMatch[] }
  | { type: "result"; report: ResearchReport }
  | { type: "error"; message: string; code?: string };

export const PEER_METRICS = ["revenue", "netIncome", "epsDiluted", "freeCashFlow", "totalDebt"] as const;
export const PEER_RATIOS = ["revenueGrowth", "grossMargin", "operatingMargin", "netMargin", "debtToEquity", "roe"] as const;

export interface PeerRow {
  identity: CompanyIdentity;
  currency: string;
  periodLabel?: string;
  periodEnd?: string;
  values: Record<string, DataPoint>;
  sourceUrl?: string;
  retrievedAt?: string;
  /** Why this peer was included. */
  origin: "subject" | "user" | "ai";
  rationale?: string;
  error?: string;
}

export interface AiStageError {
  stage: StageId | "grounding";
  code: string;
  message: string;
}

export interface CheckResult {
  id: string;
  label: string;
  status: "pass" | "warn" | "info";
  detail: string;
}

export interface ResearchReport {
  id: string;
  createdAt: string;
  request: { query: string; timeframe: string; depth: Depth; objective: string };
  requirement?: Requirement;
  company: CompanyIdentity;
  identificationNote: string;
  financials: CompanyFinancials;
  valuation: Valuation;
  peers: PeerRow[];
  peerWarnings: string[];
  unresolvedCompetitors: { name: string; reason: string }[];
  filing?: { form: string; filed: string; url: string; sections: string[] };
  ai: {
    status: "complete" | "partial" | "unavailable";
    model?: string;
    errors: AiStageError[];
    business?: BusinessAnalysis;
    financial?: FinancialAnalysis;
    risks?: RiskAnalysis;
    synthesis?: Synthesis;
    review?: Review;
    recentDevelopments?: { text: string; sources: { title: string; url: string }[] };
  };
  checks: CheckResult[];
  sources: SourceRef[];
  stages: StageState[];
  disclaimer: string;
}

/** A report plus workspace-only fields. Stored in the browser. */
export interface SavedResearch {
  id: string;
  createdAt: string;
  updatedAt: string;
  report: ResearchReport;
  notes?: string;
  chat?: ChatMessage[];
}

export interface ChatSegment {
  kind: "fact" | "view" | "missing";
  text: string;
}
export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  segments?: ChatSegment[];
  toolsUsed?: string[];
  at: string;
  error?: boolean;
}
