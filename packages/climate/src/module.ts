import type { PermissionDef, SparkModule } from "@spark/core";
import { EN } from "./i18n/en";

const G = "Analisi di clima";

/** Permissions of the climate module (Impostazioni → Permessi). Ids are stored in levels: never rename. */
export const CLIMATE_PERMISSIONS: PermissionDef[] = [
  { id: "climate.manage", group: G, label: "Creare e gestire le analisi di clima" },
  { id: "climate.results", group: G, label: "Vedere i risultati delle analisi di clima" },
];

/**
 * Climate surveys. No collections: surveys and answers are server-only (`_climate*`), reached through
 * /api/climate, whose anonymity rules hold for admins too (/api/data's don't).
 */
export const climateModule: SparkModule = {
  id: "climate",
  label: "Analisi di clima",
  collections: [],
  permissions: CLIMATE_PERMISSIONS,
  messages: { en: EN },
};
