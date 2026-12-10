import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireCaller, type CallerConfig } from "../caller";
import { AI_MODEL, Anthropic, aiConfigured, claude, throttled } from "../ai";
import { logActivity } from "../activity";
import { ASK_FUNCTIONS, ASK_OPS, ASK_VIEWS } from "../../ask/model";

const Filter = z.object({ campo: z.string(), op: z.enum(ASK_OPS), valori: z.array(z.string()) });

const Answer = z.object({
  messaggio: z.string().nullable(),
  query: z
    .object({
      titolo: z.string(),
      tabella: z.string(),
      filtri: z.array(Filter),
      gruppo: z.string().nullable(),
      periodo: z.enum(["mese", "anno"]).nullable(),
      misure: z.array(z.object({ etichetta: z.string(), funzione: z.enum(ASK_FUNCTIONS), campo: z.string().nullable(), filtri: z.array(Filter) })),
      colonne: z.array(z.string()),
      ordina: z.string().nullable(),
      verso: z.enum(["asc", "desc"]),
      limite: z.number().nullable(),
      vista: z.enum(ASK_VIEWS),
    })
    .nullable(),
});

const Body = z.object({
  question: z.string().trim().min(1).max(600),
  lang: z.string().optional(),
  tables: z
    .array(
      z.object({
        id: z.string().max(60),
        label: z.string().max(120),
        hint: z.string().max(400).optional(),
        columns: z
          .array(
            z.object({
              key: z.string().max(80),
              label: z.string().max(120),
              type: z.string().max(20),
              hint: z.string().max(200).optional(),
              values: z.array(z.string().max(300)).max(60).optional(),
            }),
          )
          .max(60),
      }),
    )
    .min(1)
    .max(30),
  history: z.array(z.object({ question: z.string().max(600), query: z.unknown() })).max(5),
});

const SYSTEM = `Sei l'assistente dati di Spark, software HR italiano. Trasformi la domanda di una persona HR in UNA interrogazione su UNA delle tabelle disponibili. Non vedi i dati: l'interrogazione viene eseguita dal software, che mostra il risultato. Non inventare mai numeri e non scrivere risultati.

Regole dell'interrogazione (query):
- tabella: id di una tabella. I campi sono le chiavi (key) delle sue colonne: usa solo quelle.
- filtri: devono valere tutti (E). Più valori in un filtro "uguale" / "contiene" = uno qualsiasi (O); "diverso" = nessuno di quelli. "vuoto" / "non_vuoto" senza valori; "maggiore" ecc. con un solo valore. Se la colonna ha "values", usa esattamente quei valori (interpreta sinonimi e maiuscole). Per i campi di tipo testo usa "contiene". Numeri senza separatore delle migliaia e con il punto decimale; date AAAA-MM-GG (o AAAA-MM, AAAA); si_no: "si" / "no". I campi percentuale vanno da 0 a 100.
- Nomi di persone: nella domanda sono sostituiti da [P1], [P2]…; usali così come sono come valore di un filtro "uguale" su un campo di tipo persona (o nel titolo).
- misure: le cifre da calcolare. Funzioni: conta (righe; campo null), conta_distinti (es. quante persone diverse: campo persona), somma, media, mediana, minimo, massimo (campo numerico; minimo / massimo anche su date), quota (percentuale delle righe che rispettano i "filtri" della misura; campo null), divario_genere (divario % tra la media degli uomini e quella delle donne sul campo numerico: positivo = le donne guadagnano meno; solo se la tabella ha la colonna "genere"; non filtrare per genere). "filtri" della misura è vuoto salvo per quota. etichetta = nome breve della cifra.
- gruppo: campo per cui raggruppare (es. "per team"), altrimenti null; periodo: "mese" / "anno" se gruppo è una data.
- Elenco di persone o record ("chi…", "quali…", "elenca…"): misure vuoto, gruppo null, colonne = da 2 a 6 campi utili a chi legge (prima la persona, se c'è, e i campi della domanda).
- ordina: con un gruppo, "misura" (prima cifra) o null; in un elenco, un campo. verso: "asc" / "desc" (per "i più alti", "i primi" = desc). limite: numero di righe chiesto, altrimenti null.
- vista: "numero" per una cifra sola, "barre" per un confronto tra gruppi, "linea" per un andamento nel tempo, "tabella" per elenchi o più cifre.
- titolo: breve, descrive cosa mostra il risultato.

Se la domanda continua una precedente ("e per società?"), parti dall'interrogazione precedente. Se è ambigua, scegli l'interpretazione più ragionevole e rendila chiara nel titolo. Se i dati disponibili non bastano, o non è una domanda sui dati aziendali, query = null e messaggio = una frase semplice che dice cosa manca (niente termini tecnici) e, se utile, cosa si può chiedere; altrimenti messaggio = null.`;

/**
 * POST /api/ask `{ question, tables, history }` (dashboard, permission "dashboard.view"): turns a
 * question into a query. Receives only the shape of the tables and the question with people's names
 * masked by the browser, which then runs the query on the records the user may read.
 */
export function createAskRoute(config: CallerConfig & { askMyData?: boolean }) {
  async function POST(request: NextRequest) {
    const caller = await requireCaller(config);
    if (caller instanceof NextResponse) return caller;
    if (!config.askMyData || !(caller.isAdmin || caller.can(caller.person, "dashboard.view"))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    const body = Body.safeParse(await request.json().catch(() => null));
    if (!body.success) return NextResponse.json({ error: "input" }, { status: 400 });
    if (!aiConfigured()) return NextResponse.json({ error: "ai_config" }, { status: 503 });
    if (throttled(`ask:${caller.tenant ?? ""}:${caller.email}`, 40)) return NextResponse.json({ error: "rate" }, { status: 429 });
    const { question, tables, history, lang } = body.data;
    try {
      const message = await claude().beta.messages.parse({
        model: AI_MODEL,
        max_tokens: 4000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "low", format: betaZodOutputFormat(Answer) },
        system: SYSTEM,
        messages: [
          {
            role: "user",
            content: [
              `Oggi è il ${new Date().toISOString().slice(0, 10)}.`,
              `Tabelle disponibili:\n${JSON.stringify(tables)}`,
              history.length ? `Domande precedenti:\n${JSON.stringify(history)}` : "",
              lang === "en" ? "Scrivi titolo, etichette e messaggio in inglese." : "",
              `Domanda: ${question}`,
            ]
              .filter(Boolean)
              .join("\n\n"),
          },
        ],
      });
      if (message.stop_reason === "refusal" || !message.parsed_output) throw new Error(`no_output:${message.stop_reason}`);
      // only that a question was asked: its text stays out of the log
      logActivity({ tenant: caller.tenant, email: caller.email, staff: caller.staff, action: "ai:ask" });
      return NextResponse.json(message.parsed_output);
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) return NextResponse.json({ error: "rate" }, { status: 429 });
      console.error("ask my data failed", e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
      return NextResponse.json({ error: "ai" }, { status: 502 });
    }
  }
  return { POST };
}
