import type { Lesson, Student } from "../db/schema.js";
import { LESSON_STATUS_EMOJI, STUDENT_STATUS_LABEL, PACKAGE_TYPE_LABEL } from "../types/index.js";
import { formatTimeInTz, formatDateInTz, fmtTime } from "../services/timezone.js";
import { ru } from "../i18n/ru.js";

const WEEKDAYS_RU = [
  "Вс",
  "Пн",
  "Вт",
  "Ср",
  "Чт",
  "Пт",
  "Сб",
];

export function formatLessonLine(
  lesson: Lesson & { student: Student },
  timezone: string,
): string {
  const time = fmtTime(lesson.time);
  const emoji = LESSON_STATUS_EMOJI[lesson.status];
  const lang = lesson.student.language || "?";
  const level = lesson.student.level || "?";
  return ru.lessonLine(
    time,
    lesson.student.name,
    lang,
    level,
    lesson.duration,
    emoji,
  );
}

export function formatTodayMessage(
  lessons: (Lesson & { student: Student })[],
  date: Date,
  timezone: string,
): string {
  if (lessons.length === 0) return ru.noLessonsToday;

  const dateStr = formatDateInTz(date, timezone, "d MMMM");
  const lines = lessons.map((l) => formatLessonLine(l, timezone));
  const scheduled = lessons.filter((l) => l.status === "scheduled").length;
  const completed = lessons.filter((l) => l.status === "completed").length;
  const summary = `\n\n📊 Запланировано: ${scheduled} | ✅ Проведено: ${completed} | Всего: ${lessons.length}`;
  return `${ru.todayHeader(dateStr)}\n\n${lines.join("\n")}${summary}`;
}

export function formatWeekMessage(
  lessons: (Lesson & { student: Student })[],
  startDate: string,
  endDate: string,
  timezone: string,
): string {
  if (lessons.length === 0) return ru.noLessonsWeek;

  const header = ru.weekHeader(
    formatDateInTz(new Date(startDate), timezone, "d MMM"),
    formatDateInTz(new Date(endDate), timezone, "d MMM"),
  );

  const byDay = new Map<string, (Lesson & { student: Student })[]>();
  for (const lesson of lessons) {
    const day = lesson.date;
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day)!.push(lesson);
  }

  const sortedDays = [...byDay.keys()].sort();
  const lines: string[] = [];

  for (const day of sortedDays) {
    const dayLessons = byDay.get(day)!;
    const dayDate = new Date(day);
    const weekday = WEEKDAYS_RU[dayDate.getDay()];
    const dayNum = formatDateInTz(dayDate, timezone, "d");
    lines.push(`${weekday} ${dayNum}:`);
    for (const l of dayLessons) {
      lines.push(formatLessonLine(l, timezone));
    }
  }

  const total = lessons.length;
  const completed = lessons.filter((l) => l.status === "completed").length;
  const scheduled = lessons.filter((l) => l.status === "scheduled").length;
  const summary = ru.weekSummary(total, completed, scheduled);

  return `${header}\n\n${lines.join("\n")}${summary}`;
}

export function formatStudentsList(students: Student[]): string {
  if (students.length === 0) return ru.noStudents;

  const lines = students.map(
    (s) =>
      `  👩‍🎓 ${s.name} — ${STUDENT_STATUS_LABEL[s.status]}${s.language ? ` (${s.language})` : ""}`,
  );
  return `${ru.studentsHeader}\n\n${lines.join("\n")}`;
}

export function formatStudentCard(
  student: Student,
  packages: { type: string; remaining: number; total: number; status: string }[],
): string {
  const pkgLines =
    packages.length > 0
      ? packages
          .map(
            (p) =>
              `  📦 ${PACKAGE_TYPE_LABEL[p.type as keyof typeof PACKAGE_TYPE_LABEL] ?? p.type}: ${p.remaining}/${p.total} (${p.status})`,
          )
          .join("\n")
      : "  Нет пакетов";

  return ru.studentCard({
    name: student.name,
    status: STUDENT_STATUS_LABEL[student.status],
    language: student.language || "—",
    level: student.level || "—",
    packages: pkgLines,
  });
}
