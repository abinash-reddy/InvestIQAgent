# InvestIQ AI

An investment research workspace. You name a company, and it builds a structured report from the company's own SEC filings, with Google Gemini providing the written analysis. Every figure carries its unit, fiscal period, source filing and retrieval date. Anything that cannot be sourced is shown as "Data unavailable" rather than estimated.

InvestIQ AI provides informational and educational research support. It is not financial advice.

## Quick start

Requires Node.js 20 or newer.

```bash
npm install
cp .env.example .env.local   # then edit .env.local
npm run dev
```

Open http://localhost:3000.

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | For AI analysis | Your Google Gemini API key. Server-side only. |
| `GEMINI_MODEL` | For AI analysis | A model ID your key can use. Nothing is hardcoded. |
| `SEC_USER_AGENT` | Recommended | App name and contact email sent to the SEC, for example `MyApp/1.0 me@example.com`. Set this before deploying. |
| `ALPHA_VANTAGE_API_KEY` | Optional | Adds a delayed share-price quote. |

Without the Gemini variables the app still works. Reports are built from filing data only, and each AI section says why it is empty. Settings shows what is connected.

## What it does

- **Research agent** in ten stages: requirement analysis, company identification, data collection, business, financial, valuation, competitive and risk analysis, a review pass, and report assembly. Progress streams to the page as each stage finishes.
- **Reports** in 17 sections with KPI cards, charts, a peer table, a risk matrix, bull and bear cases and a source list. AI statements are labelled as filing-based, data-based or AI interpretation.
- **Assistant** beside each report. Answers mark sourced facts, AI views and missing information separately, and can look up other companies' filings.
- **Compare** two to five companies, with a warning when their fiscal periods do not line up.
- **Watchlist**, **saved research**, notes, and a **manual data** editor for companies outside SEC coverage.
- **Document analysis**: upload a PDF or text file and ask questions answered with page references.
- **Exports**: PDF, CSV (with provenance columns), JSON and print.

## Where the numbers come from

| Data | Source | Status shown |
|---|---|---|
| Company identity, filings | SEC EDGAR | Reported |
| Financial statements | SEC XBRL company facts (annual filings) | Reported, historical |
| Ratios, growth, margins | Calculated in `lib/data/calculations.ts` | Calculated, with formula |
| Share price | Typed in by you, or Alpha Vantage if configured | Manual or delayed |
| Valuation multiples | Calculated from the price above | Unavailable until a price exists |

Gemini never supplies figures. It receives the sourced data and filing excerpts and writes analysis about them. A review step checks AI text for numbers that do not match the data and for advice-style wording.

Limits to know about:

- Coverage is companies that file with the SEC (US-listed, including foreign filers of 20-F or 40-F).
- Figures are annual and as of the latest filing. There is no real-time price feed.
- There is no sign-in. Research, watchlist and documents are stored in this browser's IndexedDB and stay on the device.

## Project layout

```
app/
  page.tsx                 landing page
  (app)/                   workspace: dashboard, research, compare, watchlist, analysis, reports, settings
  api/                     server routes: status, companies/search, company/[cik], quote,
                           research (streaming), compare, chat, documents/ask
lib/
  ai/                      gemini.ts, prompts.ts, schemas.ts, research-agent.ts, report-generator.ts, chat.ts
  data/                    types, calculations, providers (sec-edgar, manual, quote)
  research/                report types, prompt context, peers, streaming client
  storage/                 IndexedDB and settings hooks
  export.ts                PDF, CSV, JSON
components/                landing, app shell and pages, report, research, ui (shadcn)
tests/                     unit tests and the browser smoke test
```

To add a data source, write a provider in `lib/data/providers/` that returns `CompanyFinancials` built from `DataPoint` values, each with a source and status.

## Checks

```bash
npm run typecheck    # TypeScript
npm run lint         # ESLint
npm test             # 43 unit tests (calculations, SEC parsing, Gemini error handling, report checks)
npm run build        # production build
npm run test:e2e     # 20-step browser test; needs a running server
```

The browser test drives Microsoft Edge through Playwright. Point it at a running server with `BASE_URL`, for example:

```bash
npm run build && npx next start -p 3211
BASE_URL=http://localhost:3211 npm run test:e2e
```

Test fixtures in `tests/fixtures/` describe a fictional company and are used only by the unit tests.

## Deploying to Vercel

1. Import the project.
2. Add `GEMINI_API_KEY`, `GEMINI_MODEL` and `SEC_USER_AGENT` as environment variables.
3. Deploy. No database or other service is needed.

The research route can run for several minutes on the deepest setting, so it declares `maxDuration = 300`. Check that your Vercel plan allows that.

## Disclaimer

InvestIQ AI provides informational and educational research support. AI-generated analysis may contain errors and should not be treated as personalized financial advice or a recommendation to buy or sell securities. Verify important information with primary sources and consult a qualified financial professional before making investment decisions.
