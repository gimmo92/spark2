import { trainingPerson } from "./lib/person";
import { SCOPES, type Doc, type PermissionDef, type SparkModule } from "@spark/core";
import { EN } from "./i18n/en";
import { trainingAsk } from "./lib/ask";

const G = "Formazione";

/** Permissions of the training module (Impostazioni → Permessi). Ids are stored in levels: never rename. */
export const TRAINING_PERMISSIONS: PermissionDef[] = [
  {
    id: "training.view",
    group: G,
    label: "Vedere attestati e obblighi formativi",
    hint: "Attestati e scadenze delle persone",
    scopes: SCOPES,
    defaults: { MANAGER: ["self", "reports"], UTENTE: ["self"] },
  },
  { id: "training.manage", group: G, label: "Gestire la formazione", hint: "Catalogo corsi, edizioni e presenze, attestati, piani di formazione e budget" },
];

/**
 * Training module (Formazione): course catalog (`trainingCourses`, readable by everyone), editions with
 * participants (`trainingSessions`) and plans (`trainingPlans`) for who manages training, certificates
 * (`trainingCertificates`, owned by the person: training.view scoped, written with training.manage).
 */
export const trainingModule: SparkModule = {
  id: "training",
  label: "Formazione",
  collections: ["trainingCourses", "trainingSessions", "trainingCertificates", "trainingPlans"],
  permissions: TRAINING_PERMISSIONS,
  messages: { en: EN },
  ask: trainingAsk,
  person: trainingPerson,
  access: {
    trainingCourses: { edit: ["training.manage"] },
    trainingSessions: { view: "training.manage", edit: ["training.manage"] },
    trainingCertificates: {
      owners: (d: Doc) => [(d as Doc & { userId?: string }).userId ?? ""],
      view: "training.view",
      edit: ["training.manage"],
    },
    trainingPlans: { view: "training.manage", edit: ["training.manage"] },
  },
};
