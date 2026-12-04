"use client";

import { useMemo, useState } from "react";
import { Download, FileText, Plus, Search, Trash2, Users , CircleDot, BookOpen } from "lucide-react";
import { Field, FilterMenu, GhostButton, Modal, MultiSelect, PrimaryButton, Tooltip, fullName, inputCls, tr, useAccess } from "@spark/core";
import { certStatus, compliance, complianceRate, expiryOf, today, uid, type Certificate, type ComplianceCell } from "../lib/training";
import { useTraining } from "../store";
import { IconBtn, Pill, Tabs, Tile, fmtDate, td, th } from "./parts";

type View = "obblighi" | "attestati";

const MAX_FILE = 1.5 * 1024 * 1024;

/** Formazione → Attestati: mandatory training compliance (people × mandatory courses) and the certificates. */
export function TrainingCertificates() {
  const t = useTraining();
  const { allowed, isAdmin } = useAccess();
  const [view, setView] = useState<View>("obblighi");
  const [adding, setAdding] = useState<Partial<Certificate> | null>(null);
  const [confirm, setConfirm] = useState<Certificate | null>(null);
  if (!t.hydrated) return <div className="card h-40 animate-pulse" />;

  // people whose training this viewer may see (the server sends only their certificates)
  const visible = t.active.filter((u) => isAdmin || allowed("training.view", u));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[18px] font-bold">{tr("Attestati")}</h1>
        <Tabs value={view} onChange={setView} options={[{ value: "obblighi", label: "Obblighi formativi" }, { value: "attestati", label: "Attestati" }]} />
        {t.canManage && (
          <PrimaryButton onClick={() => setAdding({})} className="ml-auto flex items-center gap-1.5">
            <Plus className="h-3.5 w-3.5" strokeWidth={3} /> {tr("Aggiungi attestato")}
          </PrimaryButton>
        )}
      </div>
      {view === "obblighi" ? <Compliance people={visible} onAdd={(c) => setAdding({ userId: c.userId, courseId: c.courseId })} /> : <CertList people={visible} onDelete={setConfirm} />}
      {adding && <CertificateEditor initial={adding} onClose={() => setAdding(null)} />}
      {confirm && (
        <Modal
          title={tr("Eliminare l'attestato?")}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <GhostButton onClick={() => setConfirm(null)}>{tr("Annulla")}</GhostButton>
              <PrimaryButton
                onClick={() => {
                  t.deleteCertificate(confirm.id);
                  setConfirm(null);
                  t.notify(tr("Attestato eliminato"));
                }}
              >
                {tr("Elimina")}
              </PrimaryButton>
            </>
          }
        >
          <p className="text-[13px]">{confirm.title}</p>
        </Modal>
      )}
    </div>
  );
}

function Compliance({ people, onAdd }: { people: ReturnType<typeof useTraining>["active"]; onAdd: (c: ComplianceCell) => void }) {
  const t = useTraining();
  const [team, setTeam] = useState("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const mandatory = t.courses.filter((c) => c.mandatory && !c.archived).sort((a, b) => a.title.localeCompare(b.title, "it"));
  const cells = useMemo(() => compliance(mandatory, t.certificates, people), [mandatory, t.certificates, people]);
  const scoped = cells.filter((c) => !team || people.find((p) => p.id === c.userId)?.team === team);
  const rate = complianceRate(scoped);
  const count = (s: string) => scoped.filter((c) => c.status === s).length;
  const rows = people
    .filter((p) => (!team || p.team === team) && (!q || fullName(p).toLowerCase().includes(q.toLowerCase())))
    .map((p) => ({ p, cells: new Map(scoped.filter((c) => c.userId === p.id).map((c) => [c.courseId, c])) }))
    .filter((r) => r.cells.size && (!status || [...r.cells.values()].some((c) => c.status === status)))
    .sort((a, b) => fullName(a.p).localeCompare(fullName(b.p), "it"));

  if (!mandatory.length) return <div className="card px-5 py-12 text-center text-[13px] text-muted">{tr("Nessun corso obbligatorio in catalogo")}</div>;

  return (
    <>
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
        <Tile label="Conformità" value={rate == null ? "—" : `${rate}%`} tone={rate == null ? undefined : rate >= 90 ? "green" : rate >= 70 ? "amber" : "red"} sub={tr("{0} obblighi", [scoped.length])} />
        <Tile label="Mancanti" value={count("mancante")} tone={count("mancante") ? "red" : undefined} />
        <Tile label="Scaduti" value={count("scaduto")} tone={count("scaduto") ? "red" : undefined} />
        <Tile label="In scadenza (60 gg)" value={count("in scadenza")} tone={count("in scadenza") ? "amber" : undefined} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input className={`${inputCls} !w-[220px] pl-8`} placeholder={tr("Cerca persona…")} value={q} onChange={(e) => setQ(e.target.value)} />
        </span>
        <FilterMenu icon={<Users className="h-3.5 w-3.5 text-[#7d8698]" />} label={tr("Team")} activeLabel={tr("Team")} value={team} onChange={setTeam} options={t.teams.map((x) => ({ value: x, label: x }))} />
        <FilterMenu
          icon={<CircleDot className="h-3.5 w-3.5 text-[#7d8698]" />}
          label={tr("Stato")}
          activeLabel={tr("Stato")}
          value={status}
          onChange={setStatus}
          options={[
            { value: "mancante", label: "Mancante" },
            { value: "scaduto", label: "Scaduto" },
            { value: "in scadenza", label: "In scadenza" },
          ]}
        />
        <span className="ml-auto text-[12px] text-muted">{tr("{0} persone", [rows.length])}</span>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-[13px]" style={{ minWidth: 220 + mandatory.length * 140 }}>
          <thead>
            <tr className="border-b border-line">
              <th className={`${th} sticky left-0 bg-white pl-4`}>{tr("Persona")}</th>
              {mandatory.map((c) => (
                <th key={c.id} className={`${th} w-[140px] normal-case`}>
                  <span className="line-clamp-2 text-[11.5px] font-bold">{c.title}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, cells: m }) => (
              <tr key={p.id} className="border-b border-line last:border-0">
                <td className={`${td} sticky left-0 bg-white pl-4`}>
                  <p className="font-semibold">{fullName(p)}</p>
                  <p className="text-[11.5px] text-muted">{[p.role, p.team].filter(Boolean).join(" · ")}</p>
                </td>
                {mandatory.map((c) => {
                  const cell = m.get(c.id);
                  if (!cell) return <td key={c.id} className={`${td} text-faint`}>—</td>;
                  const pill = (
                    <Pill status={cell.status}>
                      {cell.status === "mancante" ? tr("Mancante") : cell.cert?.expiresAt ? (cell.status === "scaduto" ? tr("Scaduto {0}", [fmtDate(cell.cert.expiresAt)]) : tr("Fino al {0}", [fmtDate(cell.cert.expiresAt)])) : tr("Valido")}
                    </Pill>
                  );
                  return (
                    <td key={c.id} className={td}>
                      {t.canManage && cell.status !== "valido" ? (
                        <Tooltip label={tr("Registra l'attestato")}>
                          <button type="button" onClick={() => onAdd(cell)} className="hover:opacity-80">
                            {pill}
                          </button>
                        </Tooltip>
                      ) : (
                        pill
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="px-4 py-8 text-center text-[12.5px] text-muted">{tr("Nessuna persona con questi filtri")}</p>}
      </div>
    </>
  );
}

function CertList({ people, onDelete }: { people: ReturnType<typeof useTraining>["active"]; onDelete: (c: Certificate) => void }) {
  const t = useTraining();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [course, setCourse] = useState("");
  const byUser = new Map(t.users.map((u) => [u.id, u]));
  const ids = new Set(people.map((p) => p.id));
  const list = t.certificates
    .filter((c) => ids.has(c.userId) || t.canManage)
    .map((c) => ({ c, u: byUser.get(c.userId), s: certStatus(c) }))
    .filter(({ c, u, s }) => (!status || s === status) && (!course || c.courseId === course) && (!q || `${u ? fullName(u) : ""} ${c.title}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => b.c.issuedAt.localeCompare(a.c.issuedAt));

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input className={`${inputCls} !w-[240px] pl-8`} placeholder={tr("Cerca persona o corso…")} value={q} onChange={(e) => setQ(e.target.value)} />
        </span>
        <FilterMenu icon={<BookOpen className="h-3.5 w-3.5 text-[#7d8698]" />} label={tr("Corso")} activeLabel={tr("Corso")} value={course} onChange={setCourse} options={t.courses.map((c) => ({ value: c.id, label: c.title }))} />
        <FilterMenu
          icon={<CircleDot className="h-3.5 w-3.5 text-[#7d8698]" />}
          label={tr("Stato")}
          activeLabel={tr("Stato")}
          value={status}
          onChange={setStatus}
          options={[
            { value: "valido", label: "Valido" },
            { value: "in scadenza", label: "In scadenza" },
            { value: "scaduto", label: "Scaduto" },
          ]}
        />
        <span className="ml-auto text-[12px] text-muted">{tr("{0} attestati", [list.length])}</span>
      </div>
      {list.length === 0 ? (
        <div className="card px-5 py-12 text-center text-[13px] text-muted">{tr("Nessun attestato")}</div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[860px] text-[13px]">
            <thead>
              <tr className="border-b border-line">
                <th className={`${th} pl-4`}>{tr("Persona")}</th>
                <th className={th}>{tr("Corso")}</th>
                <th className={th}>{tr("Rilasciato")}</th>
                <th className={th}>{tr("Scadenza")}</th>
                <th className={th}>{tr("Stato")}</th>
                <th className={th}>{tr("Fonte")}</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {list.map(({ c, u, s }) => (
                <tr key={c.id} className="border-b border-line align-top last:border-0">
                  <td className={`${td} pl-4 font-semibold`}>{u ? fullName(u) : "—"}</td>
                  <td className={td}>
                    {c.title}
                    {(c.issuer || c.hours) && <p className="text-[12px] text-muted">{[c.issuer, c.hours ? tr("{0} ore", [c.hours]) : ""].filter(Boolean).join(" · ")}</p>}
                  </td>
                  <td className={`${td} tabular-nums`}>{fmtDate(c.issuedAt)}</td>
                  <td className={`${td} tabular-nums`}>{c.expiresAt ? fmtDate(c.expiresAt) : tr("Nessuna")}</td>
                  <td className={td}>
                    <Pill status={s} />
                  </td>
                  <td className={`${td} text-[12.5px] text-muted`}>{c.source === "sessione" ? tr("Edizione interna") : tr("Esterno")}</td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-right">
                    <div className="inline-flex">
                      {c.file && (
                        <Tooltip label={tr("Scarica {0}", [c.fileName ?? ""])}>
                          <a href={c.file} download={c.fileName} aria-label={tr("Scarica")} className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-brand-soft hover:text-brand">
                            <Download className="h-3.5 w-3.5" />
                          </a>
                        </Tooltip>
                      )}
                      {t.canManage && (
                        <IconBtn label="Elimina" danger onClick={() => onDelete(c)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </IconBtn>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

const OTHER = "__other";

function CertificateEditor({ initial, onClose }: { initial: Partial<Certificate>; onClose: () => void }) {
  const t = useTraining();
  const [userIds, setUserIds] = useState<string[]>(initial.userId ? [initial.userId] : []);
  const [courseId, setCourseId] = useState(initial.courseId ?? t.courses.find((c) => !c.archived)?.id ?? OTHER);
  const [title, setTitle] = useState("");
  const [issuedAt, setIssuedAt] = useState(today());
  const course = t.courses.find((c) => c.id === courseId);
  const [expiresAt, setExpiresAt] = useState<string | undefined>(undefined);
  const autoExpiry = expiryOf(course, issuedAt);
  const [issuer, setIssuer] = useState("");
  const [file, setFile] = useState<{ name: string; data: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pick = (f?: File) => {
    if (!f) return;
    if (f.size > MAX_FILE) return setError(tr("Il file supera 1,5 MB."));
    setError(null);
    const r = new FileReader();
    r.onload = () => setFile({ name: f.name, data: String(r.result) });
    r.readAsDataURL(f);
  };
  const name = courseId === OTHER ? title.trim() : course?.title ?? "";
  const save = () => {
    const list: Certificate[] = userIds.map((userId) => ({
      id: uid("ct"),
      userId,
      courseId: courseId === OTHER ? undefined : courseId,
      title: name,
      issuedAt,
      expiresAt: expiresAt ?? autoExpiry,
      issuer: issuer.trim() || course?.provider,
      hours: course?.hours,
      source: "esterno",
      ...(file && { fileName: file.name, file: file.data }),
      updatedAt: today(),
    }));
    t.saveCertificates(list);
    t.notify(tr("{0} attestati registrati", [list.length]));
    onClose();
  };

  return (
    <Modal
      title="Aggiungi attestato"
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton disabled={!userIds.length || !name || !issuedAt} onClick={save}>
            {tr("Salva")}
          </PrimaryButton>
        </>
      }
    >
      <div className="min-h-[340px] space-y-3">
        <Field label="Persone">
          <MultiSelect
            options={t.active.slice().sort((a, b) => fullName(a).localeCompare(fullName(b), "it")).map((u) => ({ value: u.id, label: fullName(u), hint: u.role, group: u.team }))}
            value={userIds}
            onChange={setUserIds}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Corso">
            <select className={inputCls} value={courseId} onChange={(e) => { setCourseId(e.target.value); setExpiresAt(undefined); }}>
              {t.courses
                .filter((c) => !c.archived || c.id === courseId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              <option value={OTHER}>{tr("Altro corso (fuori catalogo)")}</option>
            </select>
          </Field>
          {courseId === OTHER && (
            <Field label="Nome del corso">
              <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
          )}
          <Field label="Rilasciato il">
            <input type="date" className={inputCls} value={issuedAt} onChange={(e) => setIssuedAt(e.target.value)} />
          </Field>
          <Field label="Scadenza">
            <input type="date" className={inputCls} value={expiresAt ?? autoExpiry ?? ""} min={issuedAt} onChange={(e) => setExpiresAt(e.target.value || undefined)} />
          </Field>
          <Field label="Ente">
            <input className={inputCls} value={issuer} placeholder={course?.provider ?? ""} onChange={(e) => setIssuer(e.target.value)} />
          </Field>
          <Field label="Documento (PDF o immagine, max 1,5 MB)">
            <label className="flex h-[38px] cursor-pointer items-center gap-2 rounded-lg border border-dashed border-line px-3 text-[12.5px] text-muted hover:border-brand hover:text-brand">
              <FileText className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{file?.name ?? tr("Scegli file")}</span>
              <input type="file" accept=".pdf,image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
            </label>
          </Field>
        </div>
        {error && <p className="text-[12.5px] font-semibold text-red-600">{error}</p>}
      </div>
    </Modal>
  );
}
