import { buOfTeam, type OrgConfig, type SparkConfig } from "../config";
import { fullName } from "../people/data";
import { RUN_STATUSES, WF_RUNS, allSteps, findStep, type WorkflowRun } from "../workflow/model";
import type { AskColumn, AskContext, AskRow, AskSource, AskTable } from "./model";

/** Columns about a person, shared by every table that has one record per person. */
export const PERSON_COLUMNS: AskColumn[] = [
  { key: "persona", label: "Persona", type: "persona" },
  { key: "ruolo", label: "Ruolo", type: "categoria" },
  { key: "team", label: "Team", type: "categoria" },
  { key: "societa", label: "Società", type: "categoria" },
  { key: "responsabile", label: "Responsabile", type: "persona" },
];

/** Values of `PERSON_COLUMNS` for a user id. */
export function personRow(ctx: Pick<AskContext, "users">, id: string | undefined): AskRow {
  const u = ctx.users.find((x) => x.id === id);
  if (!u) return {};
  const m = ctx.users.find((x) => x.id === u.managerId);
  return { persona: fullName(u), ruolo: u.role, team: u.team, societa: u.company, responsabile: m && fullName(m) };
}

/** Whole days between two ISO dates. */
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86_400_000);

function people(ctx: AskContext, org: OrgConfig, fields: SparkConfig["userFields"] = []): AskTable {
  const bu = buOfTeam(org);
  const reports = new Map<string, number>();
  for (const u of ctx.users) if (u.managerId && u.status === "attivo") reports.set(u.managerId, (reports.get(u.managerId) ?? 0) + 1);
  return {
    id: "persone",
    label: "Persone",
    hint: "Una riga per utente dell'azienda, anche disattivato: considera solo stato = Attivo se non è chiesto altro",
    columns: [
      ...PERSON_COLUMNS,
      { key: "bu", label: "Business Unit", type: "categoria" },
      { key: "livello", label: "Livello di accesso", type: "categoria" },
      { key: "stato", label: "Stato", type: "categoria" },
      { key: "riporti", label: "Riporti diretti", type: "numero" },
      { key: "ha_responsabile", label: "Ha un responsabile", type: "si_no" },
      { key: "creato", label: "Aggiunto in Spark il", type: "data", hint: "Non è la data di assunzione" },
      ...fields.map((f): AskColumn => ({ key: `extra_${f.key}`, label: f.label, type: f.type === "number" ? "numero" : "testo" })),
    ],
    rows: ctx.users.map((u) => ({
      ...personRow(ctx, u.id),
      bu: bu(u.team),
      livello: u.level,
      stato: u.status === "attivo" ? "Attivo" : "Disattivato",
      riporti: reports.get(u.id) ?? 0,
      ha_responsabile: !!u.managerId,
      creato: u.createdAt?.slice(0, 10),
      ...Object.fromEntries(fields.map((f) => [`extra_${f.key}`, u.extra?.[f.key]])),
    })),
  };
}

function workflowRuns(ctx: AskContext): AskTable[] {
  const runs = (ctx.data[WF_RUNS] ?? []) as WorkflowRun[];
  return [
    {
      id: "workflow",
      label: "Workflow avviati",
      hint: "Una riga per workflow avviato; la persona è quella a cui si riferisce",
      columns: [
        { key: "workflow", label: "Workflow", type: "categoria" },
        ...PERSON_COLUMNS,
        { key: "avviato_da", label: "Avviato da", type: "persona" },
        { key: "stato", label: "Stato", type: "categoria" },
        { key: "passaggio", label: "Passaggio attuale", type: "categoria" },
        { key: "in_attesa_di", label: "In attesa di", type: "persona" },
        { key: "in_ritardo", label: "In ritardo", type: "si_no" },
        { key: "avvio", label: "Avvio", type: "data" },
        { key: "fine", label: "Fine", type: "data" },
        { key: "giorni", label: "Durata (giorni)", type: "numero", hint: "Fino a oggi se ancora in corso" },
        { key: "passaggi", label: "Numero di passaggi", type: "numero" },
      ],
      rows: runs.map((r) => ({
        workflow: r.name,
        ...personRow(ctx, r.subjectId ?? r.startedBy),
        avviato_da: personRow(ctx, r.startedBy).persona,
        stato: RUN_STATUSES.find((s) => s.value === r.status)?.label,
        passaggio: r.current ? findStep(r.steps, r.current.stepId)?.title : undefined,
        in_attesa_di: r.current?.assignees
          .map((id) => personRow(ctx, id).persona)
          .filter(Boolean)
          .join(", "),
        in_ritardo: !!r.current?.due && r.current.due.slice(0, 10) < ctx.today,
        avvio: r.startedAt.slice(0, 10),
        fine: r.endedAt?.slice(0, 10),
        giorni: daysBetween(r.startedAt, r.endedAt ?? ctx.today),
        passaggi: allSteps(r.steps).length,
      })),
    },
  ];
}

/** Core tables (people, workflow runs) + those of the modules switched on. */
export function askSources(config: Pick<SparkConfig, "modules" | "userFields">, org: OrgConfig): AskSource[] {
  return [
    { tables: (ctx) => [people(ctx, org, config.userFields)], examples: [{ text: "Quante persone ci sono in ogni team?", collection: "users" }] },
    ...config.modules.flatMap((m) => (m.ask ? [m.ask] : [])),
    ...(config.modules.some((m) => m.id === "workflow") ? [{ tables: workflowRuns, examples: [{ text: "Quali workflow sono in ritardo?", collection: WF_RUNS }] }] : []),
  ];
}

/** Every table the user can query; a source that fails is left out. */
export async function askTables(sources: AskSource[], ctx: AskContext): Promise<AskTable[]> {
  const all = await Promise.allSettled(sources.map(async (s) => s.tables(ctx)));
  return all.flatMap((r) => (r.status === "fulfilled" ? r.value : [])).filter((t) => t.rows.length);
}
