import { db } from "../client.js";
import { users, students, lessons, payments } from "../schema.js";
import { eq, and, isNull, sql, count } from "drizzle-orm";
import type { User, NewUser } from "../schema.js";

export async function getUserByTelegramId(
  telegramId: bigint,
): Promise<User | undefined> {
  const result = await db
    .select()
    .from(users)
    .where(eq(users.telegramId, telegramId))
    .limit(1);
  return result[0];
}

export async function getUserById(id: string): Promise<User | undefined> {
  const result = await db
    .select()
    .from(users)
    .where(eq(users.id, id))
    .limit(1);
  return result[0];
}

export async function createUser(data: NewUser): Promise<User> {
  const result = await db.insert(users).values(data).returning();
  return result[0];
}

export async function updateUserTimezone(
  userId: string,
  timezone: string,
): Promise<void> {
  await db
    .update(users)
    .set({ timezone })
    .where(eq(users.id, userId));
}

export async function updateUserQuietHours(
  userId: string,
  quietHours: string | null,
): Promise<void> {
  await db
    .update(users)
    .set({ quietHours })
    .where(eq(users.id, userId));
}

export async function deactivateUser(userId: string): Promise<void> {
  await db
    .update(users)
    .set({ isActive: false, deactivatedAt: new Date() })
    .where(eq(users.id, userId));
}

export async function reactivateUser(userId: string): Promise<void> {
  await db
    .update(users)
    .set({ isActive: true, deactivatedAt: null })
    .where(eq(users.id, userId));
}

export async function getActiveTeachers(): Promise<User[]> {
  return db
    .select()
    .from(users)
    .where(and(eq(users.role, "teacher"), eq(users.isActive, true)));
}

export async function getAllTeachers(): Promise<User[]> {
  return db
    .select()
    .from(users)
    .where(eq(users.role, "teacher"));
}

export async function getAdmins(): Promise<User[]> {
  return db
    .select()
    .from(users)
    .where(and(eq(users.role, "admin"), eq(users.isActive, true)));
}

export type TeacherWithStats = User & {
  studentCount: number;
  lessonCount: number;
  completedLessons: number;
  totalIncome: string;
};

export async function getAllTeachersWithStats(): Promise<TeacherWithStats[]> {
  const result = await db.execute(sql`
    SELECT
      u.*,
      (SELECT COUNT(*) FROM students s WHERE s.teacher_id = u.id AND s.deleted_at IS NULL) as student_count,
      (SELECT COUNT(*) FROM lessons l WHERE l.teacher_id = u.id) as lesson_count,
      (SELECT COUNT(*) FROM lessons l WHERE l.teacher_id = u.id AND l.status = 'completed') as completed_lessons,
      (SELECT COALESCE(SUM(p.amount), 0) FROM payments p WHERE p.teacher_id = u.id) as total_income
    FROM users u
    WHERE u.role = 'teacher'
    ORDER BY u.name
  `);
  const rows = result.rows as Record<string, unknown>[];
  return rows.map((r) => ({
    id: r.id as string,
    telegramId: r.telegram_id as bigint,
    role: r.role as "teacher",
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
    studentCount: parseInt(r.student_count as string, 10),
    lessonCount: parseInt(r.lesson_count as string, 10),
    completedLessons: parseInt(r.completed_lessons as string, 10),
    totalIncome: r.total_income as string,
  }));
}

export async function updateNotificationSettings(
  userId: string,
  settings: {
    morningSummaryEnabled?: boolean;
    morningSummaryTime?: string;
    lessonCheckEnabled?: boolean;
    packageAlertsEnabled?: boolean;
  },
): Promise<void> {
  const updates: Record<string, unknown> = {};
  if (settings.morningSummaryEnabled !== undefined) updates.morningSummaryEnabled = settings.morningSummaryEnabled;
  if (settings.morningSummaryTime !== undefined) updates.morningSummaryTime = settings.morningSummaryTime;
  if (settings.lessonCheckEnabled !== undefined) updates.lessonCheckEnabled = settings.lessonCheckEnabled;
  if (settings.packageAlertsEnabled !== undefined) updates.packageAlertsEnabled = settings.packageAlertsEnabled;

  if (Object.keys(updates).length > 0) {
    await db.update(users).set(updates).where(eq(users.id, userId));
  }
}
