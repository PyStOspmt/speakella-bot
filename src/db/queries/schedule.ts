import { db } from "../client.js";
import { scheduleSlots, students } from "../schema.js";
import { eq, and, isNull, asc } from "drizzle-orm";
import type { ScheduleSlot, Student } from "../schema.js";

export async function getScheduleByTeacher(
  teacherId: string,
): Promise<(ScheduleSlot & { student: Student })[]> {
  const result = await db
    .select()
    .from(scheduleSlots)
    .innerJoin(students, eq(scheduleSlots.studentId, students.id))
    .where(
      and(
        eq(scheduleSlots.teacherId, teacherId),
        eq(scheduleSlots.active, true),
        isNull(students.deletedAt),
      ),
    )
    .orderBy(asc(scheduleSlots.weekday), asc(scheduleSlots.time));

  return result.map((r) => ({ ...r.schedule_slots, student: r.students })) as (
    ScheduleSlot & { student: Student }
  )[];
}

export async function createScheduleSlot(
  data: typeof scheduleSlots.$inferInsert,
): Promise<ScheduleSlot> {
  const result = await db.insert(scheduleSlots).values(data).returning();
  return result[0];
}

export async function deactivateScheduleSlot(id: string): Promise<void> {
  await db
    .update(scheduleSlots)
    .set({ active: false })
    .where(eq(scheduleSlots.id, id));
}

export async function getScheduleSlotsForDay(
  teacherId: string,
  weekday: number,
): Promise<(ScheduleSlot & { student: Student })[]> {
  const result = await db
    .select()
    .from(scheduleSlots)
    .innerJoin(students, eq(scheduleSlots.studentId, students.id))
    .where(
      and(
        eq(scheduleSlots.teacherId, teacherId),
        eq(scheduleSlots.weekday, weekday),
        eq(scheduleSlots.active, true),
        isNull(students.deletedAt),
      ),
    )
    .orderBy(asc(scheduleSlots.time));

  return result.map((r) => ({ ...r.schedule_slots, student: r.students })) as (
    ScheduleSlot & { student: Student }
  )[];
}
