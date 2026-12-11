import type { Doc, SparkModule } from "../config";
import { SCOPES, type PermissionDef } from "../access/permissions";
import { keepsActive } from "./approval";
import { WF_DEFINITIONS, WF_RUNS, type WorkflowDef, type WorkflowRun } from "./model";

const G = "Workflow";

/** Permissions of the workflow module (Impostazioni → Permessi). Ids are stored in levels: never rename. */
export const WORKFLOW_PERMISSIONS: PermissionDef[] = [
  { id: "workflow.manage", group: G, label: "Configurare i workflow", hint: "Creare e modificare i workflow e mandarli in approvazione, annullare quelli avviati" },
  { id: "workflow.approve", group: G, label: "Approvare i workflow", hint: "Rendere attivi i workflow mandati in approvazione (insieme a \"Configurare i workflow\")" },
  { id: "workflow.hr", group: G, label: "Svolgere le attività HR dei workflow", hint: "Riceve i passaggi assegnati a HR (senza nessuno, gli amministratori)" },
  {
    id: "workflow.view",
    group: G,
    label: "Vedere i workflow avviati",
    hint: "Self = i workflow che si sono avviati, che riguardano la persona o in cui ha un'attività",
    scopes: SCOPES,
    defaults: { MANAGER: ["self", "reports"], UTENTE: ["self"] },
  },
];

/**
 * Workflow module (core): configurable HR processes. Definitions are readable by everyone (to start
 * them) and edited with "workflow.manage"; runs are read by their participants (and by who sees the
 * people involved) and moved forward only by the server route `/api/workflow`.
 */
export const workflowModule: SparkModule = {
  id: "workflow",
  label: "Workflow",
  collections: [WF_DEFINITIONS, WF_RUNS],
  permissions: WORKFLOW_PERMISSIONS,
  access: {
    [WF_DEFINITIONS]: {
      edit: ["workflow.manage"],
      // only who approves makes a workflow active or changes an active one
      check: (before, after, has) => has("workflow.approve") || keepsActive(before as WorkflowDef | undefined, after as WorkflowDef | undefined),
    },
    [WF_RUNS]: {
      owners: (d: Doc) => (d as WorkflowRun).participants ?? [],
      view: "workflow.view",
      // runs change through /api/workflow; HR may only delete them here
      edit: ["workflow.manage"],
    },
  },
};
