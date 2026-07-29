import {
  pgTable,
  uuid,
  bigint,
  text,
  integer,
  boolean,
  timestamp,
  date,
  time,
  decimal,
  jsonb,
  pgEnum,
  unique,
  check,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// ── Enums ──────────────────────────────────────────────────────────

export const userRole = pgEnum("user_role", ["admin", "teacher", "student"]);
export const studentStatus = pgEnum("student_status", [
  "active",
  "paused",
  "graduated",
  "trial",
]);
export const packageType = pgEnum("package_type", [
  "single",
  "pack8",
  "pack20",
  "kids",
  "trial",
  "custom",
]);
export const packageStatus = pgEnum("package_status", [
  "active",
  "completed",
  "expired",
  "cancelled",
]);
export const lessonStatus = pgEnum("lesson_status", [
  "scheduled",
  "completed",
  "cancelled",
  "no_show",
  "rescheduled",
]);
export const currencyEnum = pgEnum("currency", ["EUR", "USD", "RUB"]);
export const paymentMethod = pgEnum("payment_method", [
  "card",
  "transfer",
  "cash",
  "online",
]);
export const levelEnum = pgEnum("level", ["A1", "A2", "B1", "B2", "C1", "C2"]);
export const progressStatus = pgEnum("progress_status", [
  "not_started",
  "in_progress",
  "completed",
]);

// ── Tables ─────────────────────────────────────────────────────────

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  telegramId: bigint("telegram_id", { mode: "bigint" }).unique().notNull(),
  role: userRole("role").notNull(),
  name: text("name").notNull(),
  username: text("username"),
  phone: text("phone"),
  timezone: text("timezone").default("Europe/Berlin").notNull(),
  quietHours: text("quiet_hours"),
  isActive: boolean("is_active").default(true).notNull(),
  language: text("language").default("ru"),
  morningSummaryEnabled: boolean("morning_summary_enabled").default(true).notNull(),
  morningSummaryTime: text("morning_summary_time").default("08:00"),
  lessonCheckEnabled: boolean("lesson_check_enabled").default(true).notNull(),
  packageAlertsEnabled: boolean("package_alerts_enabled").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
});

export const students = pgTable("students", {
  id: uuid("id").primaryKey().defaultRandom(),
  teacherId: uuid("teacher_id")
    .notNull()
    .references(() => users.id),
  name: text("name").notNull(),
  age: integer("age"),
  telegram: text("telegram"),
  telegramId: bigint("telegram_id", { mode: "bigint" }),
  phone: text("phone"),
  country: text("country"),
  source: text("source"),
  language: text("language"),
  goal: text("goal"),
  level: text("level"),
  status: studentStatus("status").default("trial").notNull(),
  timezone: text("timezone"),
  startDate: date("start_date"),
  notes: text("notes"),
  meetingLink: text("meeting_link"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

export const packages = pgTable("packages", {
  id: uuid("id").primaryKey().defaultRandom(),
  studentId: uuid("student_id")
    .notNull()
    .references(() => students.id),
  type: packageType("type").notNull(),
  total: integer("total").notNull(),
  used: integer("used").default(0).notNull(),
  price: decimal("price", { precision: 10, scale: 2 }),
  currency: currencyEnum("currency").default("EUR").notNull(),
  status: packageStatus("status").default("active").notNull(),
  purchasedAt: date("purchased_at"),
  expiresAt: date("expires_at"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

export const lessons = pgTable("lessons", {
  id: uuid("id").primaryKey().defaultRandom(),
  studentId: uuid("student_id")
    .notNull()
    .references(() => students.id),
  teacherId: uuid("teacher_id")
    .notNull()
    .references(() => users.id),
  packageId: uuid("package_id").references(() => packages.id),
  date: date("date").notNull(),
  time: time("time").notNull(),
  duration: integer("duration").notNull(),
  actualDuration: integer("actual_duration"),
  status: lessonStatus("status").default("scheduled").notNull(),
  confirmedBy: text("confirmed_by"),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  rescheduledTo: uuid("rescheduled_to"),
  rescheduledFrom: uuid("rescheduled_from"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const scheduleSlots = pgTable(
  "schedule_slots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id),
    teacherId: uuid("teacher_id")
      .notNull()
      .references(() => users.id),
    weekday: integer("weekday").notNull(),
    time: time("time").notNull(),
    duration: integer("duration").default(60).notNull(),
    active: boolean("active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    weekdayCheck: check("weekday_check", sql`${t.weekday} >= 1 and ${t.weekday} <= 7`),
  }),
);

export const holidays = pgTable("holidays", {
  id: uuid("id").primaryKey().defaultRandom(),
  teacherId: uuid("teacher_id").references(() => users.id),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  reason: text("reason"),
  status: text("status").notNull().default("pending"),
  reviewedBy: uuid("reviewed_by").references(() => users.id),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const payments = pgTable("payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  studentId: uuid("student_id")
    .notNull()
    .references(() => students.id),
  teacherId: uuid("teacher_id")
    .notNull()
    .references(() => users.id),
  packageId: uuid("package_id").references(() => packages.id),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  currency: currencyEnum("currency").default("EUR").notNull(),
  method: paymentMethod("method"),
  paidAt: date("paid_at").notNull(),
  month: text("month"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const progress = pgTable("progress", {
  id: uuid("id").primaryKey().defaultRandom(),
  studentId: uuid("student_id")
    .notNull()
    .references(() => students.id),
  language: text("language").notNull(),
  module: text("module").notNull(),
  topic: text("topic"),
  level: levelEnum("level"),
  status: progressStatus("status").default("not_started").notNull(),
  completedAt: date("completed_at"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const botSessions = pgTable("bot_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  state: jsonb("state"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const botErrors = pgTable("bot_errors", {
  id: uuid("id").primaryKey().defaultRandom(),
  error: text("error").notNull(),
  stack: text("stack"),
  userId: uuid("user_id").references(() => users.id),
  context: jsonb("context"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const notificationsLog = pgTable(
  "notifications_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: text("type").notNull(),
    lessonId: uuid("lesson_id").references(() => lessons.id),
    sentAt: timestamp("sent_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    typeLessonUnique: unique("notifications_type_lesson_unique").on(t.type, t.lessonId),
  }),
);

// ── Type Exports ───────────────────────────────────────────────────

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Student = typeof students.$inferSelect;
export type NewStudent = typeof students.$inferInsert;
export type Package = typeof packages.$inferSelect;
export type NewPackage = typeof packages.$inferInsert;
export type Lesson = typeof lessons.$inferSelect;
export type NewLesson = typeof lessons.$inferInsert;
export type Payment = typeof payments.$inferSelect;
export type Progress = typeof progress.$inferSelect;
export type ScheduleSlot = typeof scheduleSlots.$inferSelect;
export type Holiday = typeof holidays.$inferSelect;
export type BotSession = typeof botSessions.$inferSelect;
export type BotError = typeof botErrors.$inferSelect;
export type NotificationLog = typeof notificationsLog.$inferSelect;
