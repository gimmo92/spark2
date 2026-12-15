import { okrPerson } from "./lib/person";
import { PROFILE_DEFAULTS, PROFILE_GROUP, SCOPES, type Doc, type PermissionDef, type SparkModule } from "@spark/core";
import { EN } from "./i18n/en";
import { okrAsk } from "./lib/ask";
import type { Okr } from "./lib/okr";

const G = "OKR";

/** Permissions of the OKR module (Impostazioni → Permessi). Ids are stored in levels: never rename. */
export const OKR_PERMISSIONS: PermissionDef[] = [
  { id: "okr.profile.view", group: PROFILE_GROUP, label: "Vedere gli OKR", hint: "Nella pagina della persona", scopes: SCOPES, defaults: PROFILE_DEFAULTS, },
  { id: "okr.edit", group: G, label: "Scrivere e aggiornare gli OKR", hint: "Gli obiettivi di cui queste persone sono responsabili", scopes: SCOPES, defaults: { MANAGER: ["self", "reports"], UTENTE: ["self"] } },
  { id: "okr.manage", group: G, label: "Gestire tutti gli OKR", hint: "Anche gli obiettivi dell'azienda" },
];

const company = (d: Doc | undefined) => (d as Okr | undefined)?.level === "azienda";

/**
 * OKR module: objectives (`okrs`) readable by everyone in the company, written by who may edit their
 * owner's (okr.edit, scoped); company objectives only with okr.manage.
 */
export const okrModule: SparkModule = {
  id: "okr",
  label: "OKR",
  collections: ["okrs"],
  permissions: OKR_PERMISSIONS,
  messages: { en: EN },
  ask: okrAsk,
  person: { permission: "okr.profile.view", sections: okrPerson },
  access: {
    okrs: {
      owners: (d) => [(d as Okr).ownerId],
      edit: ["okr.edit", "okr.manage"],
      check: (before, after, has) => !(company(before) || company(after)) || has("okr.manage"),
    },
  },
};
