import { db } from "../client.js";
import { holidays } from "../schema.js";
import { eq, and, gte, lte, desc } from "drizzle-orm";
import type { Holiday } from "../schema.js";

export async function getHolidaysByTeacher(teacherId: string): Promise<Holiday[]> {
  return db
    .select()
    .from(holidays)
    .where(eq(holidays.teacherId, teacherId))
    .orderBy(desc(holidays.startDate));
}

export async function getPendingHolidays(): Promise<(Holiday & { teacherName: string })[]> {
  const result = await db.execute(`
    SELECT h.*, u.name as teacher_name
    FROM holidays h
    JOIN users u ON u.id = h.teacher_id
    WHERE h.status = 'pending'
    ORDER BY h.created_at DESC
  `);
  return result.rows as unknown as (Holiday & { teacherName: string })[];
}

export async function getActiveHolidays(
  teacherId: string,
  date: string,
): Promise<Holiday[]> {
  return db
    .select()
    .from(holidays)
    .where(
      and(
        eq(holidays.teacherId, teacherId),
        eq(holidays.status, "approved"),
        lte(holidays.startDate, date),
        gte(holidays.endDate, date),
      ),
    );
}

export async function createHoliday(
  teacherId: string,
  startDate: string,
  endDate: string,
  reason?: string,
): Promise<Holiday> {
  const result = await db
    .insert(holidays)
    .values({ teacherId, startDate, endDate, reason, status: "pending" })
    .returning();
  return result[0];
}

export async function updateHolidayStatus(
  id: string,
  status: "approved" | "rejected",
  reviewedBy: string,
): Promise<void> {
  await db
    .update(holidays)
    .set({ status, reviewedBy, reviewedAt: new Date() })
    .where(eq(holidays.id, id));
}

export async function deleteHoliday(id: string): Promise<void> {
  await db.delete(holidays).where(eq(holidays.id, id));
}
