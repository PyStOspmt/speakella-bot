import type { User } from "../db/schema.js";

export function isAdmin(user?: User | null): boolean {
  return user?.role === "admin" && user?.isActive === true;
}

export function isTeacher(user?: User | null): boolean {
  return user?.role === "teacher" && user?.isActive === true;
}

export function isTeacherOrAdmin(user?: User | null): boolean {
  return (
    user?.isActive === true &&
    (user?.role === "teacher" || user?.role === "admin")
  );
}

export function canAccessStudent(
  user: User,
  studentTeacherId: string,
): boolean {
  if (user.role === "admin") return true;
  return user.id === studentTeacherId;
}

export function canAccessLesson(
  user: User,
  lessonTeacherId: string,
): boolean {
  if (user.role === "admin") return true;
  return user.id === lessonTeacherId;
}
