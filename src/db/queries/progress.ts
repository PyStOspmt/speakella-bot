import { db } from "../client.js";
import { progress, students } from "../schema.js";
import { eq, and, isNull, desc, sql } from "drizzle-orm";
import type { Progress } from "../schema.js";

export async function getProgressByStudent(
  studentId: string,
): Promise<Progress[]> {
  return db
    .select()
    .from(progress)
    .where(
      eq(progress.studentId, studentId),
    )
    .orderBy(desc(progress.updatedAt));
}

export async function createProgress(
  data: typeof progress.$inferInsert,
): Promise<Progress> {
  const result = await db.insert(progress).values(data).returning();
  return result[0];
}

export async function updateProgressStatus(
  id: string,
  status: Progress["status"],
): Promise<void> {
  await db
    .update(progress)
    .set({
      status,
      completedAt: status === "completed" ? new Date().toISOString().slice(0, 10) : null,
      updatedAt: new Date(),
    })
    .where(eq(progress.id, id));
}

export async function deleteProgress(id: string): Promise<void> {
  await db
    .delete(progress)
    .where(eq(progress.id, id));
}

export type ProgressSummary = {
  total: number;
  completed: number;
  inProgress: number;
  notStarted: number;
  byLanguage: { language: string; total: number; completed: number }[];
  modules: { module: string; topic: string | null; level: string | null; status: string }[];
};

export async function getProgressSummary(
  studentId: string,
): Promise<ProgressSummary | undefined> {
  const rows = await getProgressByStudent(studentId);
  if (rows.length === 0) return undefined;

  const total = rows.length;
  const completed = rows.filter((r) => r.status === "completed").length;
  const inProgress = rows.filter((r) => r.status === "in_progress").length;
  const notStarted = rows.filter((r) => r.status === "not_started").length;

  const langMap = new Map<string, { total: number; completed: number }>();
  for (const r of rows) {
    if (!langMap.has(r.language)) langMap.set(r.language, { total: 0, completed: 0 });
    const entry = langMap.get(r.language)!;
    entry.total++;
    if (r.status === "completed") entry.completed++;
  }

  const byLanguage = Array.from(langMap.entries()).map(([language, v]) => ({
    language,
    total: v.total,
    completed: v.completed,
  }));

  const modules = rows.map((r) => ({
    module: r.module,
    topic: r.topic,
    level: r.level,
    status: r.status,
  }));

  return { total, completed, inProgress, notStarted, byLanguage, modules };
}
