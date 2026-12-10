/**
 * What a module plugs into the workflow engine (`SparkModule.workflow`): ready-made workflows shown
 * under "Nuovo workflow", and actions the "Azione di un modulo" block runs on the server when the flow
 * reaches it (e.g. MBO: create a draft scheda). Types only: the run function gets its data access from
 * the route, so a module never imports server code.
 */
import type { Doc } from "../config";
import type { User } from "../people/data";
import type { FieldValue, WfField } from "./model";
import type { WfTemplate } from "./templates";

export interface WfActionParam {
  key: string;
  label: string;
  placeholder?: string;
}

export interface WfActionContext {
  runId: string;
  workflowName: string;
  subjectId?: string;
  startedBy: string;
  /** Values of the run by field id, and the run's form fields. */
  values: Record<string, FieldValue>;
  fields: WfField[];
  params: Record<string, string>;
  users: User[];
  now: string;
  /** Records of a collection of the company (tenant-scoped). */
  read<T extends Doc>(collection: string): Promise<T[]>;
  /** Saves records (insert or replace by id) in a collection of the company. */
  write(collection: string, docs: Doc[]): Promise<void>;
}

export interface WfAction {
  id: string;
  label: string;
  description: string;
  params?: WfActionParam[];
  /** Runs the action; the returned text is written in the run's history. Throws on failure. */
  run(ctx: WfActionContext): Promise<string | void>;
}

export interface WorkflowPlugin {
  templates?: WfTemplate[];
  actions?: WfAction[];
}

/** "<module>:<action>" of every action of the modules given. */
export const actionKeys = (modules: { id: string; workflow?: WorkflowPlugin }[]) => modules.flatMap((m) => (m.workflow?.actions ?? []).map((a) => `${m.id}:${a.id}`));
