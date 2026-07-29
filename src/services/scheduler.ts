import type { Bot } from "grammy";
import type { BotContext } from "../bot/session.js";
import { getLessonsNeedingStatusCheck, getTodayLessonsForAllTeachers, getExpiringPackages, getUpcomingLessons } from "../db/queries/lessons.js";
import { getActiveTeachers } from "../db/queries/users.js";
import { getLessonsByDate } from "../db/queries/lessons.js";
import { getActiveHolidays } from "../db/queries/holidays.js";
import { todayInTz, fmtTime } from "./timezone.js";
import { toZonedTime, formatInTimeZone } from "date-fns-tz";
import { InlineKeyboard } from "grammy";
import { notificationsLog } from "../db/schema.js";
import { db } from "../db/client.js";
import { eq, and } from "drizzle-orm";

const CHECK_INTERVAL = 5 * 60 * 1000; // 5 minutes
const MORNING_HOUR = 8; // 8:00 local time

let lastMorningDate = "";

export function startScheduler(bot: Bot<BotContext>): void {
  console.log("Scheduler started (5 min interval)");

  setInterval(async () => {
    try {
      await checkLessonReminders(bot);
      await checkLessonStatuses(bot);
      await checkMorningSummary(bot);
      await checkExpiringPackages(bot);
    } catch (err) {
      console.error("Scheduler error:", err);
    }
  }, CHECK_INTERVAL);
}

async function checkLessonStatuses(bot: Bot<BotContext>): Promise<void> {
  const teachers = await getActiveTeachers();
  for (const teacher of teachers) {
    const tz = teacher.timezone || "Europe/Berlin";
    const now = toZonedTime(new Date(), tz);
    const currentDate = formatInTimeZone(now, tz, "yyyy-MM-dd");
    const currentTime = formatInTimeZone(now, tz, "HH:mm:ss");

    if (!teacher.lessonCheckEnabled) continue;

    const holidays = await getActiveHolidays(teacher.id, currentDate);
    if (holidays.length > 0) continue;

    const lessons = await getLessonsNeedingStatusCheck(currentDate, currentTime);
    const teacherLessons = lessons.filter((l) => l.teacherId === teacher.id);

    for (const lesson of teacherLessons) {
      const notifKey = `status_check_${lesson.id}_${currentDate}`;
      const alreadySent = await wasNotificationSent(notifKey);
      if (alreadySent) continue;

      const time = fmtTime(lesson.time);
      const kb = new InlineKeyboard()
        .text("✅ Проведён", `ls_done_${lesson.id}`)
        .text("🚫 Не пришёл", `ls_noshow_${lesson.id}`).row()
        .text("🔄 Перенести", `ls_reschedule_${lesson.id}`)
        .text("❌ Отменить", `ls_cancel_${lesson.id}`);

      await bot.api.sendMessage(
        teacher.telegramId.toString(),
        `⏰ Урок завершён?\n\n` +
        `👤 ${lesson.student.name}\n` +
        `🕐 ${time} · ${lesson.duration} мин\n\n` +
        `Подтвердите статус:`,
        { reply_markup: kb },
      );

      await logNotification(notifKey, lesson.id);
    }
  }
}

async function checkMorningSummary(bot: Bot<BotContext>): Promise<void> {
  const teachers = await getActiveTeachers();
  for (const teacher of teachers) {
    const tz = teacher.timezone || "Europe/Berlin";
    const now = toZonedTime(new Date(), tz);
    const hour = parseInt(formatInTimeZone(now, tz, "HH"), 10);
    const currentDate = formatInTimeZone(now, tz, "yyyy-MM-dd");
    const notifKey = `morning_${teacher.id}_${currentDate}`;

    if (!teacher.morningSummaryEnabled) continue;

    const morningHour = parseInt((teacher.morningSummaryTime || "08:00").split(":")[0], 10);
    if (hour < morningHour) continue;
    if (lastMorningDate === currentDate + teacher.id) continue;

    const alreadySent = await wasNotificationSent(notifKey);
    if (alreadySent) continue;

    const lessonsList = await getLessonsByDate(teacher.id, currentDate);
    if (lessonsList.length === 0) continue;

    const lines = lessonsList.map((l) => {
      const emoji = l.status === "scheduled" ? "⏳" : l.status === "completed" ? "✅" : "📋";
      return `   ${emoji} ${fmtTime(l.time)} · ${l.student.name} · ${l.duration}м`;
    });

    await bot.api.sendMessage(
      teacher.telegramId.toString(),
      `☀️ Доброе утро!\n\n📅 Сегодня ${currentDate}\n\n` +
      `📚 Уроков: ${lessonsList.length}\n\n` +
      lines.join("\n"),
    );

    await logNotification(notifKey, null);
    lastMorningDate = currentDate + teacher.id;
  }
}

async function checkExpiringPackages(bot: Bot<BotContext>): Promise<void> {
  const expiring = await getExpiringPackages();
  const today = todayInTz("Europe/Berlin");
  const notifKey = `expiring_${today}`;

  const alreadySent = await wasNotificationSent(notifKey);
  if (alreadySent) return;

  if (expiring.length === 0) return;

  const byTeacher = new Map<string, typeof expiring>();
  for (const pkg of expiring) {
    const teacherId = (pkg as unknown as { teacherId: string }).teacherId;
    if (!byTeacher.has(teacherId)) byTeacher.set(teacherId, []);
    byTeacher.get(teacherId)!.push(pkg);
  }

  for (const [teacherId, packages] of byTeacher) {
    const teacher = packages[0] as unknown as { teacher: { telegramId: bigint; name: string; packageAlertsEnabled: boolean } };
    const tgId = (teacher as unknown as { teacher: { telegramId: bigint } }).teacher.telegramId;
    if (!teacher.teacher.packageAlertsEnabled) continue;
    const lines = packages.map((p) => {
      const remaining = p.total - p.used;
      const studentName = (p as unknown as { student: { name: string } }).student.name;
      return `   ⚠️ ${studentName}: осталось ${remaining}/${p.total} (${p.type})`;
    });

    await bot.api.sendMessage(
      tgId.toString(),
      `📦 Заканчивающиеся пакеты:\n\n` +
      lines.join("\n") +
      `\n\nПора обсудить продление!`,
    );
  }

  await logNotification(notifKey, null);
}

async function wasNotificationSent(key: string): Promise<boolean> {
  const result = await db
    .select()
    .from(notificationsLog)
    .where(eq(notificationsLog.type, key))
    .limit(1);
  return result.length > 0;
}

async function logNotification(key: string, lessonId: string | null): Promise<void> {
  await db.insert(notificationsLog).values({
    type: key,
    lessonId: lessonId || undefined,
  });
}

async function checkLessonReminders(bot: Bot<BotContext>): Promise<void> {
  const teachers = await getActiveTeachers();
  for (const teacher of teachers) {
    if (!teacher.lessonCheckEnabled) continue;

    const tz = teacher.timezone || "Europe/Berlin";
    const now = toZonedTime(new Date(), tz);
    const currentDate = formatInTimeZone(now, tz, "yyyy-MM-dd");
    const currentTime = formatInTimeZone(now, tz, "HH:mm:ss");

    const holidays = await getActiveHolidays(teacher.id, currentDate);
    if (holidays.length > 0) continue;

    const fromTime = currentTime;
    const toTime = formatInTimeZone(
      new Date(now.getTime() + 65 * 60 * 1000),
      tz,
      "HH:mm:ss",
    );

    const lessons = await getUpcomingLessons(currentDate, fromTime, toTime);
    const teacherLessons = lessons.filter((l) => l.teacherId === teacher.id);

    for (const lesson of teacherLessons) {
      const notifKey = `reminder_${lesson.id}_${currentDate}`;
      const alreadySent = await wasNotificationSent(notifKey);
      if (alreadySent) continue;

      const time = fmtTime(lesson.time);
      const studentName = (lesson as unknown as { student: { name: string } }).student.name;
      const duration = lesson.duration;

      const kb = new InlineKeyboard()
        .text("✅ Проведён", `ls_done_${lesson.id}`)
        .text("🚫 Не пришёл", `ls_noshow_${lesson.id}`).row()
        .text("🔄 Перенести", `ls_reschedule_${lesson.id}`)
        .text("❌ Отменить", `ls_cancel_${lesson.id}`);

      await bot.api.sendMessage(
        teacher.telegramId.toString(),
        `⏰ Через час урок!\n\n` +
          `👤 ${studentName}\n` +
          `🕐 ${time}\n` +
          `⏱ ${duration} мин`,
        { reply_markup: kb },
      );

      await logNotification(notifKey, lesson.id);
    }
  }
}
