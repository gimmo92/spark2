import { Banknote, BookOpen, ChartColumn, CloudSun, Goal, GraduationCap, Info, Settings, Star, Target, Workflow as WorkflowIcon } from "lucide-react";
import { companyNav, defineConfig, workflowModule, type Doc } from "@spark/core";
import { mboModule } from "@spark/mbo";
import { transparencyModule } from "@spark/transparency";
import { appraisalModule } from "@spark/appraisal";
import { skillsModule } from "@spark/skills";
import { okrModule } from "@spark/okr";
import { climateModule } from "@spark/climate";
import { trainingModule } from "@spark/training";
import { BUSINESS_UNITS, COMPANIES, TEAMS, buildSeedUsers, migrateUsers, EMAIL_DOMAIN } from "./seed/users";
import { SEED_OBJECTIVES, SEED_PRESETS, SEED_WORKFLOWS, buildSeedSchede } from "./seed/mbo";
import { LEGACY_LETTER_IDS, SEED_LETTERS } from "./seed/letters";
import type { User as SparkUser } from "@spark/core";
import type { Workflow } from "@spark/mbo";
import { EN } from "./i18n/en";

/** Demo client: Valmec S.p.A. (app.tryspark.it). Invented people and data. */
export default defineConfig({
  appName: "Spark",
  home: "/azienda/utenti",
  askMyData: true,
  letterImport: true,
  // English copy of this app (core and modules bring their own); users switch IT / EN from the menu
  messages: { en: EN },
  org: {
    name: "Valmec S.p.A.",
    emailDomains: [EMAIL_DOMAIN],
    companies: COMPANIES,
    businessUnits: BUSINESS_UNITS,
    teams: TEAMS,
  },
  modules: [mboModule, transparencyModule, appraisalModule, skillsModule, trainingModule, okrModule, climateModule, workflowModule],
  nav: [
    { label: "Profilo", href: "/profilo", icon: Info },
    { label: "Dashboard", href: "/dashboard", icon: ChartColumn },
    companyNav([
      { label: "Organigramma", href: "/azienda/organigramma", locked: true },
    ]),
    {
      id: "workflow",
      label: "Workflow",
      icon: WorkflowIcon,
      module: "workflow",
      children: [
        { label: "Le mie attività", href: "/workflow" },
        { label: "Avviati", href: "/workflow/avviati", permission: "workflow.manage" },
        { label: "Configura", href: "/workflow/configura", permission: "workflow.manage" },
      ],
    },
    {
      id: "mbo",
      label: "MBO",
      icon: Target,
      module: "mbo",
      children: [
        { label: "Schede obiettivo", href: "/mbo/schede", permission: "mbo.schede.view" },
        { label: "Obiettivi", href: "/mbo/obiettivi", permission: "mbo.catalog.manage" },
        { label: "Workflow", href: "/mbo/workflow", permission: "mbo.workflow.manage" },
        { label: "Forecast", href: "/mbo/forecast", permission: "mbo.forecast.view" },
      ],
    },
    {
      id: "competenze",
      label: "Competenze",
      icon: BookOpen,
      module: "skills",
      children: [
        { label: "Libreria competenze", href: "/competenze" },
        { label: "Genera con AI", href: "/competenze/genera", permission: "skills.manage" },
        { label: "Piani di successione", href: "/competenze/successione", permission: "skills.succession" },
        { label: "Piani di carriera", href: "/competenze/piani-carriera", locked: true },
      ],
    },
    {
      id: "valutazioni",
      label: "Valutazioni",
      icon: Star,
      module: "appraisal",
      children: [
        { label: "Lista Valutazioni", href: "/valutazioni", permission: "appraisal.manage" },
        { label: "Da compilare", href: "/valutazioni/compila", permission: "appraisal.fill" },
        { label: "Report Individuale", href: "/valutazioni/report", permission: "appraisal.reports.view" },
        { label: "Calibrazione", href: "/valutazioni/calibrazione", permission: "appraisal.reports.view" },
        { label: "Skill Matrix", href: "/valutazioni/skill-matrix", permission: "appraisal.reports.view" },
      ],
    },
    { label: "OKR", href: "/okr", icon: Goal, module: "okr" },
    {
      id: "compensation",
      label: "Compensation",
      icon: Banknote,
      children: [
        { label: "Caricamento dati", href: "/caricamento-dati", permission: "transparency.manage", module: "transparency" },
        { label: "Benchmarks", href: "/benchmarks", permission: "transparency.view", module: "transparency" },
        { label: "Trasparenza salariale", href: "/trasparenza", permission: "transparency.view", module: "transparency" },
        { label: "Job grading", href: "/job-grading", permission: "transparency.view", module: "transparency" },
        { label: "Salary review", href: "/salary-review", permission: "salaryreview.propose", module: "transparency" },
        { label: "Salary bands", href: "/salary-bands", permission: "transparency.view", module: "transparency" },
        { label: "Minimi CCNL", href: "/minimi-ccnl", permission: "transparency.view", module: "transparency" },
      ],
    },
    {
      id: "clima",
      label: "Analisi di clima",
      icon: CloudSun,
      module: "climate",
      children: [
        { label: "Da compilare", href: "/clima/compila" },
        { label: "Crea analisi", href: "/clima/crea", permission: "climate.manage" },
        { label: "Risposte", href: "/clima/risposte", permission: "climate.results" },
      ],
    },
    {
      id: "formazione",
      label: "Formazione",
      icon: GraduationCap,
      module: "training",
      children: [
        { label: "Corsi", href: "/formazione/corsi" },
        { label: "Attestati", href: "/formazione/attestati", permission: "training.view" },
        { label: "Piani di formazione", href: "/formazione/piani", permission: "training.manage" },
      ],
    },
    { label: "Impostazioni", href: "/impostazioni", icon: Settings },
  ],
  dashboardTabs: [
    { label: "Chiedi all'AI", href: "/dashboard/ask", permission: "dashboard.view" },
    { label: "Generale", href: "/dashboard", exact: true, permission: "dashboard.view" },
    { label: "MBO", href: "/dashboard/mbo", permission: "mbo.dashboard.view", module: "mbo" },
  ],
  settingsTabs: [
    { label: "Permessi", href: "/impostazioni/permessi", permission: "access.manage" },
    { label: "MBO", href: "/impostazioni/mbo", permission: "mbo.settings.manage", module: "mbo" },
    { label: "Competenze", href: "/impostazioni/competenze", permission: "skills.manage", module: "skills" },
  ],
  seed: () => {
    const users = buildSeedUsers();
    return {
      users,
      schede: buildSeedSchede(users),
      objectives: SEED_OBJECTIVES,
      presets: SEED_PRESETS,
      workflows: SEED_WORKFLOWS,
      letters: SEED_LETTERS,
      settings: [{ id: "mbo", globalThresholdId: "ob-ebitda" }],
    };
  },
  migrate: (collection: string, items: Doc[]) => {
    if (collection === "users") return migrateUsers(items as SparkUser[]);
    if (collection === "workflows") return migrateWorkflowLetters(items as Workflow[]);
    return items;
  },
});

/** Demo workflows saved before letter templates existed point to a label: map it to the template id. */
function migrateWorkflowLetters(items: Workflow[]): Doc[] {
  const stale = (w: Workflow) => w.tasks.some((t) => t.letterTemplate && LEGACY_LETTER_IDS[t.letterTemplate]);
  if (!items.some(stale)) return items;
  return items.map((w) =>
    stale(w)
      ? { ...w, tasks: w.tasks.map((t) => (t.letterTemplate && LEGACY_LETTER_IDS[t.letterTemplate] ? { ...t, letterTemplate: LEGACY_LETTER_IDS[t.letterTemplate] } : t)) }
      : w,
  );
}
