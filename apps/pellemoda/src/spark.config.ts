import { Banknote, BookOpen, ChartColumn, CloudSun, Goal, GraduationCap, Info, Settings, Star, Target, Workflow as WorkflowIcon } from "lucide-react";
import { companyNav, defineConfig, workflowModule } from "@spark/core";
import { createMboModule } from "@spark/mbo";
import { okrModule } from "@spark/okr";
import { climateModule } from "@spark/climate";
import { EN } from "./i18n/en";

/**
 * Client: Pellemoda. Only the standard MBO module.
 * Clean start: no seed data. Users, teams and MBO data are created in the app (saved on this client's Supabase).
 */
export default defineConfig({
  appName: "Spark",
  home: "/azienda/utenti",
  // Ask my data: first tab of the dashboard (needs ANTHROPIC_API_KEY)
  askMyData: true,
  // English copy of this app (core and modules bring their own); users switch IT / EN from the menu
  messages: { en: EN },
  storagePrefix: "spark.pellemoda",
  org: {
    // TODO(owner): legal name, email domains, companies and teams from the client
    name: "Pellemoda",
    emailDomains: ["pellemoda.it"],
    companies: ["Pellemoda"],
    teams: [],
  },
  locale: "it",
  modules: [createMboModule(), okrModule, climateModule, workflowModule],
  // workflow engine, OKR and climate surveys: built in, off until Spark staff switch it on (Pannello Spark)
  modulesOff: ["workflow", "okr", "climate"],
  nav: [
    { label: "Profilo", href: "/profilo", icon: Info },
    { label: "Dashboard", href: "/dashboard", icon: ChartColumn },
    companyNav([{ label: "Organigramma", href: "/azienda/organigramma", locked: true }]),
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
    // other Spark modules, not in this installation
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
    { label: "OKR", href: "/okr", icon: Goal, module: "okr" },
    {
      id: "compensation",
      label: "Compensation",
      icon: Banknote,
      children: [
        { label: "Caricamento dati", href: "/caricamento-dati", locked: true },
        { label: "Benchmarks", href: "/benchmarks", locked: true },
        { label: "Trasparenza salariale", href: "/trasparenza", locked: true },
        { label: "Job grading", href: "/job-grading", locked: true },
        { label: "Salary review", href: "/salary-review", locked: true },
        { label: "Salary bands", href: "/salary-bands", locked: true },
        { label: "Minimi CCNL", href: "/minimi-ccnl", locked: true },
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
      children: [
        { label: "Corsi", href: "/formazione/corsi", locked: true },
        { label: "Attestati", href: "/formazione/attestati", locked: true },
        { label: "Piani di formazione", href: "/formazione/piani", locked: true },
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
  ],
});
