"use client";

import { useCallback, useEffect, useState } from "react";
import { tr, useCore } from "@spark/core";
import type { ClimateState } from "./lib/api";
import type { Results } from "./lib/climate";

const ERRORS: Record<string, string> = {
  done: "Hai già risposto a questa analisi",
  closed: "Questa analisi è chiusa",
  readonly: "Sola lettura: non puoi modificare mentre impersoni un utente",
  email_config: "Invio email non configurato",
  state: "L'analisi è cambiata: ricarica la pagina",
  input: "Controlla i dati inseriti",
};

async function call<T>(url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const data = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(data.error ?? "error");
  return data;
}

/** Surveys, from /api/climate. */
export function useClimate() {
  const { notify } = useCore();
  const [state, setState] = useState<ClimateState | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    call<ClimateState>("/api/climate").then(
      (s) => alive && setState(s),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, []);
  /** null = refused (already told to the user). */
  const send = useCallback(
    async (body: Record<string, unknown>, done?: string) => {
      setBusy(true);
      try {
        const s = await call<ClimateState & { sent?: number; failed?: number }>("/api/climate", body);
        setState(s);
        if (done) notify(tr(done));
        return s;
      } catch (e) {
        notify(tr(ERRORS[(e as Error).message] ?? "Operazione non riuscita"));
        return null;
      } finally {
        setBusy(false);
      }
    },
    [notify],
  );
  return { state, failed, busy, send };
}

/** Results of a closed survey. */
export function useResults(id?: string) {
  const [got, setGot] = useState<{ id: string; data?: Results } | null>(null);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    call<Results>(`/api/climate?results=${encodeURIComponent(id)}`).then(
      (data) => alive && setGot({ id, data }),
      () => alive && setGot({ id }),
    );
    return () => {
      alive = false;
    };
  }, [id]);
  const mine = got && got.id === id ? got : null;
  return { results: mine?.data, failed: !!mine && !mine.data };
}
