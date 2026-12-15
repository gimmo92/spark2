import { appraisalPerson } from "./lib/person";
import { PROFILE_DEFAULTS, PROFILE_GROUP, SCOPES, OTHERS_SCOPES, type Doc, type PermissionDef, type SparkModule } from "@spark/core";
import { EN } from "./i18n/en";
import { appraisalAsk } from "./lib/ask";

const G = "Valutazioni";

/** Permissions of the appraisal module (Impostazioni → Permessi). Ids are stored in levels: never rename. */
export const APPRAISAL_PERMISSIONS: PermissionDef[] = [
  { id: "appraisal.profile.view", group: PROFILE_GROUP, label: "Vedere i risultati delle valutazioni", hint: "Nella pagina della persona", scopes: SCOPES, defaults: PROFILE_DEFAULTS, },
  {
    id: "appraisal.fill",
    group: G,
    label: "Compilare le valutazioni assegnate",
    hint: "Le schede in cui la persona è valutatore",
    scopes: SCOPES,
    defaults: { MANAGER: ["self"], UTENTE: ["self"] },
  },
  {
    id: "appraisal.reports.view",
    group: G,
    label: "Vedere i report delle valutazioni",
    hint: "Report individuali e aggregati delle persone valutate",
    scopes: OTHERS_SCOPES,
    defaults: { MANAGER: ["reports"] },
  },
  {
    id: "appraisal.manage",
    group: G,
    label: "Gestire le valutazioni",
    hint: "Creare campagne, seguire l'avanzamento, sollecitare, riaprire, calibrare, esportare",
  },
];

/**
 * Appraisal module (Valutazioni): campaigns (`appraisals`, read by every reviewer), one form per reviewer
 * and person (`appraisalForms`, owned by the reviewer), HR calibrations (`appraisalCalibrations`).
 * Reports are computed on the server (`/api/appraisal/report`), so reviewers' identities and other
 * people's forms never reach who may only see the results.
 */
export const appraisalModule: SparkModule = {
  id: "appraisal",
  label: "Valutazioni",
  collections: ["appraisals", "appraisalForms", "appraisalCalibrations"],
  permissions: APPRAISAL_PERMISSIONS,
  messages: { en: EN },
  ask: appraisalAsk,
  person: { permission: "appraisal.profile.view", sections: appraisalPerson },
  access: {
    appraisals: { edit: ["appraisal.manage"] },
    appraisalForms: {
      owners: (d: Doc) => [(d as Doc & { reviewerId?: string }).reviewerId ?? ""],
      view: "appraisal.fill",
      edit: ["appraisal.fill", "appraisal.manage"],
    },
    appraisalCalibrations: { view: "appraisal.manage", edit: ["appraisal.manage"] },
  },
};
