"use client";

import { useCallback } from "react";
import { useAccess, useCollection, useCore, useSettings } from "@spark/core";
import { DEFAULT_SKILL_SETTINGS, today, type Skill, type SkillSettings } from "./lib/skills";

/** Skills library state and actions. */
export function useSkills() {
  const { users, notify, hydrated } = useCore();
  const { allowed, isAdmin } = useAccess();
  const [skills, setSkills] = useCollection<Skill>("skills");
  const [settings, setSettings] = useSettings<SkillSettings>("skills", DEFAULT_SKILL_SETTINGS);
  const canManage = isAdmin || allowed("skills.manage");

  const saveSkill = useCallback(
    (s: Skill) => {
      const next = { ...s, updatedAt: today() };
      setSkills((prev) => (prev.some((x) => x.id === s.id) ? prev.map((x) => (x.id === s.id ? next : x)) : [next, ...prev]));
    },
    [setSkills],
  );
  const addSkills = useCallback((list: Skill[]) => setSkills((prev) => [...list, ...prev]), [setSkills]);
  const deleteSkill = useCallback((id: string) => setSkills((prev) => prev.filter((x) => x.id !== id)), [setSkills]);

  /** Roles and teams people have (assignment targets). */
  const roles = [...new Set(users.filter((u) => u.status === "attivo").map((u) => u.role).filter(Boolean))].sort((a, b) => a.localeCompare(b, "it"));
  const teams = [...new Set(users.map((u) => u.team).filter(Boolean))].sort((a, b) => a.localeCompare(b, "it"));

  return { skills, settings, setSettings, users, roles, teams, notify, hydrated, canManage, saveSkill, addSkills, deleteSkill };
}
