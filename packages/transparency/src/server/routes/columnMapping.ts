import "server-only";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AI_MODEL, Anthropic, aiConfigured, claude, logActivity, requireCaller, throttled, type CallerConfig } from "@spark/core/server";
import { COLUMN_ROLES, getRoleLabel, type ColumnMapping, type ColumnRole } from "../../lib/columnRoles";
import { AI_MAPPING_ROLES, type ColumnProfile } from "../../lib/columnProfile";

/** What each field means for the analysis (unit and period matter: the voices are summed as they are). */
const HINTS: Partial<Record<ColumnRole, string>> = {
  [COLUMN_ROLES.employeeName]: "nome e cognome nella stessa colonna (solo se non ci sono colonne separate)",
  [COLUMN_ROLES.gender]: "M/F, uomo/donna",
  [COLUMN_ROLES.level]: "livello / categoria contrattuale CCNL (es. 3, B2, Quadro)",
  [COLUMN_ROLES.qualification]: "operaio / impiegato / quadro / dirigente",
  [COLUMN_ROLES.role]: "mansione, job title, posizione",
  [COLUMN_ROLES.baseSalary]: "RAL: retribuzione annua lorda fissa, ANNUA",
  [COLUMN_ROLES.ccnlMinimum]: "minimo tabellare / paga base, MENSILE",
  [COLUMN_ROLES.superminimo]: "superminimo non assorbibile, MENSILE",
  [COLUMN_ROLES.superminimoAssoluto]: "superminimo assorbibile (o superminimo senza specifica), MENSILE",
  [COLUMN_ROLES.senioritySteps]: "scatti di anzianità, MENSILE",
  [COLUMN_ROLES.forfaitOvertime]: "forfait / straordinario forfettizzato, MENSILE",
  [COLUMN_ROLES.otherFixedItems]: "altre voci fisse (indennità fisse, ad personam), MENSILE",
  [COLUMN_ROLES.reportedHourly]: "retribuzione oraria",
  [COLUMN_ROLES.mboBase100]: "bonus / MBO target, ANNUO",
  [COLUMN_ROLES.bonusMbo]: "bonus / MBO pagato, ANNUO",
  [COLUMN_ROLES.resultBonus]: "premio di risultato / PDR target, ANNUO",
  [COLUMN_ROLES.resultBonusPaid]: "premio di risultato pagato, ANNUO",
  [COLUMN_ROLES.overtime]: "straordinari pagati, ANNUO",
  [COLUMN_ROLES.variableAllowances]: "indennità variabili (turno, trasferta…), ANNUO",
  [COLUMN_ROLES.oneOffPayment]: "una tantum, ANNUO",
  [COLUMN_ROLES.fringeBenefits]: "fringe benefit (auto, alloggio…), ANNUO",
  [COLUMN_ROLES.companyWelfare]: "welfare aziendale, ANNUO",
  [COLUMN_ROLES.mealTicketAnnual]: "buoni pasto, ANNUO",
  [COLUMN_ROLES.partTimePct]: "percentuale part-time (100 = tempo pieno) o FTE",
  [COLUMN_ROLES.weeklyFullTimeHours]: "ore settimanali del tempo pieno",
  [COLUMN_ROLES.performanceScore]: "valutazione della performance complessiva",
  [COLUMN_ROLES.costCenterDescription]: "centro di costo / reparto / dipartimento (descrizione)",
  [COLUMN_ROLES.costCenterCode]: "codice centro di costo",
};

const FIELDS = AI_MAPPING_ROLES.map((r) => `- ${r}: ${getRoleLabel(r)}${HINTS[r] ? ` (${HINTS[r]})` : ""}`).join("\n");

const SYSTEM = `Ricevi le colonne di un file paghe italiano (una riga per dipendente) da usare per l'analisi del divario retributivo di genere (direttiva UE 2023/970).
Per ogni colonna hai l'intestazione, il tipo di valori, la quota di righe compilate e, per i numeri, minimo / mediana / massimo arrotondati; per i testi ripetuti alcuni valori.
Abbina le colonne ai campi di Spark qui sotto. Un campo al massimo una colonna, una colonna al massimo un campo.
Abbina solo quando sei ragionevolmente sicuro: meglio lasciare un campo vuoto che sbagliare. Usa anche i valori: una "RAL" con mediana sotto 5.000 è mensile, una colonna "Livello" con valori M/F non è il livello.
Le voci hanno un periodo (MENSILE / ANNUO): se una colonna è la voce giusta ma nel periodo sbagliato, abbinala lo stesso e scrivilo nelle note.
Nelle note (al massimo 5, brevi, in italiano, rivolte all'HR) scrivi solo cose utili per l'analisi: periodi da verificare, voci che sembrano sommare più campi, colonne importanti assenti (sesso, livello, RAL). Niente note se tutto è chiaro.
Campi:
${FIELDS}`;

const Answer = z.object({
  abbinamenti: z.array(z.object({ colonna: z.number().int(), campo: z.enum(AI_MAPPING_ROLES as [ColumnRole, ...ColumnRole[]]) })),
  note: z.array(z.string()),
});

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

function cleanProfiles(v: unknown): ColumnProfile[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 200).flatMap((c): ColumnProfile[] => {
    if (!c || typeof c !== "object") return [];
    const o = c as Record<string, unknown>;
    const index = num(o.index);
    const kind = o.kind;
    if (index == null || (kind !== "numero" && kind !== "testo" && kind !== "data" && kind !== "vuota")) return [];
    return [
      {
        index,
        header: str(o.header, 120),
        kind,
        filled: num(o.filled) ?? 0,
        distinct: num(o.distinct) ?? 0,
        ...(Array.isArray(o.examples) && { examples: o.examples.slice(0, 12).map((x) => str(x, 40)) }),
        ...(num(o.min) != null && { min: num(o.min), median: num(o.median), max: num(o.max) }),
      },
    ];
  });
}

function describe(c: ColumnProfile) {
  const parts = [`#${c.index} "${c.header || "(senza intestazione)"}"`, c.kind, `${c.filled}% compilata`];
  if (c.kind === "numero") parts.push(`min ${c.min} · mediana ${c.median} · max ${c.max}`);
  if (c.kind === "testo") parts.push(`${c.distinct} valori diversi`);
  if (c.examples?.length) parts.push(`valori: ${c.examples.join(" | ")}`);
  return parts.join(" · ");
}

/**
 * POST /api/transparency/column-mapping `{ columns: ColumnProfile[] }`: Claude matches the columns of
 * a payroll file that doesn't follow the Spark template to the analysis fields. Receives headers and
 * the shape of the values (computed in the browser), never the rows. Returns `{ mapping, notes }`.
 */
export function createColumnMappingRoute(config: CallerConfig) {
  async function POST(request: NextRequest) {
    const caller = await requireCaller(config);
    if (caller instanceof NextResponse) return caller;
    if (!caller.modules.includes("transparency") || !caller.can(caller.person, "transparency.manage"))
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    if (!aiConfigured()) return NextResponse.json({ error: "ai_config" }, { status: 503 });

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const columns = cleanProfiles(body?.columns).filter((c) => c.kind !== "vuota");
    if (!columns.length) return NextResponse.json({ error: "body" }, { status: 400 });
    if (throttled(`colmap:${caller.tenant ?? ""}`, 30)) return NextResponse.json({ error: "rate" }, { status: 429 });

    try {
      const message = await claude().beta.messages.parse({
        model: AI_MODEL,
        max_tokens: 4000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "low", format: betaZodOutputFormat(Answer) },
        system: SYSTEM,
        messages: [{ role: "user", content: `Colonne del file:\n${columns.map(describe).join("\n")}` }],
      });
      if (message.stop_reason === "refusal" || !message.parsed_output) throw new Error(`no_output:${message.stop_reason}`);
      const valid = new Set(columns.map((c) => c.index));
      const mapping: ColumnMapping = {};
      const used = new Set<number>();
      for (const { colonna, campo } of message.parsed_output.abbinamenti) {
        if (!valid.has(colonna) || used.has(colonna) || mapping[campo] != null) continue;
        mapping[campo] = colonna;
        used.add(colonna);
      }
      const notes = message.parsed_output.note.map((n) => n.trim().slice(0, 300)).filter(Boolean).slice(0, 5);
      logActivity({ tenant: caller.tenant, email: caller.email, staff: caller.staff, action: "ai:column-mapping", detail: `${used.size}/${columns.length} colonne` });
      return NextResponse.json({ mapping, notes });
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) return NextResponse.json({ error: "rate" }, { status: 429 });
      console.error("column mapping failed", e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
      return NextResponse.json({ error: "ai" }, { status: 502 });
    }
  }
  return { POST };
}
