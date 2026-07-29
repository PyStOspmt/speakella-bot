import { db } from "../client.js";
import { lessons, students, packages, users } from "../schema.js";
import { eq, and, gte, lte, isNull, asc, sql, ne } from "drizzle-orm";
import type { Lesson, NewLesson, Student, User, Package } from "../schema.js";

export async function getLessonsByDate(
  teacherId: string,
  date: string,
): Promise<(Lesson & { student: Student })[]> {
  const result = await db
    .select()
    .from(lessons)
    .innerJoin(students, eq(lessons.studentId, students.id))
    .where(
      and(
        eq(lessons.teacherId, teacherId),
        eq(lessons.date, date),
        isNull(students.deletedAt),
      ),
    )
    .orderBy(asc(lessons.time));

  return result.map((r) => ({ ...r.lessons, student: r.students })) as (Lesson & {
    student: Student;
  })[];
}

export async function getLessonsForWeek(
  teacherId: string,
  startDate: string,
  endDate: string,
): Promise<(Lesson & { student: Student })[]> {
  const result = await db
    .select()
    .from(lessons)
    .innerJoin(students, eq(lessons.studentId, students.id))
    .where(
      and(
        eq(lessons.teacherId, teacherId),
        gte(lessons.date, startDate),
        lte(lessons.date, endDate),
        isNull(students.deletedAt),
      ),
    )
    .orderBy(asc(lessons.date), asc(lessons.time));

  return result.map((r) => ({ ...r.lessons, student: r.students })) as (Lesson & {
    student: Student;
  })[];
}

export async function getLessonById(id: string): Promise<Lesson | undefined> {
  const result = await db.select().from(lessons).where(eq(lessons.id, id)).limit(1);
  return result[0];
}

export async function getLessonWithStudent(
  id: string,
): Promise<(Lesson & { student: Student; teacher: User }) | undefined> {
  const result = await db
    .select()
    .from(lessons)
    .innerJoin(students, eq(lessons.studentId, students.id))
    .innerJoin(users, eq(lessons.teacherId, users.id))
    .where(eq(lessons.id, id))
    .limit(1);
  if (!result[0]) return undefined;
  return { ...result[0].lessons, student: result[0].students, teacher: result[0].users };
}

export async function createLesson(data: NewLesson): Promise<Lesson> {
  const result = await db.insert(lessons).values(data).returning();
  return result[0];
}

export async function updateLessonStatus(
  id: string,
  status: Lesson["status"],
  confirmedBy?: string,
): Promise<void> {
  await db
    .update(lessons)
    .set({
      status,
      confirmedBy,
      confirmedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(lessons.id, id));
}

export async function updateLessonDateTime(
  id: string,
  date: string,
  time: string,
): Promise<void> {
  await db
    .update(lessons)
    .set({ date, time, updatedAt: new Date() })
    .where(eq(lessons.id, id));
}

export async function checkOverlapping(
  teacherId: string,
  date: string,
  time: string,
  duration: number,
): Promise<Lesson | undefined> {
  const result = await db
    .select()
    .from(lessons)
    .where(
      and(
        eq(lessons.teacherId, teacherId),
        eq(lessons.date, date),
        eq(lessons.status, "scheduled"),
        sql`${lessons.time} + (${lessons.duration} || ' minutes')::interval > ${time}::time`,
        sql`${time}::time + (${duration} || ' minutes')::interval > ${lessons.time}::time`,
      ),
    )
    .limit(1);
  return result[0];
}

// ── Scheduler queries ───────────────────────────────────────────

export async function getLessonsNeedingStatusCheck(
  currentDate: string,
  currentTime: string,
): Promise<(Lesson & { student: Student; teacher: User })[]> {
  const result = await db.execute(sql`
    SELECT l.*, s.*, u.*
    FROM lessons l
    JOIN students s ON s.id = l.student_id
    JOIN users u ON u.id = l.teacher_id
    WHERE l.date = ${currentDate}
      AND l.status = 'scheduled'
      AND (l.time + (l.duration || ' minutes')::interval) <= ${currentTime}::time
      AND s.deleted_at IS NULL
      AND u.is_active = true
    ORDER BY l.time
  `);
  const rows = result.rows as Record<string, unknown>[];
  return rows.map((r) => ({
    id: r.id as string,
    studentId: r.student_id as string,
    teacherId: r.teacher_id as string,
    packageId: r.package_id as string | null,
    date: r.date as string,
    time: r.time as string,
    duration: r.duration as number,
    actualDuration: r.actual_duration as number | null,
    status: r.status as Lesson["status"],
    confirmedBy: r.confirmed_by as string | null,
    confirmedAt: r.confirmed_at as Date | null,
    rescheduledTo: r.rescheduled_to as string | null,
    rescheduledFrom: r.rescheduled_from as string | null,
    notes: r.notes as string | null,
    createdAt: r.created_at as Date,
    updatedAt: r.updated_at as Date,
    student: {
      id: r.id as string,
      teacherId: r.teacher_id as string,
      name: r.name as string,
      age: r.age as number | null,
      telegram: r.telegram as string | null,
      telegramId: r.telegram_id as bigint | null,
      phone: r.phone as string | null,
      country: r.country as string | null,
      source: r.source as string | null,
      language: r.language as string | null,
      goal: r.goal as string | null,
      level: r.level as string | null,
      status: r.status as Student["status"],
      timezone: r.timezone as string | null,
      startDate: r.start_date as string | null,
      notes: r.notes as string | null,
      meetingLink: r.meeting_link as string | null,
      createdAt: r.created_at as Date,
      updatedAt: r.updated_at as Date,
      deletedAt: r.deleted_at as Date | null,
    },
    teacher: {
      id: r.teacher_id as string,
      telegramId: r.telegram_id as bigint,
      role: r.role as User["role"],
      name: r.name as string,
      username: r.username as string | null,
      phone: r.phone as string | null,
      timezone: r.timezone as string,
      quietHours: r.quiet_hours as string | null,
      isActive: r.is_active as boolean,
      language: r.language as string | null,
      morningSummaryEnabled: r.morning_summary_enabled as boolean,
      morningSummaryTime: r.morning_summary_time as string,
      lessonCheckEnabled: r.lesson_check_enabled as boolean,
      packageAlertsEnabled: r.package_alerts_enabled as boolean,
      createdAt: r.created_at as Date,
      deactivatedAt: r.deactivated_at as Date | null,
    },
  }));
}

export async function getTodayLessonsForAllTeachers(
  currentDate: string,
): Promise<(Lesson & { student: Student; teacher: User })[]> {
  const result = await db.execute(sql`
    SELECT l.*, s.name as student_name, s.language, s.level, u.id as teacher_id, u.telegram_id, u.name as teacher_name, u.timezone
    FROM lessons l
    JOIN students s ON s.id = l.student_id
    JOIN users u ON u.id = l.teacher_id
    WHERE l.date = ${currentDate}
      AND l.status = 'scheduled'
      AND s.deleted_at IS NULL
      AND u.is_active = true
    ORDER BY u.id, l.time
  `);
  return result.rows as unknown as (Lesson & { student: Student; teacher: User })[];
}

export async function getExpiringPackages(): Promise<(Package & { student: Student; teacher: User })[]> {
  const result = await db.execute(sql`
    SELECT p.*, s.name as student_name, s.teacher_id, u.telegram_id, u.name as teacher_name, u.timezone
    FROM packages p
    JOIN students s ON s.id = p.student_id
    JOIN users u ON u.id = s.teacher_id
    WHERE p.status = 'active'
      AND p.deleted_at IS NULL
      AND s.deleted_at IS NULL
      AND (p.total - p.used) <= 3
      AND (p.total - p.used) > 0
    ORDER BY (p.total - p.used) ASC
  `);
  return result.rows as unknown as (Package & { student: Student; teacher: User })[];
}

export async function getUpcomingLessons(
  currentDate: string,
  fromTime: string,
  toTime: string,
): Promise<(Lesson & { student: Student; teacher: User })[]> {
  const result = await db.execute(sql`
    SELECT l.*, s.*, u.*
    FROM lessons l
    JOIN students s ON s.id = l.student_id
    JOIN users u ON u.id = l.teacher_id
    WHERE l.date = ${currentDate}
      AND l.time >= ${fromTime}
      AND l.time <= ${toTime}
      AND l.status = 'scheduled'
    ORDER BY l.time ASC
  `);
  return result.rows as unknown as (Lesson & { student: Student; teacher: User })[];
}
