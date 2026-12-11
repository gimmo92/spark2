"use client";

import { useCallback } from "react";
import { fullName, useAccess, useCollection, useCore, type User } from "@spark/core";
import { today, type Okr } from "./lib/okr";

/** OKR module state and actions. */
export function useOkrs() {
  const { users, notify, hydrated } = useCore();
  const { allowed, isAdmin, me } = useAccess();
  const [okrs, setOkrs] = useCollection<Okr>("okrs");
  const canManage = isAdmin || allowed("okr.manage");

  const save = useCallback(
    (x: Okr | Okr[]) => {
      const list = (Array.isArray(x) ? x : [x]).map((o) => ({ ...o, updatedAt: today() }));
      setOkrs((p) => [...list.filter((o) => !p.some((y) => y.id === o.id)), ...p.map((o) => list.find((n) => n.id === o.id) ?? o)]);
    },
    [setOkrs],
  );
  /** The objectives that supported it stay, on their own (`okrTree`). */
  const remove = useCallback((id: string) => setOkrs((p) => p.filter((o) => o.id !== id)), [setOkrs]);

  const active = users.filter((u) => u.status === "attivo");
  /** People whose objectives the user may write. */
  const owners = active.filter((u) => canManage || allowed("okr.edit", u));
  const owner = (o: Okr): User | undefined => users.find((u) => u.id === o.ownerId);
  const canEdit = (o: Okr) => {
    if (canManage) return true;
    const u = owner(o);
    return o.level !== "azienda" && !!u && allowed("okr.edit", u);
  };
  const ownerName = (o: Okr) => {
    const u = owner(o);
    return u ? fullName(u) : o.ownerName;
  };
  return { okrs, users, active, owners, me, notify, hydrated, canManage, canEdit, ownerName, save, remove };
}
