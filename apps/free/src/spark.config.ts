import { Banknote, BookOpen, ChartColumn, CloudSun, Goal, GraduationCap, Info, Settings, Star, Target, Workflow as WorkflowIcon } from "lucide-react";
import { companyNav, defineConfig, workflowModule } from "@spark/core";
import { mboModule } from "@spark/mbo";
import { transparencyModule } from "@spark/transparency";
import { EN } from "./i18n/en";

/**
 * Spark Free (free.tryspark.it): several companies share this app (multi-tenant). Spark staff create
 * each company from the "Aziende" page and invite its first admin; companies only use the pay
 * transparency module; staff can switch on more modules per company in the Spark panel (/spark).
 * A company that buys Spark moves to its own app (scripts/migrate-tenant).
 */
export default defineConfig({
  appName: "Spark",
  multiTenant: true,
  // no "working on company X" bar: staff switch company from the Spark panel
  tenantBar: false,
  // welcome wizard for a new company's admin: sector, activity, size, headquarters, contracts (AI analyses, benchmarks)
  onboarding: true,
  home: "/trasparenza",
  messages: { en: EN },
  // the rest of Spark is shown locked: what a company gets when it moves to a paid plan
  lockedHint: "Non incluso nel piano Free: scrivici per attivarlo",
  // per-tenant: the company name comes from the settings document "org" written when the tenant is created
  org: { name: "Spark", emailDomains: [], companies: [], teams: [] },
  modules: [transparencyModule, mboModule, workflowModule],
  // core workflow engine: built in, off until Spark staff switch it on (Pannello Spark)
  modulesOff: ["workflow"],
  // what a new company gets (the rest is shown locked until staff switch it on in the Spark panel)
  tenantModules: ["transparency"],
  nav: [
    { label: "Profilo", href: "/profilo", icon: Info },
    { label: "Dashboard", href: "/dashboard", icon: ChartColumn, locked: true },
    companyNav([{ label: "Organigramma", href: "/azienda/organigramma", locked: true }], { open: ["modifica", "utenti"] }),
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
      children: [
        { label: "Libreria competenze", href: "/competenze/libreria", locked: true },
        { label: "Genera con AI", href: "/competenze/genera", locked: true },
        { label: "Piani di carriera", href: "/competenze/piani-carriera", locked: true },
      ],
    },
    {
      id: "valutazioni",
      label: "Valutazioni",
      icon: Star,
      children: [
        { label: "Lista Valutazioni", href: "/valutazioni/lista", locked: true },
        { label: "Sezioni aggiuntive", href: "/valutazioni/sezioni", locked: true },
        { label: "Report Individuale", href: "/valutazioni/report", locked: true },
        { label: "Skill Matrix", href: "/valutazioni/skill-matrix", locked: true },
        { label: "Analytics", href: "/valutazioni/analytics", locked: true },
      ],
    },
    { label: "OKR", href: "/okr", icon: Goal, locked: true },
    {
      id: "compensation",
      label: "Compensation",
      icon: Banknote,
      children: [
        { label: "Caricamento dati", href: "/caricamento-dati", permission: "transparency.manage", module: "transparency" },
        { label: "Benchmarks", href: "/benchmarks", permission: "transparency.view", module: "transparency" },
        { label: "Trasparenza salariale", href: "/trasparenza", permission: "transparency.view", module: "transparency" },
        { label: "Job grading", href: "/job-grading", permission: "transparency.view", module: "transparency" },
        { label: "Salary review", href: "/salary-review", locked: true },
        { label: "Salary bands", href: "/salary-bands", permission: "transparency.view", module: "transparency" },
        { label: "Minimi CCNL", href: "/minimi-ccnl", permission: "transparency.view", module: "transparency" },
      ],
    },
    {
      id: "clima",
      label: "Analisi di clima",
      icon: CloudSun,
      children: [
        { label: "Crea analisi", href: "/clima/crea", locked: true },
        { label: "Risposte", href: "/clima/risposte", locked: true },
      ],
    },
    {
      id: "formazione",
      label: "Formazione",
      icon: GraduationCap,
      children: [
        { label: "Corsi", href: "/formazione/corsi", locked: true },
        { label: "Attestati", href: "/formazione/attestati", locked: true },
        { label: "Piani di formazione", href: "/formazione/piani", locked: true },
      ],
    },
    { label: "Impostazioni", href: "/impostazioni", icon: Settings },
  ],
  dashboardTabs: [],
  settingsTabs: [
    { label: "Permessi", href: "/impostazioni/permessi", permission: "access.manage" },
    { label: "MBO", href: "/impostazioni/mbo", permission: "mbo.settings.manage", module: "mbo" },
  ],
  storagePrefix: "spark.free",
});
