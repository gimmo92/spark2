import { transparencyPerson } from "./lib/person";
import { PROFILE_GROUP, SCOPES, type Doc, type PermissionDef, type SparkModule } from "@spark/core";
import { EN } from "./i18n/en";
import { transparencyAsk } from "./lib/ask";

const G = "Trasparenza retributiva";

/** Permissions of the pay transparency module (Impostazioni → Permessi). Ids are stored in levels: never rename. */
export const TRANSPARENCY_PERMISSIONS: PermissionDef[] = [
  { id: "transparency.profile.view", group: PROFILE_GROUP, label: "Vedere la retribuzione", hint: "Nella pagina della persona", scopes: SCOPES },
  {
    id: "transparency.view",
    group: G,
    label: "Vedere le analisi di trasparenza retributiva",
    hint: "Divari retributivi, report e dati dei singoli dipendenti",
  },
  {
    id: "transparency.manage",
    group: G,
    label: "Caricare e salvare le analisi di trasparenza retributiva",
    hint: "Caricare il tracciato, giustificare gli scostamenti, eliminare analisi",
  },
  {
    id: "salaryreview.manage",
    group: "Salary review",
    label: "Gestire la salary review",
    hint: "Cicli, budget e allocazione, regole, merit matrix, bande, approvazioni, chiusura",
  },
  {
    id: "salaryreview.propose",
    group: "Salary review",
    label: "Proporre gli aumenti nella propria scheda",
    hint: "Il manager compila la scheda dei suoi riporti diretti quando il ciclo è aperto",
    scopes: ["self", "all"],
    defaults: { MANAGER: ["self"] },
  },
];

/** Collection of saved analyses (one record per analysis, with the employees' pay data). */
export const PAY_ANALYSES = "payAnalyses";

/** Job evaluation of the company's roles (one record per role title, see lib/roleWeights). */
export const ROLE_WEIGHTS = "roleWeights";

/** Job family + standard level per role title (lib/leveling): the benchmark compares by them. */
export const ROLE_LEVELS = "roleLevels";

/** Job description and required skills per role (job grading). */
export const ROLE_PROFILES = "roleProfiles";

/** Official CCNL minimum pay tables (one record per contract of the payroll data). */
export const CCNL_TABLES = "ccnlTables";

/** Market benchmarks per role (one record per role title, see lib/benchmark). */
export const BENCHMARKS = "benchmarks";

/** Salary review cycles (pool, rules, merit matrix, bands, perimeter with pay, allocations): HR only. */
export const SR_CYCLES = "salaryReviewCycles";
/** One sheet per manager and cycle (their direct reports and proposals), owned by the manager. */
export const SR_SHEETS = "salaryReviewSheets";
/** Last raise per person (id = user id), written when a cycle is closed. */
export const SR_HISTORY = "salaryReviewHistory";

/** Pay transparency module: EU directive 2023/970 gender pay gap analysis on the Spark payroll template. */
export const transparencyModule: SparkModule = {
  id: "transparency",
  label: "Compensation",
  collections: [PAY_ANALYSES, ROLE_WEIGHTS, ROLE_LEVELS, BENCHMARKS, ROLE_PROFILES, CCNL_TABLES, SR_CYCLES, SR_SHEETS, SR_HISTORY],
  permissions: TRANSPARENCY_PERMISSIONS,
  messages: { en: EN },
  ask: transparencyAsk,
  person: { permission: "transparency.profile.view", sections: transparencyPerson },
  // pay data: readable and writable only with the module's permissions (enforced by /api/data)
  // benchmark scope chosen by the company (Benchmarks page)
  settingsAccess: { benchmark: ["transparency.manage"], jobGrading: ["transparency.manage"], salaryBands: ["transparency.manage"] },
  access: {
    [PAY_ANALYSES]: { view: "transparency.view", edit: ["transparency.manage"] },
    [ROLE_WEIGHTS]: { view: "transparency.view", edit: ["transparency.manage"] },
    [ROLE_LEVELS]: { view: "transparency.view", edit: ["transparency.manage"] },
    [BENCHMARKS]: { view: "transparency.view", edit: ["transparency.manage"] },
    [ROLE_PROFILES]: { view: "transparency.view", edit: ["transparency.manage"] },
    [CCNL_TABLES]: { view: "transparency.view", edit: ["transparency.manage"] },
    [SR_CYCLES]: { view: "salaryreview.manage", edit: ["salaryreview.manage"] },
    [SR_SHEETS]: {
      owners: (d: Doc) => [(d as Doc & { managerId?: string }).managerId ?? ""],
      view: "salaryreview.propose",
      edit: ["salaryreview.propose", "salaryreview.manage"],
    },
    [SR_HISTORY]: { view: "salaryreview.manage", edit: ["salaryreview.manage"] },
  },
};
