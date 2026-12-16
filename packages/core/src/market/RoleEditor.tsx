"use client";

import { useState } from "react";
import { FlaskConical, Loader2 } from "lucide-react";
import { Field, GhostButton, Modal, PrimaryButton, Switch, inputCls } from "../ui/ui";
import { tr } from "../i18n/i18n";
import { useCore } from "../shell/SparkProvider";
import { callMarket, lines, marketError, PRIORITY_LABELS, SOURCE_LABELS, type SearchRoleFull, type Sources } from "./api";

interface TestItem {
  source: string;
  title: string;
  company?: string;
  location?: string;
  url?: string;
  pay?: { text?: string; min?: number; max?: number };
  paySignal: boolean;
  excluded: boolean;
}
interface TestResult {
  source: string;
  items: TestItem[];
  error?: string;
  cost: number;
}

/** New role or edit of a search role: taxonomy name, synonyms, exclusions, sources, areas, target; "Prova ricerca" before saving. */
export function RoleEditor({ role, families, onClose, onSaved }: { role?: SearchRoleFull; families: string[]; onClose: () => void; onSaved: (id: number) => void }) {
  const { notify } = useCore();
  const [name, setName] = useState(role?.name ?? "");
  const [family, setFamily] = useState(role?.family ?? "IT");
  const [aliases, setAliases] = useState((role?.aliases ?? []).join("\n"));
  const [priority, setPriority] = useState<string>(role?.priority ?? "media");
  const [synonyms, setSynonyms] = useState((role?.synonyms ?? []).join("\n"));
  const [exclude, setExclude] = useState((role?.exclude ?? ["stage", "tirocinio", "stagista", "internship", "academy", "agente di commercio"]).join(", "));
  const [areas, setAreas] = useState((role?.areas ?? ["Italia"]).join(", "));
  const [target, setTarget] = useState(String(role?.target_obs ?? 30));
  const s: Sources = role?.sources ?? {};
  const [ts, setTs] = useState(s.theirstack?.enabled !== false);
  const [serp, setSerp] = useState(s.serp?.enabled !== false);
  const [queries, setQueries] = useState((s.serp?.queries ?? []).join("\n"));
  const [apify, setApify] = useState(!!s.apify?.enabled);
  const [actor, setActor] = useState(s.apify?.actor ?? "");
  const [input, setInput] = useState(s.apify?.input ? JSON.stringify(s.apify.input, null, 2) : '{\n  "position": "{query}",\n  "country": "IT",\n  "maxItems": "{maxItems}"\n}');
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<TestResult[] | null>(null);

  const sources = (): Sources | null => {
    let parsed: unknown = undefined;
    if (apify) {
      try {
        parsed = JSON.parse(input);
      } catch {
        notify(tr("L'input dell'attore Apify non è un JSON valido."));
        return null;
      }
    }
    return {
      theirstack: { enabled: ts },
      serp: { enabled: serp, queries: queries.split("\n").map((q) => q.trim()).filter(Boolean) },
      apify: { enabled: apify, ...(apify && { actor: actor.trim(), input: parsed }) },
    };
  };
  const payload = () => {
    const src = sources();
    if (!src) return null;
    return {
      ...(role && { id: role.id }),
      name: name.trim(),
      family,
      aliases: lines(aliases),
      priority,
      synonyms: lines(synonyms),
      exclude: lines(exclude),
      areas: lines(areas),
      target_obs: Number(target) || 30,
      sources: src,
    };
  };

  const save = async () => {
    const p = payload();
    if (!p) return;
    setBusy(true);
    try {
      const r = await callMarket<{ id: number }>("roles.save", p);
      notify(tr("Ruolo salvato."));
      onSaved(r.id);
    } catch (e) {
      notify(marketError(e));
    } finally {
      setBusy(false);
    }
  };

  const runTest = async () => {
    const p = payload();
    if (!p) return;
    setTesting(true);
    try {
      const r = await callMarket<{ results: TestResult[] }>("roles.test", p);
      setTest(r.results);
    } catch (e) {
      notify(marketError(e));
    } finally {
      setTesting(false);
    }
  };

  return (
    <Modal
      title={role ? "Modifica ruolo di mercato" : "Nuovo ruolo di mercato"}
      onClose={onClose}
      width="max-w-3xl"
      footer={
        <>
          <GhostButton onClick={() => void runTest()} disabled={testing || !lines(synonyms).length} className="mr-auto inline-flex items-center gap-1.5">
            {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />} {tr("Prova ricerca")}
          </GhostButton>
          <GhostButton onClick={onClose}>{tr("Annulla")}</GhostButton>
          <PrimaryButton onClick={() => void save()} disabled={busy || !name.trim()}>
            {tr("Salva")}
          </PrimaryButton>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Ruolo">
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Famiglia">
            <select className={inputCls} value={family} onChange={(e) => setFamily(e.target.value)}>
              {families.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Priorità">
            <select className={inputCls} value={priority} onChange={(e) => setPriority(e.target.value)}>
              {Object.entries(PRIORITY_LABELS).map(([v, l]) => (
                <option key={v} value={v}>
                  {tr(l)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Titoli da cercare (uno per riga)">
          <textarea className={`${inputCls} h-28`} value={synonyms} onChange={(e) => setSynonyms(e.target.value)} />
        </Field>
        <Field label="Altri titoli dello stesso ruolo (uno per riga)">
          <textarea className={`${inputCls} h-28`} value={aliases} onChange={(e) => setAliases(e.target.value)} />
        </Field>
        <Field label="Parole da escludere nel titolo">
          <input className={inputCls} value={exclude} onChange={(e) => setExclude(e.target.value)} />
        </Field>
        <div className="grid grid-cols-[1fr_110px] gap-3">
          <Field label="Aree">
            <input className={inputCls} value={areas} onChange={(e) => setAreas(e.target.value)} placeholder="Italia, Lombardia, Roma" />
          </Field>
          <Field label="Osservazioni obiettivo">
            <input className={inputCls} type="number" min={5} value={target} onChange={(e) => setTarget(e.target.value)} />
          </Field>
        </div>
      </div>

      <p className="mt-4 text-[11px] font-bold uppercase tracking-wide text-muted">{tr("Fonti")}</p>
      <div className="mt-1.5 divide-y divide-line rounded-xl border border-line">
        <div className="flex items-center gap-3 px-3 py-2">
          <span className="flex-1 text-[13px] font-medium">{SOURCE_LABELS.theirstack}</span>
          <Switch checked={ts} onChange={setTs} label="TheirStack" />
        </div>
        <div className="px-3 py-2">
          <div className="flex items-center gap-3">
            <span className="flex-1 text-[13px] font-medium">{SOURCE_LABELS.serp}</span>
            <Switch checked={serp} onChange={setSerp} label="SerpApi" />
          </div>
          {serp && (
            <textarea
              className={`${inputCls} mt-2 h-16`}
              value={queries}
              onChange={(e) => setQueries(e.target.value)}
              placeholder={tr("Ricerche Google Jobs (una per riga; vuoto = nome del ruolo)")}
            />
          )}
        </div>
        <div className="px-3 py-2">
          <div className="flex items-center gap-3">
            <span className="flex-1 text-[13px] font-medium">{SOURCE_LABELS.apify}</span>
            <Switch checked={apify} onChange={setApify} label="Apify" />
          </div>
          {apify && (
            <div className="mt-2 grid grid-cols-[1fr_2fr] gap-3">
              <input className={inputCls} value={actor} onChange={(e) => setActor(e.target.value)} placeholder="utente/attore" />
              <textarea className={`${inputCls} h-24 font-mono text-[12px]`} value={input} onChange={(e) => setInput(e.target.value)} />
            </div>
          )}
        </div>
      </div>

      {test && (
        <div className="mt-4 space-y-3">
          {test.map((t) => (
            <div key={t.source}>
              <p className="text-[12px] font-semibold">
                {SOURCE_LABELS[t.source] ?? t.source} · {tr("{0} annunci", [t.items.length])} · {tr("{0} con retribuzione", [t.items.filter((i) => i.paySignal && !i.excluded).length])}
                {t.error && <span className="ml-2 text-amber-700">{t.error === "budget" ? tr("Budget giornaliero raggiunto") : t.error}</span>}
              </p>
              <ul className="mt-1 max-h-56 divide-y divide-line overflow-y-auto rounded-lg border border-line text-[12px]">
                {t.items.map((i, n) => (
                  <li key={n} className={`flex gap-2 px-2.5 py-1.5 ${i.excluded ? "opacity-45" : ""}`}>
                    <span className="min-w-0 flex-1 truncate">
                      {i.url ? (
                        <a href={i.url} target="_blank" rel="noreferrer" className="font-medium hover:text-brand">
                          {i.title}
                        </a>
                      ) : (
                        <span className="font-medium">{i.title}</span>
                      )}
                      <span className="text-muted"> · {[i.company, i.location].filter(Boolean).join(" · ")}</span>
                    </span>
                    <span className={`shrink-0 ${i.paySignal ? "font-semibold text-emerald-700" : "text-faint"}`}>
                      {i.excluded ? tr("Escluso") : i.pay?.text || (i.paySignal ? tr("Con retribuzione") : tr("Senza retribuzione"))}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
