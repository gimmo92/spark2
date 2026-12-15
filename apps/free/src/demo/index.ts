// Demo of the locked modules (SparkConfig.demo), loaded only when someone opens it.
import { unlockNav, workflowModule, type DemoCompany, type SparkConfig } from "@spark/core";
import { mboModule } from "@spark/mbo";
import { transparencyModule } from "@spark/transparency";
import { appraisalModule } from "@spark/appraisal";
import { skillsModule } from "@spark/skills";
import { trainingModule } from "@spark/training";
import { okrModule } from "@spark/okr";
import { climateModule } from "@spark/climate";
import { BUSINESS_UNITS, COMPANY, EMAIL_DOMAIN, ME, SERVICE, TEAMS } from "./people";
import { buildData } from "./data";
import { demoApi } from "./api";
import { DEMO_PAGES } from "./pages";

const MODULES = [transparencyModule, mboModule, appraisalModule, skillsModule, trainingModule, okrModule, climateModule, workflowModule];

/** Spark Free as an invented company with every module on. */
export function demoCompany(app: SparkConfig): DemoCompany {
  const data = buildData();
  return {
    config: {
      ...app,
      demo: undefined,
      multiTenant: false,
      tenantModules: undefined,
      modulesOff: undefined,
      askMyData: true,
      org: { name: COMPANY, emailDomains: [EMAIL_DOMAIN], companies: [COMPANY, SERVICE], businessUnits: BUSINESS_UNITS, teams: TEAMS },
      modules: MODULES,
      dashboardTabs: [
        { label: "Chiedi all'AI", href: "/dashboard", exact: true, permission: "dashboard.view" },
        { label: "Generale", href: "/dashboard/generale", permission: "dashboard.view" },
        { label: "MBO", href: "/dashboard/mbo", permission: "mbo.dashboard.view", module: "mbo" },
        { label: "Assetto organizzativo", href: "/dashboard/organizzazione", permission: "transparency.view", module: "transparency" },
      ],
      nav: unlockNav(app.nav, DEMO_PAGES),
      seed: () => data,
      migrate: undefined,
    },
    viewer: { email: data.users.find((u) => u.id === ME)!.email, userId: ME, level: "ADMIN", isAdmin: true, modules: MODULES.map((m) => m.id) },
    api: demoApi(MODULES),
  };
}
