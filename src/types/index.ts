import type { User, Student, Lesson, Package } from "../db/schema.js";

export type { User, Student, Lesson, Package } from "../db/schema.js";

export type UserRole = "admin" | "teacher" | "student";

export interface BotContext {
  user?: User;
  isRegistered: boolean;
}

export interface DialogState {
  dialog: string;
  step: number;
  data: Record<string, unknown>;
}

export interface LessonWithStudent extends Lesson {
  student: Student;
}

export interface StudentWithPackages extends Student {
  packages: Package[];
}

export const LESSON_STATUS_EMOJI: Record<Lesson["status"], string> = {
  scheduled: "⏳",
  completed: "✅",
  cancelled: "❌",
  no_show: "🚫",
  rescheduled: "🔄",
};

export const STUDENT_STATUS_LABEL: Record<Student["status"], string> = {
  active: "Активен",
  paused: "Пауза",
  graduated: "Выпускник",
  trial: "Пробный",
};

export const PACKAGE_TYPE_LABEL: Record<Package["type"], string> = {
  single: "Single",
  pack8: "Pack 8",
  pack20: "Pack 20",
  kids: "Kids",
  trial: "Trial",
  custom: "Custom",
};
