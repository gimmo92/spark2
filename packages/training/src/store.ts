"use client";

import { useCallback } from "react";
import { useAccess, useCollection, useCore } from "@spark/core";
import { today, type Certificate, type Course, type Session, type TrainingPlan } from "./lib/training";

/** Upsert by id (new records first), stamping updatedAt. */
function upsert<T extends { id: string; updatedAt: string }>(set: (fn: (prev: T[]) => T[]) => void) {
  return (items: T | T[]) => {
    const list = (Array.isArray(items) ? items : [items]).map((x) => ({ ...x, updatedAt: today() }));
    set((prev) => [...list.filter((x) => !prev.some((p) => p.id === x.id)), ...prev.map((x) => list.find((n) => n.id === x.id) ?? x)]);
  };
}

/** Training module state and actions. */
export function useTraining() {
  const { users, notify, hydrated } = useCore();
  const { allowed, isAdmin, me } = useAccess();
  const [courses, setCourses] = useCollection<Course>("trainingCourses");
  const [sessions, setSessions] = useCollection<Session>("trainingSessions");
  const [certificates, setCertificates] = useCollection<Certificate>("trainingCertificates");
  const [plans, setPlans] = useCollection<TrainingPlan>("trainingPlans");
  const canManage = isAdmin || allowed("training.manage");

  const saveCourses = useCallback((x: Course | Course[]) => upsert<Course>(setCourses)(x), [setCourses]);
  const saveSessions = useCallback((x: Session | Session[]) => upsert<Session>(setSessions)(x), [setSessions]);
  const saveCertificates = useCallback((x: Certificate | Certificate[]) => upsert<Certificate>(setCertificates)(x), [setCertificates]);
  const savePlans = useCallback((x: TrainingPlan | TrainingPlan[]) => upsert<TrainingPlan>(setPlans)(x), [setPlans]);
  const deleteCourse = useCallback((id: string) => setCourses((p) => p.filter((x) => x.id !== id)), [setCourses]);
  const deleteSession = useCallback((id: string) => setSessions((p) => p.filter((x) => x.id !== id)), [setSessions]);
  const deleteCertificate = useCallback((id: string) => setCertificates((p) => p.filter((x) => x.id !== id)), [setCertificates]);
  const deletePlan = useCallback((id: string) => setPlans((p) => p.filter((x) => x.id !== id)), [setPlans]);

  const active = users.filter((u) => u.status === "attivo");
  const roles = [...new Set(active.map((u) => u.role).filter(Boolean))].sort((a, b) => a.localeCompare(b, "it"));
  const teams = [...new Set(users.map((u) => u.team).filter(Boolean))].sort((a, b) => a.localeCompare(b, "it"));

  return {
    users,
    active,
    roles,
    teams,
    me,
    notify,
    hydrated,
    canManage,
    courses,
    sessions,
    certificates,
    plans,
    saveCourses,
    saveSessions,
    saveCertificates,
    savePlans,
    deleteCourse,
    deleteSession,
    deleteCertificate,
    deletePlan,
  };
}
