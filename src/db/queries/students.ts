import { db } from "../client.js";
import { students, packages, lessons } from "../schema.js";
import { eq, isNull, ilike, sql, and, desc, count } from "drizzle-orm";
import type { Student, NewStudent, Package, NewPackage } from "../schema.js";

export async function getStudentsByTeacher(
  teacherId: string,
): Promise<Student[]> {
  return db
    .select()
    .from(students)
    .where(
      and(
        eq(students.teacherId, teacherId),
        isNull(students.deletedAt),
      ),
    )
    .orderBy(students.name);
}

export async function getStudentById(id: string): Promise<Student | undefined> {
  const result = await db
    .select()
    .from(students)
    .where(eq(students.id, id))
    .limit(1);
  return result[0];
}

export async function searchStudentsByName(
  teacherId: string,
  nameQuery: string,
): Promise<Student[]> {
  return db
    .select()
    .from(students)
    .where(
      and(
        eq(students.teacherId, teacherId),
        isNull(students.deletedAt),
        ilike(students.name, `%${nameQuery}%`),
      ),
    )
    .limit(10);
}

export async function createStudent(data: NewStudent): Promise<Student> {
  const result = await db.insert(students).values(data).returning();
  return result[0];
}

export async function updateStudent(
  id: string,
  data: Partial<NewStudent>,
): Promise<void> {
  await db
    .update(students)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(students.id, id));
}

export async function softDeleteStudent(id: string): Promise<void> {
  await db
    .update(students)
    .set({ deletedAt: new Date() })
    .where(eq(students.id, id));
}

export async function getStudentPackages(
  studentId: string,
): Promise<Package[]> {
  return db
    .select()
    .from(packages)
    .where(
      and(
        eq(packages.studentId, studentId),
        isNull(packages.deletedAt),
      ),
    )
    .orderBy(desc(packages.createdAt));
}

export async function getActivePackage(
  studentId: string,
): Promise<Package | undefined> {
  const result = await db
    .select()
    .from(packages)
    .where(
      and(
        eq(packages.studentId, studentId),
        eq(packages.status, "active"),
        isNull(packages.deletedAt),
      ),
    )
    .limit(1);
  return result[0];
}

export async function incrementPackageUsed(packageId: string): Promise<void> {
  await db
    .update(packages)
    .set({ used: sql`${packages.used} + 1` })
    .where(eq(packages.id, packageId));
}

export async function decrementPackageUsed(packageId: string): Promise<void> {
  await db
    .update(packages)
    .set({ used: sql`GREATEST(${packages.used} - 1, 0)` })
    .where(eq(packages.id, packageId));
}

export async function getRecentStudents(
  teacherId: string,
  limit = 5,
): Promise<Student[]> {
  const result = await db.execute(sql`
    SELECT s.* FROM students s
    JOIN lessons l ON l.student_id = s.id
    WHERE s.teacher_id = ${teacherId}
      AND s.deleted_at IS NULL
    GROUP BY s.id
    ORDER BY MAX(l.created_at) DESC
    LIMIT ${limit}
  `);
  return result.rows as unknown as Student[];
}

export async function createPackage(data: NewPackage): Promise<Package> {
  const result = await db.insert(packages).values(data).returning();
  return result[0];
}

export async function getAllStudents(): Promise<(Student & { teacherName: string })[]> {
  const result = await db.execute(sql`
    SELECT s.*, u.name as teacher_name
    FROM students s
    JOIN users u ON u.id = s.teacher_id
    WHERE s.deleted_at IS NULL
    ORDER BY s.created_at DESC
  `);
  return result.rows as unknown as (Student & { teacherName: string })[];
}

export async function countStudentsByTeacher(teacherId: string): Promise<number> {
  const result = await db
    .select({ c: count() })
    .from(students)
    .where(
      and(
        eq(students.teacherId, teacherId),
        isNull(students.deletedAt),
      ),
    );
  return result[0]?.c ?? 0;
}

export async function getTeacherStats(teacherId: string): Promise<{
  totalStudents: number;
  activeStudents: number;
  totalLessons: number;
  completedLessons: number;
  scheduledLessons: number;
}> {
  const studentCount = await db
    .select({ c: count() })
    .from(students)
    .where(
      and(
        eq(students.teacherId, teacherId),
        isNull(students.deletedAt),
        eq(students.status, "active"),
      ),
    );

  const lessonStats = await db.execute(sql`
    SELECT
      COUNT(*) as total,
      COUNT(*) FILTER (WHERE status = 'completed') as completed,
      COUNT(*) FILTER (WHERE status = 'scheduled') as scheduled
    FROM lessons
    WHERE teacher_id = ${teacherId}
  `);

  const row = lessonStats.rows[0] as Record<string, string> | undefined;
  return {
    totalStudents: studentCount[0]?.c ?? 0,
    activeStudents: studentCount[0]?.c ?? 0,
    totalLessons: row ? parseInt(row.total, 10) : 0,
    completedLessons: row ? parseInt(row.completed, 10) : 0,
    scheduledLessons: row ? parseInt(row.scheduled, 10) : 0,
  };
}

export type StudentDetail = Student & {
  teacherName: string;
  activePackage: Package | null;
  totalLessons: number;
  completedLessons: number;
  totalPayments: string;
  recentLessons: { date: string; time: string; status: string; duration: number }[];
};

export async function getStudentDetail(
  studentId: string,
): Promise<StudentDetail | undefined> {
  const studentRows = await db.execute(sql`
    SELECT s.*, u.name as teacher_name
    FROM students s
    JOIN users u ON u.id = s.teacher_id
    WHERE s.id = ${studentId} AND s.deleted_at IS NULL
  `);
  const student = studentRows.rows[0] as Record<string, unknown> | undefined;
  if (!student) return undefined;

  const pkgRows = await db.execute(sql`
    SELECT * FROM packages
    WHERE student_id = ${studentId} AND status = 'active' AND deleted_at IS NULL
    ORDER BY created_at DESC LIMIT 1
  `);
  const activePackage = pkgRows.rows[0] as Record<string, unknown> | null;

  const lessonStatsRows = await db.execute(sql`
    SELECT
      COUNT(*) as total,
      COUNT(*) FILTER (WHERE status = 'completed') as completed
    FROM lessons
    WHERE student_id = ${studentId}
  `);
  const lessonStats = lessonStatsRows.rows[0] as Record<string, string> | undefined;

  const paymentRows = await db.execute(sql`
    SELECT COALESCE(SUM(amount), 0) as total FROM payments WHERE student_id = ${studentId}
  `);
  const totalPayments = paymentRows.rows[0]?.total as string ?? "0";

  const recentRows = await db.execute(sql`
    SELECT date, time, status, duration FROM lessons
    WHERE student_id = ${studentId}
    ORDER BY date DESC, time DESC LIMIT 5
  `);
  const recentLessons = recentRows.rows as { date: string; time: string; status: string; duration: number }[];

  return {
    id: student.id as string,
    teacherId: student.teacher_id as string,
    name: student.name as string,
    age: student.age as number | null,
    telegram: student.telegram as string | null,
    telegramId: student.telegram_id as bigint | null,
    phone: student.phone as string | null,
    country: student.country as string | null,
    source: student.source as string | null,
    language: student.language as string | null,
    goal: student.goal as string | null,
    level: student.level as string | null,
    status: student.status as "active" | "paused" | "graduated" | "trial",
    timezone: student.timezone as string | null,
    startDate: student.start_date as string | null,
    notes: student.notes as string | null,
    meetingLink: student.meeting_link as string | null,
    createdAt: student.created_at as Date,
    updatedAt: student.updated_at as Date,
    deletedAt: student.deleted_at as Date | null,
    teacherName: student.teacher_name as string,
    activePackage: activePackage ? {
      id: activePackage.id as string,
      studentId: activePackage.student_id as string,
      type: activePackage.type as "single" | "pack8" | "pack20" | "kids" | "trial" | "custom",
      total: activePackage.total as number,
      used: activePackage.used as number,
      price: activePackage.price as string | null,
      currency: activePackage.currency as "EUR" | "USD" | "RUB",
      status: activePackage.status as "active" | "completed" | "expired" | "cancelled",
      purchasedAt: activePackage.purchased_at as string | null,
      expiresAt: activePackage.expires_at as string | null,
      createdAt: activePackage.created_at as Date,
      deletedAt: activePackage.deleted_at as Date | null,
    } : null,
    totalLessons: lessonStats ? parseInt(lessonStats.total, 10) : 0,
    completedLessons: lessonStats ? parseInt(lessonStats.completed, 10) : 0,
    totalPayments,
    recentLessons,
  };
}
