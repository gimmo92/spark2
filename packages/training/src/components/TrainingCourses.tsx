"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Archive, ArchiveRestore, CalendarPlus, ClipboardCheck, Layers, Pencil, Plus, Search, Trash2, UserPlus, X , CircleDot, ShieldCheck } from "lucide-react";
import { Field, FilterMenu, GhostButton, Modal, MultiSelect, PrimaryButton, Switch, fullName, inputCls, tr, useCollection, type Doc, type User } from "@spark/core";
import {
  COURSE_CATEGORIES,
  COURSE_MODES,
  MODE_LABEL,
  certificatesFor,
  compliance,
  newCourse,
  sessionCost,
  sessionHours,
  today,
  uid,
  type Course,
  type CourseMode,
  type Requirement,
  type Session,
} from "../lib/training";
import { sampleTraining } from "../lib/sample";
import { useTraining } from "../store";
import { IconBtn, Pill, Tabs, Tile, eur, fmtDate, num, td, th } from "./parts";

type View = "catalogo" | "edizioni";

/** Formazione → Corsi: the course catalog and its editions (participants, attendance, certificates). */
export function TrainingCourses() {
  const t = useTraining();
  const params = useSearchParams();
  const [view, setView] = useState<View>(params.get("tab") === "edizioni" ? "edizioni" : "catalogo");
  const [editing, setEditing] = useState<Course | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [register, setRegister] = useState<Session | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "course" | "session"; id: string; name: string } | null>(null);
  if (!t.hydrated) return <div className="card h-40 animate-pulse" />;

  const year = today().slice(0, 4);
  const byId = new Map(t.courses.map((c) => [c.id, c]));
  const yearDone = t.sessions.filter((s) => s.status === "completata" && (s.end || s.start).startsWith(year));
  const newSession = (courseId?: string): Session => ({ id: uid("se"), courseId: courseId ?? t.courses.find((c) => !c.archived)?.id ?? "", start: today(), status: "pianificata", participants: [], updatedAt: today() });

  const loadSample = () => {
    const s = sampleTraining(t.users);
    t.saveCourses(s.courses);
    t.saveSessions(s.sessions);
    t.saveCertificates(s.certificates);
    t.savePlans(s.plan);
    t.notify(tr("Dati di esempio caricati"));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[18px] font-bold">{tr("Corsi")}</h1>
        <Tabs value={view} onChange={setView} options={[{ value: "catalogo", label: "Catalogo" }, { value: "edizioni", label: "Edizioni" }]} />
        {t.canManage && (
          <div className="ml-auto flex gap-2">
            <GhostButton onClick={() => setSession(newSession())} disabled={!t.courses.length} className="flex items-center gap-1.5">
              <CalendarPlus className="h-3.5 w-3.5" /> {tr("Nuova edizione")}
            </GhostButton>
            <PrimaryButton onClick={() => setEditing(newCourse())} className="flex items-center gap-1.5">
              <Plus className="h-3.5 w-3.5" strokeWidth={3} /> {tr("Nuovo corso")}
            </PrimaryButton>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-5">
        <Tile label="Corsi attivi" value={t.courses.filter((c) => !c.archived).length} />
        <Tile label="Obbligatori" value={t.courses.filter((c) => !c.archived && c.mandatory).length} />
        <Tile label="Edizioni pianificate" value={t.sessions.filter((s) => s.status === "pianificata").length} />
        <Tile label={tr("Ore erogate {0}", [year])} value={num(yearDone.reduce((a, s) => a + sessionHours(s, byId.get(s.courseId)), 0))} />
        <Tile label={tr("Costo {0}", [year])} value={eur(yearDone.reduce((a, s) => a + sessionCost(s, byId.get(s.courseId)), 0))} />
      </div>

      {view === "catalogo" ? (
        <Catalog onEdit={setEditing} onSession={(c) => setSession(newSession(c.id))} onDelete={(c) => setConfirm({ kind: "course", id: c.id, name: c.title })} onSample={loadSample} />
      ) : (
        <Editions onEdit={setSession} onRegister={setRegister} onDelete={(s) => setConfirm({ kind: "session", id: s.id, name: byId.get(s.courseId)?.title ?? "" })} />
      )}

      {editing && <CourseEditor course={editing} onClose={() => setEditing(null)} />}
      {session && <SessionEditor session={session} onClose={() => setSession(null)} />}
      {register && <AttendanceModal session={register} onClose={() => setRegister(null)} />}
      {confirm && (
        <Modal
          title={confirm.kind === "course" ? tr("Eliminare il corso {0}?", [confirm.name]) : tr("Eliminare l'edizione di {0}?", [confirm.name])}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <GhostButton onClick={() => setConfirm(null)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton
                onClick={() => {
                  if (confirm.kind === "course") t.deleteCourse(confirm.id);
                  else t.deleteSession(confirm.id);
                  setConfirm(null);
                  t.notify(tr("Eliminato"));
                }}
              >
                {tr("Elimina")}
              </PrimaryButton>
            </>
          }
        >
          <p className="text-[13px]">{confirm.kind === "course" ? tr("Il corso esce dal catalogo. Gli attestati già rilasciati restano.") : tr("Gli attestati già rilasciati restano.")}</p>
        </Modal>
      )}
    </div>
  );
}

function requirementText(r: Requirement) {
  return r.kind === "tutti" ? tr("Tutti") : r.target ?? "";
}

function Catalog({ onEdit, onSession, onDelete, onSample }: { onEdit: (c: Course) => void; onSession: (c: Course) => void; onDelete: (c: Course) => void; onSample: () => void }) {
  const t = useTraining();
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [kind, setKind] = useState("");
  const [archived, setArchived] = useState(false);
  const list = t.courses
    .filter((c) => !!c.archived === archived)
    .filter((c) => (!q || `${c.title} ${c.provider ?? ""}`.toLowerCase().includes(q.toLowerCase())) && (!category || c.category === category) && (!kind || (kind === "obbligatori") === c.mandatory))
    .sort((a, b) => Number(b.mandatory) - Number(a.mandatory) || a.title.localeCompare(b.title, "it"));
  const editions = (id: string) => t.sessions.filter((s) => s.courseId === id && s.status !== "annullata");
  const categories = [...new Set([...COURSE_CATEGORIES, ...t.courses.map((c) => c.category)])];

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input className={`${inputCls} !w-[240px] pl-8`} placeholder={tr("Cerca corso…")} value={q} onChange={(e) => setQ(e.target.value)} />
        </span>
        <FilterMenu icon={<Layers className="h-3.5 w-3.5 text-[#7d8698]" />} label={tr("Categoria")} activeLabel={tr("Categoria")} value={category} onChange={setCategory} options={categories.map((c) => ({ value: c, label: c }))} />
        <FilterMenu
          icon={<ShieldCheck className="h-3.5 w-3.5 text-[#7d8698]" />}
          label={tr("Tipo")}
          activeLabel={tr("Tipo")}
          value={kind}
          onChange={setKind}
          options={[
            { value: "obbligatori", label: "Obbligatori" },
            { value: "facoltativi", label: "Facoltativi" },
          ]}
        />
        <label className="flex items-center gap-2 text-[12.5px] text-muted">
          <Switch checked={archived} onChange={setArchived} label="Archiviati" /> {tr("Archiviati")}
        </label>
        <span className="ml-auto text-[12px] text-muted">{tr("{0} corsi", [list.length])}</span>
      </div>
      {list.length === 0 ? (
        <div className="card px-5 py-12 text-center text-[13px] text-muted">
          {t.courses.length ? tr("Nessun corso con questi filtri") : tr("Nessun corso in catalogo")}
          {!t.courses.length && t.canManage && (
            <button type="button" onClick={onSample} className="mx-auto mt-3 block text-[12.5px] font-semibold text-brand hover:underline">
              {tr("Carica dati di esempio")}
            </button>
          )}
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[900px] text-[13px]">
            <thead>
              <tr className="border-b border-line">
                <th className={`${th} pl-4`}>{tr("Corso")}</th>
                <th className={th}>{tr("Categoria")}</th>
                <th className={th}>{tr("Modalità")}</th>
                <th className={`${th} text-right`}>{tr("Ore")}</th>
                <th className={`${th} text-right`}>{tr("Costo a persona")}</th>
                <th className={th}>{tr("Obbligo")}</th>
                <th className={`${th} text-right`}>{tr("Edizioni")}</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {list.map((c) => {
                const eds = editions(c.id);
                return (
                  <tr key={c.id} className="border-b border-line align-top last:border-0">
                    <td className={`${td} pl-4`}>
                      <button type="button" onClick={() => t.canManage && onEdit(c)} className="text-left font-semibold hover:text-brand">
                        {c.title}
                      </button>
                      {c.provider && <p className="text-[12px] text-muted">{c.provider}</p>}
                    </td>
                    <td className={td}>
                      <span className="whitespace-nowrap rounded-full bg-[#eef1f5] px-2 py-[2px] text-[11.5px] font-semibold text-[#5b6476]">{c.category}</span>
                    </td>
                    <td className={`${td} text-muted`}>{tr(MODE_LABEL[c.mode])}</td>
                    <td className={`${td} text-right tabular-nums`}>{c.hours}</td>
                    <td className={`${td} text-right tabular-nums`}>{c.costPerPerson ? eur(c.costPerPerson) : "—"}</td>
                    <td className={td}>
                      {c.mandatory ? (
                        <div className="space-y-0.5">
                          <span className="whitespace-nowrap rounded-full bg-red-50 px-2 py-[2px] text-[11.5px] font-semibold text-red-600">
                            {c.validityMonths ? tr("Obbligatorio · {0} mesi", [c.validityMonths]) : tr("Obbligatorio")}
                          </span>
                          <p className="text-[11.5px] text-muted">{c.requiredFor.map(requirementText).join(", ") || tr("Nessun destinatario")}</p>
                        </div>
                      ) : (
                        <span className="text-[12px] text-muted">—</span>
                      )}
                    </td>
                    <td className={`${td} text-right tabular-nums`}>{eds.length}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right">
                      {t.canManage && (
                        <div className="inline-flex">
                          {!c.archived && (
                            <IconBtn label="Nuova edizione" onClick={() => onSession(c)}>
                              <CalendarPlus className="h-3.5 w-3.5" />
                            </IconBtn>
                          )}
                          <IconBtn label="Modifica" onClick={() => onEdit(c)}>
                            <Pencil className="h-3.5 w-3.5" />
                          </IconBtn>
                          <IconBtn label={c.archived ? "Ripristina" : "Archivia"} onClick={() => t.saveCourses({ ...c, archived: !c.archived })}>
                            {c.archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
                          </IconBtn>
                          {c.archived && (
                            <IconBtn label={eds.length ? "Ha delle edizioni: non si può eliminare" : "Elimina"} danger disabled={eds.length > 0} onClick={() => onDelete(c)}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </IconBtn>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Editions({ onEdit, onRegister, onDelete }: { onEdit: (s: Session) => void; onRegister: (s: Session) => void; onDelete: (s: Session) => void }) {
  const t = useTraining();
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const byId = new Map(t.courses.map((c) => [c.id, c]));
  const list = t.sessions
    .filter((s) => (!status || s.status === status) && (!q || (byId.get(s.courseId)?.title ?? "").toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => (a.status === "pianificata" ? 0 : 1) - (b.status === "pianificata" ? 0 : 1) || (a.status === "pianificata" ? a.start.localeCompare(b.start) : b.start.localeCompare(a.start)));
  if (!t.canManage) return <div className="card px-5 py-10 text-center text-[13px] text-muted">{tr("Le edizioni dei corsi sono visibili a chi gestisce la formazione.")}</div>;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input className={`${inputCls} !w-[240px] pl-8`} placeholder={tr("Cerca corso…")} value={q} onChange={(e) => setQ(e.target.value)} />
        </span>
        <FilterMenu
          icon={<CircleDot className="h-3.5 w-3.5 text-[#7d8698]" />}
          label={tr("Stato")}
          activeLabel={tr("Stato")}
          value={status}
          onChange={setStatus}
          options={[
            { value: "pianificata", label: "Pianificata" },
            { value: "completata", label: "Completata" },
            { value: "annullata", label: "Annullata" },
          ]}
        />
        <span className="ml-auto text-[12px] text-muted">{tr("{0} edizioni", [list.length])}</span>
      </div>
      {list.length === 0 ? (
        <div className="card px-5 py-12 text-center text-[13px] text-muted">{tr("Nessuna edizione")}</div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[880px] text-[13px]">
            <thead>
              <tr className="border-b border-line">
                <th className={`${th} pl-4`}>{tr("Date")}</th>
                <th className={th}>{tr("Corso")}</th>
                <th className={th}>{tr("Sede e docente")}</th>
                <th className={`${th} text-right`}>{tr("Partecipanti")}</th>
                <th className={`${th} text-right`}>{tr("Costo")}</th>
                <th className={th}>{tr("Stato")}</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {list.map((s) => {
                const c = byId.get(s.courseId);
                const present = s.participants.filter((a) => a.present).length;
                return (
                  <tr key={s.id} className="border-b border-line align-top last:border-0">
                    <td className={`${td} whitespace-nowrap pl-4 tabular-nums`}>
                      {fmtDate(s.start)}
                      {s.end && s.end !== s.start && <span className="text-muted"> → {fmtDate(s.end)}</span>}
                    </td>
                    <td className={td}>
                      <p className="font-semibold">{c?.title ?? tr("Corso eliminato")}</p>
                      {c && <p className="text-[12px] text-muted">{tr("{0} ore · {1}", [c.hours, tr(MODE_LABEL[c.mode])])}</p>}
                    </td>
                    <td className={`${td} text-[12.5px] text-muted`}>
                      {s.location || "—"}
                      {s.trainer && <p>{s.trainer}</p>}
                    </td>
                    <td className={`${td} text-right tabular-nums`}>{s.status === "completata" ? `${present}/${s.participants.length}` : s.participants.length}</td>
                    <td className={`${td} text-right tabular-nums`}>{eur(sessionCost(s, c))}</td>
                    <td className={td}>
                      <Pill status={s.status} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right">
                      <div className="inline-flex">
                        {s.status !== "annullata" && (
                          <IconBtn label="Registro presenze" onClick={() => onRegister(s)}>
                            <ClipboardCheck className="h-3.5 w-3.5" />
                          </IconBtn>
                        )}
                        <IconBtn label="Modifica" onClick={() => onEdit(s)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </IconBtn>
                        {s.status === "pianificata" && (
                          <IconBtn label="Annulla l'edizione" onClick={() => t.saveSessions({ ...s, status: "annullata" })}>
                            <X className="h-3.5 w-3.5" />
                          </IconBtn>
                        )}
                        <IconBtn label="Elimina" danger onClick={() => onDelete(s)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </IconBtn>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

const userOptions = (users: User[]) =>
  users
    .filter((u) => u.status === "attivo")
    .sort((a, b) => fullName(a).localeCompare(fullName(b), "it"))
    .map((u) => ({ value: u.id, label: fullName(u), hint: u.role, group: u.team }));

function CourseEditor({ course, onClose }: { course: Course; onClose: () => void }) {
  const t = useTraining();
  const [skills] = useCollection<Doc & { name?: string }>("skills");
  const [c, setC] = useState<Course>(course);
  const [reqKind, setReqKind] = useState<Requirement["kind"]>("tutti");
  const [reqTarget, setReqTarget] = useState("");
  const set = (p: Partial<Course>) => setC((x) => ({ ...x, ...p }));
  const isNew = !t.courses.some((x) => x.id === course.id);
  const categories = [...new Set([...COURSE_CATEGORIES, ...t.courses.map((x) => x.category), c.category])];
  const addReq = () => {
    const r: Requirement = reqKind === "tutti" ? { kind: "tutti" } : { kind: reqKind, target: reqTarget };
    if (reqKind !== "tutti" && !reqTarget) return;
    if (c.requiredFor.some((x) => x.kind === r.kind && x.target === r.target)) return;
    set({ requiredFor: [...c.requiredFor, r] });
    setReqTarget("");
  };
  const save = () => {
    t.saveCourses({ ...c, title: c.title.trim() });
    t.notify(isNew ? tr("Corso creato") : tr("Corso salvato"));
    onClose();
  };

  return (
    <Modal
      title={isNew ? "Nuovo corso" : "Modifica corso"}
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton disabled={!c.title.trim() || !(c.hours > 0)} onClick={save}>
            {tr("Salva")}
          </PrimaryButton>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Titolo">
            <input className={inputCls} value={c.title} onChange={(e) => set({ title: e.target.value })} autoFocus />
          </Field>
        </div>
        <Field label="Categoria">
          <select className={inputCls} value={c.category} onChange={(e) => set({ category: e.target.value })}>
            {categories.map((x) => (
              <option key={x} value={x}>
                {tr(x)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Modalità">
          <select className={inputCls} value={c.mode} onChange={(e) => set({ mode: e.target.value as CourseMode })}>
            {COURSE_MODES.map((m) => (
              <option key={m} value={m}>
                {tr(MODE_LABEL[m])}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Ente erogatore">
          <input className={inputCls} value={c.provider ?? ""} placeholder={tr("Interno o nome dell'ente")} onChange={(e) => set({ provider: e.target.value || undefined })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Ore">
            <input type="number" min={0} step={0.5} className={inputCls} value={c.hours || ""} onChange={(e) => set({ hours: Number(e.target.value) })} />
          </Field>
          <Field label="Costo a persona (€)">
            <input type="number" min={0} className={inputCls} value={c.costPerPerson ?? ""} onChange={(e) => set({ costPerPerson: e.target.value === "" ? undefined : Number(e.target.value) })} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Descrizione">
            <textarea rows={2} className={inputCls} value={c.description ?? ""} onChange={(e) => set({ description: e.target.value || undefined })} />
          </Field>
        </div>
        {skills.length > 0 && (
          <div className="sm:col-span-2">
            <Field label="Competenze sviluppate">
              <MultiSelect options={skills.filter((s) => s.name).map((s) => ({ value: s.id, label: s.name! }))} value={c.skillIds ?? []} onChange={(v) => set({ skillIds: v.length ? v : undefined })} allLabel="Seleziona tutte" />
            </Field>
          </div>
        )}
      </div>

      <div className="mt-4 rounded-xl border border-line p-3">
        <label className="flex items-center gap-2 text-[13px] font-semibold">
          <Switch checked={c.mandatory} onChange={(v) => set({ mandatory: v })} label="Formazione obbligatoria" /> {tr("Formazione obbligatoria")}
        </label>
        {c.mandatory && (
          <div className="mt-3 space-y-3">
            <Field label="Validità dell'attestato (mesi)">
              <input type="number" min={0} className={`${inputCls} !w-[160px]`} placeholder={tr("Nessuna scadenza")} value={c.validityMonths ?? ""} onChange={(e) => set({ validityMonths: Number(e.target.value) || undefined })} />
            </Field>
            <div>
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Chi deve farlo")}</p>
              <div className="flex flex-wrap gap-1.5">
                {c.requiredFor.map((r, i) => (
                  <span key={i} className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2 py-[2px] text-[12px] font-semibold text-brand">
                    {r.kind !== "tutti" && <span className="font-normal">{tr(r.kind === "ruolo" ? "Ruolo" : "Team")}:</span>} {requirementText(r)}
                    <button type="button" aria-label={tr("Rimuovi")} onClick={() => set({ requiredFor: c.requiredFor.filter((_, j) => j !== i) })} className="hover:text-red-600">
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                {!c.requiredFor.length && <span className="text-[12px] text-amber-700">{tr("Nessun destinatario")}</span>}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <select className={`${inputCls} !w-[130px]`} value={reqKind} onChange={(e) => { setReqKind(e.target.value as Requirement["kind"]); setReqTarget(""); }} aria-label={tr("Destinatari")}>
                  <option value="tutti">{tr("Tutti")}</option>
                  <option value="ruolo">{tr("Ruolo")}</option>
                  <option value="team">{tr("Team")}</option>
                </select>
                {reqKind !== "tutti" && (
                  <select className={`${inputCls} !w-[240px]`} value={reqTarget} onChange={(e) => setReqTarget(e.target.value)} aria-label={tr(reqKind === "ruolo" ? "Ruolo" : "Team")}>
                    <option value="">{tr("Scegli…")}</option>
                    {(reqKind === "ruolo" ? t.roles : t.teams).map((x) => (
                      <option key={x} value={x}>
                        {x}
                      </option>
                    ))}
                  </select>
                )}
                <GhostButton onClick={addReq} className="flex items-center gap-1">
                  <Plus className="h-3.5 w-3.5" /> {tr("Aggiungi")}
                </GhostButton>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

function SessionEditor({ session, onClose }: { session: Session; onClose: () => void }) {
  const t = useTraining();
  const [s, setS] = useState<Session>(session);
  const set = (p: Partial<Session>) => setS((x) => ({ ...x, ...p }));
  const course = t.courses.find((c) => c.id === s.courseId);
  const isNew = !t.sessions.some((x) => x.id === session.id);
  // people who must take the course and have no valid certificate (or it expires within 60 days)
  const toCover = useMemo(
    () => (course?.mandatory ? compliance([course], t.certificates, t.users).filter((x) => x.status !== "valido").map((x) => x.userId) : []),
    [course, t.certificates, t.users],
  );
  const ids = s.participants.map((a) => a.userId);
  const setIds = (v: string[]) => set({ participants: v.map((id) => s.participants.find((a) => a.userId === id) ?? { userId: id, present: false, passed: true }) });
  const missing = toCover.filter((id) => !ids.includes(id));
  const save = () => {
    t.saveSessions(s);
    t.notify(isNew ? tr("Edizione creata") : tr("Edizione salvata"));
    onClose();
  };

  return (
    <Modal
      title={isNew ? "Nuova edizione" : "Modifica edizione"}
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton disabled={!s.courseId || !s.start} onClick={save}>
            {tr("Salva")}
          </PrimaryButton>
        </>
      }
    >
      <div className="min-h-[360px] space-y-3">
        <Field label="Corso">
          <select className={inputCls} value={s.courseId} onChange={(e) => set({ courseId: e.target.value })}>
            {t.courses
              .filter((c) => !c.archived || c.id === s.courseId)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
          </select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Inizio">
            <input type="date" className={inputCls} value={s.start} onChange={(e) => set({ start: e.target.value })} />
          </Field>
          <Field label="Fine">
            <input type="date" className={inputCls} value={s.end ?? ""} min={s.start} onChange={(e) => set({ end: e.target.value || undefined })} />
          </Field>
          <Field label="Sede">
            <input className={inputCls} value={s.location ?? ""} onChange={(e) => set({ location: e.target.value || undefined })} />
          </Field>
          <Field label="Docente">
            <input className={inputCls} value={s.trainer ?? ""} onChange={(e) => set({ trainer: e.target.value || undefined })} />
          </Field>
        </div>
        <Field label="Costo totale (€)">
          <input
            type="number"
            min={0}
            className={`${inputCls} !w-[200px]`}
            placeholder={course?.costPerPerson ? eur(course.costPerPerson * s.participants.length) : ""}
            value={s.cost ?? ""}
            onChange={(e) => set({ cost: e.target.value === "" ? undefined : Number(e.target.value) })}
          />
        </Field>
        <Field label={tr("Partecipanti ({0})", [s.participants.length])}>
          <MultiSelect options={userOptions(t.users)} value={ids} onChange={setIds} maxChips={12} />
        </Field>
        {missing.length > 0 && (
          <button type="button" onClick={() => setIds([...ids, ...missing])} className="flex items-center gap-1.5 text-[12.5px] font-semibold text-brand hover:underline">
            <UserPlus className="h-3.5 w-3.5" /> {tr("Aggiungi chi deve fare il corso ({0})", [missing.length])}
          </button>
        )}
      </div>
    </Modal>
  );
}

function AttendanceModal({ session, onClose }: { session: Session; onClose: () => void }) {
  const t = useTraining();
  const [s, setS] = useState<Session>(session);
  const course = t.courses.find((c) => c.id === s.courseId);
  const name = (id: string) => {
    const u = t.users.find((x) => x.id === id);
    return u ? fullName(u) : id;
  };
  const setA = (userId: string, p: { present?: boolean; passed?: boolean }) => setS((x) => ({ ...x, participants: x.participants.map((a) => (a.userId === userId ? { ...a, ...p } : a)) }));
  const allPresent = s.participants.every((a) => a.present);
  const close = () => {
    if (!course) return;
    const done: Session = { ...s, status: "completata", end: s.end ?? s.start };
    const certs = certificatesFor(done, course, t.certificates);
    t.saveSessions(done);
    if (certs.length) t.saveCertificates(certs);
    // plan items linked to this edition are done
    const plans = t.plans.filter((p) => p.items.some((i) => i.sessionId === s.id));
    if (plans.length) t.savePlans(plans.map((p) => ({ ...p, items: p.items.map((i) => (i.sessionId === s.id ? { ...i, status: "svolto" as const } : i)) })));
    t.notify(tr("Edizione chiusa: {0} attestati rilasciati", [certs.length]));
    onClose();
  };

  return (
    <Modal
      title={tr("Registro presenze · {0}", [course?.title ?? ""])}
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <GhostButton
            onClick={() => {
              t.saveSessions(s);
              t.notify(tr("Presenze salvate"));
              onClose();
            }}
          >
            {tr("Salva")}
          </GhostButton>
          {s.status !== "completata" && (
            <PrimaryButton disabled={!s.participants.some((a) => a.present)} onClick={close}>
              {tr("Chiudi edizione e rilascia attestati")}
            </PrimaryButton>
          )}
        </>
      }
    >
      {s.participants.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-muted">{tr("Nessun partecipante: aggiungili modificando l'edizione.")}</p>
      ) : (
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-line">
              <th className={`${th} pl-0`}>{tr("Partecipante")}</th>
              <th className={`${th} text-center`}>
                <button type="button" onClick={() => setS((x) => ({ ...x, participants: x.participants.map((a) => ({ ...a, present: !allPresent })) }))} className="uppercase hover:text-brand">
                  {tr("Presente")}
                </button>
              </th>
              <th className={`${th} text-center`}>{tr("Superato")}</th>
            </tr>
          </thead>
          <tbody>
            {s.participants
              .slice()
              .sort((a, b) => name(a.userId).localeCompare(name(b.userId), "it"))
              .map((a) => (
                <tr key={a.userId} className="border-b border-line last:border-0">
                  <td className="py-2 font-semibold">{name(a.userId)}</td>
                  <td className="py-2 text-center">
                    <input type="checkbox" className="h-4 w-4 accent-[var(--color-brand)]" checked={a.present} onChange={(e) => setA(a.userId, { present: e.target.checked })} aria-label={tr("Presente")} />
                  </td>
                  <td className="py-2 text-center">
                    <input type="checkbox" className="h-4 w-4 accent-[var(--color-brand)]" disabled={!a.present} checked={a.present && a.passed !== false} onChange={(e) => setA(a.userId, { passed: e.target.checked })} aria-label={tr("Superato")} />
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      )}
      {s.status === "completata" && <p className="mt-3 text-[12px] text-muted">{tr("Edizione chiusa: gli attestati già rilasciati non cambiano.")}</p>}
    </Modal>
  );
}
