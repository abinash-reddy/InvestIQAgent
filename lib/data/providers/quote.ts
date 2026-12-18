import "server-only";
import type { PriceInput } from "../types";

/**
 * Optional share price adapter. Without ALPHA_VANTAGE_API_KEY no price
 * provider is connected and the app reports prices as unavailable; users can
 * still enter a price by hand. Alpha Vantage's free quote is end of day, so it
 * is always labelled "delayed", never live.
 */
export interface QuoteResult {
  configured: boolean;
  price: PriceInput | null;
  message: string;
}

export const quoteProviderConfigured = () => Boolean(process.env.ALPHA_VANTAGE_API_KEY?.trim());

export async function getQuote(ticker: string): Promise<QuoteResult> {
  const key = process.env.ALPHA_VANTAGE_API_KEY?.trim();
  if (!key) return { configured: false, price: null, message: "No share price source is connected. Enter a price manually, or set ALPHA_VANTAGE_API_KEY for delayed quotes." };
  try {
    const res = await fetch(`https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${encodeURIComponent(ticker)}&apikey=${key}`, { signal: AbortSignal.timeout(12_000), cache: "no-store" });
    const json = (await res.json()) as { "Global Quote"?: Record<string, string>; Note?: string; Information?: string };
    const q = json["Global Quote"];
    const price = q ? Number(q["05. price"]) : NaN;
    if (!q || !Number.isFinite(price) || price <= 0) {
      return { configured: true, price: null, message: json.Note || json.Information ? "The quote provider's request limit was reached. Price unavailable." : `The quote provider returned no price for ${ticker}.` };
    }
    return {
      configured: true,
      message: "Delayed quote (last trading day close).",
      price: { price, currency: "USD", asOf: q["07. latest trading day"] ?? new Date().toISOString().slice(0, 10), status: "delayed", sourceName: "Alpha Vantage (delayed)", sourceUrl: "https://www.alphavantage.co/" },
    };
  } catch {
    return { configured: true, price: null, message: "The quote provider could not be reached. Price unavailable." };
  }
}
