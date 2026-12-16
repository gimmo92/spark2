/** Text normalisation and hashes for de-duplication (Web Crypto: same code in Deno and Node). */

/** Lower case, no accents, no HTML, links, e-mails or punctuation; one space between words. */
export function plainText(s: unknown): string {
  return String(s ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&[a-z]+;|&#\d+;/gi, " ")
    .replace(/https?:\/\/\S+|www\.\S+/gi, " ")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, " ")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Company name without legal form and punctuation ("Rossi S.p.A." = "rossi"). */
export function companyKey(s: unknown): string {
  return plainText(s)
    .replace(/\b(s ?p ?a|s ?r ?l ?s?|s ?a ?s|s ?n ?c|s ?c ?a ?r ?l|soc coop|societa cooperativa|spa|srl|srls|sas|snc|group|gruppo|italia|italy)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** JSON with keys sorted at every depth: the same payload always gives the same hash. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v ?? null);
}

/**
 * Keys of one job ad: `dedup` = normalised text + company + city + title (the same ad from two
 * sources, or reposted by an agency with the same text); `loose` = company + city + title, used to
 * merge reposts within 30 days whose text was cut or reworded by the source.
 */
export async function postingKeys(p: { title?: string; company?: string; city?: string; text?: string }) {
  const t = plainText(p.title);
  const c = companyKey(p.company);
  const city = plainText(p.city);
  return {
    dedup: await sha256(`${plainText(p.text).slice(0, 6000)}|${c}|${city}|${t}`),
    loose: await sha256(`${c}|${city}|${t}`),
  };
}
