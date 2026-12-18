import type { CompanyFacts } from "@/lib/data/providers/sec-edgar";

/**
 * TEST FIXTURE. A fictional company in the shape of an SEC companyfacts
 * payload. Used only by automated tests; never loaded by the application.
 */
const annual = (start: string, end: string, val: number, filed: string, accn = "0000000001-25-000001") => ({ start, end, val, accn, form: "10-K", filed });
const instant = (end: string, val: number, filed: string, accn = "0000000001-25-000001") => ({ end, val, accn, form: "10-K", filed });

export const FIXTURE_FACTS: CompanyFacts = {
  cik: 1,
  entityName: "Fixture Corp (test data)",
  facts: {
    dei: { EntityCommonStockSharesOutstanding: { units: { shares: [{ end: "2025-01-31", val: 1000, accn: "a", form: "10-K", filed: "2025-02-20" }] } } },
    "us-gaap": {
      // Older years use a legacy revenue concept, newer years the current one.
      SalesRevenueNet: { units: { USD: [annual("2022-01-01", "2022-12-31", 800, "2023-02-20")] } },
      Revenues: {
        units: {
          USD: [
            annual("2023-01-01", "2023-12-31", 1000, "2024-02-20"),
            // Restated in the following year's filing: the later filing must win.
            annual("2023-01-01", "2023-12-31", 1010, "2025-02-20"),
            annual("2024-01-01", "2024-12-31", 1200, "2025-02-20"),
            // A quarterly fact filed in a 10-K must be ignored.
            annual("2024-10-01", "2024-12-31", 330, "2025-02-20"),
          ],
        },
      },
      CostOfRevenue: { units: { USD: [annual("2023-01-01", "2023-12-31", 600, "2025-02-20"), annual("2024-01-01", "2024-12-31", 700, "2025-02-20")] } },
      OperatingIncomeLoss: { units: { USD: [annual("2023-01-01", "2023-12-31", 200, "2025-02-20"), annual("2024-01-01", "2024-12-31", 300, "2025-02-20")] } },
      NetIncomeLoss: { units: { USD: [annual("2022-01-01", "2022-12-31", 90, "2023-02-20"), annual("2023-01-01", "2023-12-31", 150, "2025-02-20"), annual("2024-01-01", "2024-12-31", 240, "2025-02-20")] } },
      IncomeTaxExpenseBenefit: { units: { USD: [annual("2024-01-01", "2024-12-31", 60, "2025-02-20")] } },
      IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest: { units: { USD: [annual("2024-01-01", "2024-12-31", 300, "2025-02-20")] } },
      EarningsPerShareDiluted: { units: { "USD/shares": [annual("2023-01-01", "2023-12-31", 0.15, "2025-02-20"), annual("2024-01-01", "2024-12-31", 0.24, "2025-02-20")] } },
      Assets: { units: { USD: [instant("2023-12-31", 2000, "2025-02-20"), instant("2024-12-31", 2400, "2025-02-20")] } },
      StockholdersEquity: { units: { USD: [instant("2023-12-31", 1000, "2025-02-20"), instant("2024-12-31", 1200, "2025-02-20")] } },
      CashAndCashEquivalentsAtCarryingValue: { units: { USD: [instant("2024-12-31", 500, "2025-02-20")] } },
      LongTermDebtNoncurrent: { units: { USD: [instant("2023-12-31", 380, "2025-02-20"), instant("2024-12-31", 350, "2025-02-20")] } },
      LongTermDebtCurrent: { units: { USD: [instant("2023-12-31", 20, "2025-02-20"), instant("2024-12-31", 50, "2025-02-20")] } },
      NetCashProvidedByUsedInOperatingActivities: { units: { USD: [annual("2024-01-01", "2024-12-31", 320, "2025-02-20")] } },
      PaymentsToAcquirePropertyPlantAndEquipment: { units: { USD: [annual("2024-01-01", "2024-12-31", 80, "2025-02-20")] } },
    },
  },
};
