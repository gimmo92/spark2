/**
 * Company data providers. None is wired yet (owner: "es. Openapi Company, da collegare dopo"): a provider
 * implements `lookup` and is picked with the secret MARKET_ENRICH_PROVIDER. Without one, companies keep
 * what the sources gave (TheirStack: employees, revenue, domain) and only the probable CCNL is estimated.
 */
export interface CompanyFacts {
  vat?: string;
  ateco?: string;
  atecoSection?: string;
  employees?: number;
  revenueEur?: number;
  province?: string;
  isGroup?: boolean;
}

export interface CompanyProvider {
  id: string;
  /** Price of one lookup in euro (budget reservation). */
  eurPerLookup: number;
  lookup(c: { name: string; vat: string | null; domain: string | null }): Promise<CompanyFacts | null>;
}

const PROVIDERS: Record<string, () => CompanyProvider> = {
  // openapi: () => openapiCompany(Deno.env.get("OPENAPI_TOKEN")!),
};

export function companyProvider(id: string | undefined): CompanyProvider | null {
  return id && PROVIDERS[id] ? PROVIDERS[id]() : null;
}
