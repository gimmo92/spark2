/**
 * MBO on the core workflow engine: a ready-made "assegnazione a cascata" (each manager fills a table
 * with one row per direct report, the manager above approves) and the action that turns those rows
 * into draft schede. Italian content (templates are edited by HR afterwards).
 */
import { wfId, type Doc, type TableRow, type WfField, type WorkflowPlugin } from "@spark/core";
import type { ObjectiveDef, Scheda, SchedaItem } from "./mbo";

const norm = (s: string) => s.toLowerCase();
const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/\s|%|€/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".")) : NaN);

/** Columns of a table read as objective name, weight and target (by label, else by type). */
function columnsOf(f: WfField) {
  const cols = f.columns ?? [];
  const name = cols.find((c) => /obiettiv|nome|descrizione/.test(norm(c.label)) && c.type === "testo") ?? cols.find((c) => c.type === "testo");
  const weight = cols.find((c) => /peso/.test(norm(c.label))) ?? cols.find((c) => c.type === "percentuale");
  const target = cols.find((c) => /target|obiettivo numerico|valore/.test(norm(c.label)) && c !== name && c !== weight);
  return { name, weight, target };
}

export const mboWorkflow: WorkflowPlugin = {
  templates: [
    {
      id: "mbo-cascade",
      name: "Assegnazione obiettivi a cascata",
      description: "Ogni responsabile assegna obiettivi e pesi ai collaboratori diretti, approva il suo responsabile, le schede nascono in bozza",
      build: () => {
        const table: WfField = {
          id: wfId("f"),
          label: "Obiettivi dei collaboratori",
          type: "tabella",
          required: true,
          rowsFrom: "riporti",
          columns: [
            { id: wfId("c"), label: "Obiettivo", type: "testo" },
            { id: wfId("c"), label: "Peso %", type: "percentuale" },
            { id: wfId("c"), label: "Target", type: "testo" },
          ],
        };
        return {
          name: "Assegnazione obiettivi a cascata",
          description: "Il responsabile assegna gli obiettivi ai suoi collaboratori diretti",
          aboutPerson: true,
          starters: ["hr"],
          steps: [
            {
              id: wfId(),
              kind: "modulo",
              title: "Obiettivi dei collaboratori",
              role: "persona",
              dueDays: 14,
              escalateDays: 21,
              escalateTo: "hr",
              description: "Per ogni collaboratore indica gli obiettivi dell'anno con il loro peso (totale 100% per persona) e il target.",
              fields: [table, { id: wfId("f"), label: "Note per HR", type: "testo_lungo" }],
            },
            { id: wfId(), kind: "approvazione", title: "Approvazione del responsabile", role: "responsabile", onReject: "indietro", dueDays: 7 },
            { id: wfId(), kind: "azione", title: "Crea le schede in bozza", module: "mbo", action: "schede-da-tabella", params: { ciclo: String(new Date().getFullYear()) } },
            { id: wfId(), kind: "notifica", title: "Schede create", to: ["persona"], subject: "{workflow}: schede create", text: "Le schede MBO dei tuoi collaboratori sono state create in bozza: puoi completarle in Spark." },
          ],
        };
      },
    },
  ],
  actions: [
    {
      id: "schede-da-tabella",
      label: "Crea le schede MBO in bozza",
      description: "Una scheda in bozza per ogni persona delle tabelle del workflow (obiettivo, peso, target); senza tabelle, una scheda vuota per la persona interessata. Chi ha già una scheda del ciclo viene saltato.",
      params: [{ key: "ciclo", label: "Ciclo", placeholder: "2026" }],
      async run(ctx) {
        const cycle = ctx.params.ciclo?.trim() || ctx.now.slice(0, 4);
        const byPerson = new Map<string, SchedaItem[]>();
        for (const f of ctx.fields.filter((x) => x.type === "tabella")) {
          const rows = ctx.values[f.id];
          if (!Array.isArray(rows)) continue;
          const { name, weight, target } = columnsOf(f);
          for (const row of rows as TableRow[]) {
            const person = typeof row._person === "string" ? row._person : undefined;
            if (!person) continue;
            const list = byPerson.get(person) ?? [];
            const title = name ? String(row[name.id] ?? "").trim() : "";
            if (title) {
              const t = target ? num(row[target.id]) : NaN;
              const custom: ObjectiveDef = {
                id: wfId("ob"),
                name: title,
                cycle,
                category: "Utente",
                calc: "lineare",
                ...(Number.isNaN(t) ? { type: "qualitativo_pct", unit: "%", levels: [{ target: 100, payout: 100 }] } : { type: "quantitativo", unit: "", levels: [{ target: t, payout: 100 }] }),
                ...(target && Number.isNaN(t) && String(row[target.id] ?? "").trim() && { description: `Target: ${String(row[target.id]).trim()}` }),
              };
              const w = weight ? num(row[weight.id]) : NaN;
              list.push({ id: wfId("i"), weight: Number.isNaN(w) ? 0 : w, custom });
            }
            byPerson.set(person, list);
          }
        }
        if (!byPerson.size && ctx.subjectId) byPerson.set(ctx.subjectId, []);
        const existing = await ctx.read<Scheda & Doc>("schede");
        const has = new Set(existing.filter((s) => s.cycle === cycle && s.status !== "archiviata").flatMap((s) => s.assigneeIds));
        const created: Scheda[] = [];
        const skipped: string[] = [];
        for (const [person, items] of byPerson) {
          const u = ctx.users.find((x) => x.id === person);
          if (!u) continue;
          if (has.has(person)) {
            skipped.push(`${u.firstName} ${u.lastName}`);
            continue;
          }
          created.push({ id: wfId("sc"), name: `${u.firstName} ${u.lastName} · ${cycle}`, assigneeIds: [person], cycle, status: "bozza", items, updatedAt: ctx.now });
        }
        await ctx.write("schede", created as unknown as Doc[]);
        return `${created.length === 1 ? "Creata 1 scheda" : `Create ${created.length} schede`} in bozza (ciclo ${cycle})${skipped.length ? `; già presenti: ${skipped.join(", ")}` : ""}.`;
      },
    },
  ],
};
