import { Bot, session, InlineKeyboard } from "grammy";
import { getUserByTelegramId, createUser, getActiveTeachers, getAllTeachersWithStats, getAllTeachers, getUserById, deactivateUser, reactivateUser, updateNotificationSettings } from "../db/queries/users.js";
import {
  getStudentsByTeacher,
  searchStudentsByName,
  getStudentPackages,
  getAllStudents,
  getTeacherStats,
  getStudentDetail,
  softDeleteStudent,
} from "../db/queries/students.js";
import { getLessonsByDate, getLessonsForWeek } from "../db/queries/lessons.js";
import { getScheduleByTeacher, getScheduleSlotsForDay } from "../db/queries/schedule.js";
import { getPaymentsByTeacher } from "../db/queries/payments.js";
import { getProgressByStudent, getProgressSummary } from "../db/queries/progress.js";
import { updateStudent } from "../db/queries/students.js";
import { getHolidaysByTeacher, createHoliday, deleteHoliday, updateHolidayStatus, getPendingHolidays } from "../db/queries/holidays.js";
import { isTeacherOrAdmin, isAdmin } from "../services/permissions.js";
import { todayInTz, getWeekRangeInTz, fmtTime } from "../services/timezone.js";
import { formatTodayMessage, formatWeekMessage, formatStudentsList, formatStudentCard } from "./messages.js";
import { mainMenuKeyboard, addSubmenuKeyboard, moreSubmenuKeyboard, adminPanelKeyboard, teacherDetailKeyboard, studentDetailKeyboard, notificationSettingsKeyboard, languageKeyboard } from "./keyboards.js";
import { ru } from "../i18n/ru.js";
import { LESSON_STATUS_EMOJI } from "../types/index.js";
import { initialSession, getUser, clearDialog, startDialog, setDialogData, nextStep } from "./session.js";
import { registerDialogs, startAddStudentDialog, startAddTeacherDialog, startTimezoneDialog, startAddLessonDialog, startAddPackageDialog, startAddPaymentDialog, startScheduleDialog } from "./dialogs.js";
import type { BotContext } from "./session.js";

export function registerCommands(bot: Bot<BotContext>): void {
  bot.use(session({ initial: initialSession }));

  bot.use(async (ctx, next) => {
    if (!ctx.from) return;
    const telegramId = BigInt(ctx.from.id);
    const user = await getUserByTelegramId(telegramId);

    if (!user) {
      const adminIds = (process.env.ADMIN_TELEGRAM_ID || "")
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean);
      if (adminIds.includes(ctx.from.id.toString())) {
        const newUser = await createUser({
          telegramId,
          role: "admin",
          name: ctx.from.first_name || "Admin",
          username: ctx.from.username,
        });
        ctx.session.user = newUser;
        return next();
      }
      await ctx.reply(ru.welcomeNew);
      return;
    }

    if (!user.isActive) {
      await ctx.reply(ru.accountDeactivated);
      return;
    }

    ctx.session.user = user;

    if (ctx.session.dialog && ctx.session.dialogStartedAt) {
      const elapsed = Date.now() - ctx.session.dialogStartedAt;
      if (elapsed > 10 * 60 * 1000) {
        const oldDialog = ctx.session.dialog;
        clearDialog(ctx);
        if (ctx.msg && "text" in ctx.msg) {
          await ctx.reply("⏰ Диалог устарел (прошло более 10 минут). Начните заново.");
        }
      }
    }

    return next();
  });

  registerDialogs(bot);

  bot.command("start", async (ctx) => {
    const user = getUser(ctx);
    clearDialog(ctx);
    await ctx.reply(ru.welcomeRegistered(user.name), {
      reply_markup: mainMenuKeyboard(),
    });
  });

  bot.command("help", async (ctx) => {
    clearDialog(ctx);
    await ctx.reply(ru.help);
  });

  bot.command("today", async (ctx) => { clearDialog(ctx); await handleToday(ctx); });
  bot.command("week", async (ctx) => { clearDialog(ctx); await handleWeek(ctx); });
  bot.command("students", async (ctx) => { clearDialog(ctx); await handleStudents(ctx); });

  bot.command("student", async (ctx) => {
    clearDialog(ctx);
    const user = getUser(ctx);
    if (!isTeacherOrAdmin(user)) return;
    const nameQuery = ctx.match?.toString().trim();
    if (!nameQuery) {
      await ctx.reply("Использование: /student [имя]");
      return;
    }
    try {
      const results = await searchStudentsByName(user.id, nameQuery);
      if (results.length === 0) {
        await ctx.reply(ru.studentNotFound);
        return;
      }
      if (results.length === 1) {
        const student = results[0];
        const pkgs = await getStudentPackages(student.id);
        const pkgSummary = pkgs.map((p) => ({
          type: p.type, remaining: p.total - p.used, total: p.total, status: p.status,
        }));
        const card = formatStudentCard(student, pkgSummary);
        const kb = new InlineKeyboard()
          .text("📝 Урок", `sl_${student.id}`).row()
          .text("📦 Пакет", `sp_${student.id}`)
          .text("💰 Оплату", `ps_${student.id}`);
        await ctx.reply(card, { reply_markup: kb });
        return;
      }
      const names = results.map((s) => s.name).join(", ");
      await ctx.reply(`Найдено несколько: ${names}\nУточните имя.`);
    } catch (err) {
      console.error("Error in /student:", err);
      await ctx.reply(ru.error);
    }
  });

  bot.command("set_timezone", async (ctx) => { clearDialog(ctx); await startTimezoneDialog(ctx); });
  bot.command("add_lesson", async (ctx) => { clearDialog(ctx); await startAddLessonDialog(ctx); });
  bot.command("add_package", async (ctx) => { clearDialog(ctx); await startAddPackageDialog(ctx); });
  bot.command("add_payment", async (ctx) => { clearDialog(ctx); await startAddPaymentDialog(ctx); });
  bot.command("add_student", async (ctx) => { clearDialog(ctx); await startAddStudentDialog(ctx); });
  bot.command("schedule", async (ctx) => { clearDialog(ctx); await startScheduleDialog(ctx); });

  bot.command("cancel", async (ctx) => {
    clearDialog(ctx);
    await ctx.reply(ru.dialogCancelled);
  });

  bot.command("add_teacher", async (ctx) => { clearDialog(ctx); await startAddTeacherDialog(ctx); });

  bot.command("teachers", async (ctx) => {
    clearDialog(ctx);
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.reply("⛔ Только для администратора."); return; }
    try {
      const teachers = await getActiveTeachers();
      if (teachers.length === 0) { await ctx.reply("📝 Нет активных учителей."); return; }
      const list = teachers.map((t) => `  👩‍🏫 ${t.name}`).join("\n");
      await ctx.reply(`👩‍🏫 Учителя:\n\n${list}`);
    } catch (err) {
      console.error("Error in /teachers:", err);
      await ctx.reply(ru.error);
    }
  });

  bot.command("all_students", async (ctx) => {
    clearDialog(ctx);
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.reply("⛔ Только для администратора."); return; }
    try {
      const allStudents = await getAllStudents();
      if (allStudents.length === 0) { await ctx.reply("📝 В системе нет учеников."); return; }
      const lines = allStudents.map(
        (s) => `  👩‍🎓 ${s.name} — ${s.teacherName}${s.language ? ` (${s.language})` : ""}`,
      );
      await ctx.reply(`📋 Все ученики (${allStudents.length}):\n\n${lines.join("\n")}`);
    } catch (err) {
      console.error("Error in /all_students:", err);
      await ctx.reply(ru.error);
    }
  });

  bot.command("all_stats", async (ctx) => {
    clearDialog(ctx);
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.reply("⛔ Только для администратора."); return; }
    try {
      const teachers = await getActiveTeachers();
      if (teachers.length === 0) { await ctx.reply("📊 Нет данных. Сначала добавьте учителей."); return; }
      let report = "📊 Статистика по учителям:\n\n";
      for (const teacher of teachers) {
        const stats = await getTeacherStats(teacher.id);
        report +=
          `👩‍🏫 ${teacher.name}:\n` +
          `  Учеников: ${stats.totalStudents}\n` +
          `  Уроков всего: ${stats.totalLessons}\n` +
          `  Проведено: ${stats.completedLessons}\n` +
          `  Запланировано: ${stats.scheduledLessons}\n\n`;
      }
      await ctx.reply(report);
    } catch (err) {
      console.error("Error in /all_stats:", err);
      await ctx.reply(ru.error);
    }
  });

  // ── Inline submenu callbacks ─────────────────────────────────
  bot.callbackQuery("add_student", async (ctx) => {
    if (ctx.session.dialog) clearDialog(ctx);
    await ctx.answerCallbackQuery();
    await startAddStudentDialog(ctx);
  });
  bot.callbackQuery("add_lesson", async (ctx) => {
    if (ctx.session.dialog) clearDialog(ctx);
    await ctx.answerCallbackQuery();
    await startAddLessonDialog(ctx);
  });
  bot.callbackQuery("add_package", async (ctx) => {
    if (ctx.session.dialog) clearDialog(ctx);
    await ctx.answerCallbackQuery();
    await startAddPackageDialog(ctx);
  });
  bot.callbackQuery("add_payment", async (ctx) => {
    if (ctx.session.dialog) clearDialog(ctx);
    await ctx.answerCallbackQuery();
    await startAddPaymentDialog(ctx);
  });
  bot.callbackQuery("add_slot_menu", async (ctx) => {
    if (ctx.session.dialog) clearDialog(ctx);
    await ctx.answerCallbackQuery();
    await startScheduleDialog(ctx);
  });
  bot.callbackQuery("open_schedule", async (ctx) => {
    if (ctx.session.dialog) clearDialog(ctx);
    await ctx.answerCallbackQuery();
    await startScheduleDialog(ctx);
  });
  bot.callbackQuery("open_timezone", async (ctx) => {
    if (ctx.session.dialog) clearDialog(ctx);
    await ctx.answerCallbackQuery();
    await startTimezoneDialog(ctx);
  });
  bot.callbackQuery("open_help", async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(ru.help);
  });

  // ── Holiday management ──────────────────────────────────────────
  bot.callbackQuery("open_holidays", async (ctx) => {
    const user = getUser(ctx);
    if (!isTeacherOrAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔ Нет прав" }); return; }
    if (ctx.session.dialog) clearDialog(ctx);
    await ctx.answerCallbackQuery();
    try {
      if (isAdmin(user)) {
        await showAdminHolidays(ctx);
      } else {
        await showTeacherHolidays(ctx, user.id);
      }
    } catch (err) {
      console.error("Error in open_holidays:", err);
      await ctx.editMessageText(ru.error);
    }
  });

  bot.callbackQuery("hl_add", async (ctx) => {
    const user = getUser(ctx);
    if (!isTeacherOrAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔" }); return; }
    if (ctx.session.dialog) clearDialog(ctx);
    await ctx.answerCallbackQuery();
    startDialog(ctx, "add_holiday");
    await ctx.reply(
      "🏖 Запрос на отпуск\n\nОтправьте начальную дату (ДД.ММ.ГГГГ или сегодня/завтра):",
      { reply_markup: new InlineKeyboard().text("❌ Отмена", "cancel") },
    );
  });

  bot.callbackQuery(/^hl_delete_(.+)$/, async (ctx) => {
    const user = getUser(ctx);
    if (!isTeacherOrAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔" }); return; }
    const holidayId = ctx.match![1];
    try {
      await deleteHoliday(holidayId);
      await ctx.answerCallbackQuery({ text: "✅ Удалён" });
      if (isAdmin(user)) {
        await showAdminHolidays(ctx);
      } else {
        await showTeacherHolidays(ctx, user.id);
      }
    } catch (err) {
      console.error("Error deleting holiday:", err);
      await ctx.answerCallbackQuery({ text: "Ошибка" });
    }
  });

  // Admin: approve holiday request
  bot.callbackQuery(/^hl_approve_(.+)$/, async (ctx) => {
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔ Только админ" }); return; }
    const holidayId = ctx.match![1];
    try {
      await updateHolidayStatus(holidayId, "approved", user.id);

      // Find the holiday to get teacherId and details
      const pending = await getPendingHolidays();
      const holiday = pending.find((h) => h.id === holidayId);

      await ctx.answerCallbackQuery({ text: "✅ Одобрено" });
      try {
        await ctx.editMessageText(
          `✅ Отпуск одобрен\n` +
          (holiday ? `👩‍🏫 ${holiday.teacherName}\n📅 ${holiday.startDate} → ${holiday.endDate}` : ""),
        );
      } catch {
        await ctx.reply("✅ Отпуск одобрен");
      }

      if (holiday) {
        const teacher = await getUserById(holiday.teacherId!);
        if (teacher) {
          try {
            await ctx.api.sendMessage(
              teacher.telegramId.toString(),
              `✅ Ваш отпуск одобрен!\n\n� ${holiday.startDate} → ${holiday.endDate}` +
              (holiday.reason ? `\n📝 ${holiday.reason}` : "") +
              `\n\nУроки в эти дни не будут проверяться автоматически.`,
            );
          } catch (err) {
            console.error("Failed to notify teacher about approved holiday:", err);
          }
        }
      }
    } catch (err) {
      console.error("Error approving holiday:", err);
      await ctx.answerCallbackQuery({ text: "Ошибка" });
    }
  });

  // Admin: reject holiday request
  bot.callbackQuery(/^hl_reject_(.+)$/, async (ctx) => {
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔ Только админ" }); return; }
    const holidayId = ctx.match![1];
    try {
      const pending = await getPendingHolidays();
      const holiday = pending.find((h) => h.id === holidayId);

      await updateHolidayStatus(holidayId, "rejected", user.id);

      await ctx.answerCallbackQuery({ text: "❌ Отклонено" });
      try {
        await ctx.editMessageText(
          `❌ Отпуск отклонён\n` +
          (holiday ? `👩‍🏫 ${holiday.teacherName}\n📅 ${holiday.startDate} → ${holiday.endDate}` : ""),
        );
      } catch {
        await ctx.reply("❌ Отпуск отклонён");
      }

      if (holiday) {
        const teacher = await getUserById(holiday.teacherId!);
        if (teacher) {
          try {
            await ctx.api.sendMessage(
              teacher.telegramId.toString(),
              `❌ Ваш запрос на отпуск отклонён.\n\n📅 ${holiday.startDate} → ${holiday.endDate}\n\nСвяжитесь с администратором для уточнения деталей.`,
            );
          } catch (err) {
            console.error("Failed to notify teacher about rejected holiday:", err);
          }
        }
      }
    } catch (err) {
      console.error("Error rejecting holiday:", err);
      await ctx.answerCallbackQuery({ text: "Ошибка" });
    }
  });

  // ── Notification settings ──────────────────────────────────────
  bot.callbackQuery("open_notif_settings", async (ctx) => {
    const user = getUser(ctx);
    if (!isTeacherOrAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔ Нет прав" }); return; }
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(
      `🔔 Настройки уведомлений\n\n` +
      `  Утренняя сводка: ${user.morningSummaryEnabled ? "✅" : "🚫"} (${user.morningSummaryTime || "08:00"})\n` +
      `  Проверка уроков: ${user.lessonCheckEnabled ? "✅" : "🚫"}\n` +
      `  Алерты пакетов: ${user.packageAlertsEnabled ? "✅" : "🚫"}`,
      { reply_markup: notificationSettingsKeyboard(user.morningSummaryEnabled, user.lessonCheckEnabled, user.packageAlertsEnabled) },
    );
  });

  bot.callbackQuery("toggle_morning", async (ctx) => {
    const user = getUser(ctx);
    if (!isTeacherOrAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔" }); return; }
    const newVal = !user.morningSummaryEnabled;
    await updateNotificationSettings(user.id, { morningSummaryEnabled: newVal });
    await ctx.answerCallbackQuery({ text: newVal ? "Включено" : "Выключено" });
    await ctx.editMessageText(
      `🔔 Настройки уведомлений\n\n` +
      `  Утренняя сводка: ${newVal ? "✅" : "🚫"} (${user.morningSummaryTime || "08:00"})\n` +
      `  Проверка уроков: ${user.lessonCheckEnabled ? "✅" : "🚫"}\n` +
      `  Алерты пакетов: ${user.packageAlertsEnabled ? "✅" : "🚫"}`,
      { reply_markup: notificationSettingsKeyboard(newVal, user.lessonCheckEnabled, user.packageAlertsEnabled) },
    );
  });

  bot.callbackQuery("toggle_lesson_check", async (ctx) => {
    const user = getUser(ctx);
    if (!isTeacherOrAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔" }); return; }
    const newVal = !user.lessonCheckEnabled;
    await updateNotificationSettings(user.id, { lessonCheckEnabled: newVal });
    await ctx.answerCallbackQuery({ text: newVal ? "Включено" : "Выключено" });
    await ctx.editMessageText(
      `🔔 Настройки уведомлений\n\n` +
      `  Утренняя сводка: ${user.morningSummaryEnabled ? "✅" : "🚫"} (${user.morningSummaryTime || "08:00"})\n` +
      `  Проверка уроков: ${newVal ? "✅" : "🚫"}\n` +
      `  Алерты пакетов: ${user.packageAlertsEnabled ? "✅" : "🚫"}`,
      { reply_markup: notificationSettingsKeyboard(user.morningSummaryEnabled, newVal, user.packageAlertsEnabled) },
    );
  });

  bot.callbackQuery("toggle_package_alerts", async (ctx) => {
    const user = getUser(ctx);
    if (!isTeacherOrAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔" }); return; }
    const newVal = !user.packageAlertsEnabled;
    await updateNotificationSettings(user.id, { packageAlertsEnabled: newVal });
    await ctx.answerCallbackQuery({ text: newVal ? "Включено" : "Выключено" });
    await ctx.editMessageText(
      `🔔 Настройки уведомлений\n\n` +
      `  Утренняя сводка: ${user.morningSummaryEnabled ? "✅" : "🚫"} (${user.morningSummaryTime || "08:00"})\n` +
      `  Проверка уроков: ${user.lessonCheckEnabled ? "✅" : "🚫"}\n` +
      `  Алерты пакетов: ${newVal ? "✅" : "🚫"}`,
      { reply_markup: notificationSettingsKeyboard(user.morningSummaryEnabled, user.lessonCheckEnabled, newVal) },
    );
  });

  bot.callbackQuery("set_morning_time", async (ctx) => {
    const user = getUser(ctx);
    if (!isTeacherOrAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔" }); return; }
    if (ctx.session.dialog) clearDialog(ctx);
    await ctx.answerCallbackQuery();
    startDialog(ctx, "set_morning_time");
    await ctx.reply(
      `🕐 Текущее время сводки: ${user.morningSummaryTime || "08:00"}\n\nОтправьте новое время (ЧЧ:ММ, например 07:30):`,
      { reply_markup: new InlineKeyboard().text("❌ Отмена", "cancel") },
    );
  });

  // ── Progress: student picker ───────────────────────────────────
  bot.callbackQuery("open_progress", async (ctx) => {
    const user = getUser(ctx);
    if (!isTeacherOrAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔ Нет прав" }); return; }
    if (ctx.session.dialog) clearDialog(ctx);
    await ctx.answerCallbackQuery();
    try {
      const studentList = await getStudentsByTeacher(user.id);
      if (studentList.length === 0) {
        await ctx.editMessageText("📝 Нет учеников для просмотра прогресса.");
        return;
      }
      const kb = new InlineKeyboard();
      for (const s of studentList) {
        kb.text(`👩\u200d🎓 ${s.name}`, `pg_view_${s.id}`).row();
      }
      kb.text("↩️ Назад", "back_more");
      await ctx.editMessageText("📈 Прогресс учеников\n\nВыберите ученика:", { reply_markup: kb });
    } catch (err) {
      console.error("Error in open_progress:", err);
      await ctx.editMessageText(ru.error);
    }
  });

  // Progress: view student progress
  bot.callbackQuery(/^pg_view_(.+)$/, async (ctx) => {
    const user = getUser(ctx);
    if (!isTeacherOrAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔ Нет прав" }); return; }
    const studentId = ctx.match![1];
    await ctx.answerCallbackQuery();
    try {
      const summary = await getProgressSummary(studentId);
      if (!summary) {
        await ctx.editMessageText(
          "📈 Прогресс\n\nЗаписей о прогрессе пока нет.\n\nИспользуйте /progress для добавления.",
          { reply_markup: new InlineKeyboard().text("↩️ Назад", "open_progress") },
        );
        return;
      }

      const pct = Math.round((summary.completed / summary.total) * 100);
      const bar = makeProgressBar(pct);

      let report =
        `📈 Прогресс\n\n` +
        `━━━━━━━━━━━━━━━\n` +
        `📊 Общий: ${summary.completed}/${summary.total} (${pct}%)\n` +
        `${bar}\n\n` +
        `✅ Завершено: ${summary.completed}\n` +
        `🔄 В процессе: ${summary.inProgress}\n` +
        `📋 Не начато: ${summary.notStarted}\n`;

      if (summary.byLanguage.length > 0) {
        report += `\n━━━━━━━━━━━━━━━\n🌐 По языкам:\n`;
        for (const lang of summary.byLanguage) {
          const langPct = Math.round((lang.completed / lang.total) * 100);
          report += `  ${lang.language}: ${lang.completed}/${lang.total} (${langPct}%)\n`;
        }
      }

      if (summary.modules.length > 0) {
        report += `\n━━━━━━━━━━━━━━━\n📚 Модули:\n`;
        const statusEmoji: Record<string, string> = {
          completed: "✅", in_progress: "🔄", not_started: "📋",
        };
        for (const m of summary.modules) {
          const emoji = statusEmoji[m.status] ?? "📋";
          report += `  ${emoji} ${m.module}${m.topic ? ` → ${m.topic}` : ""}${m.level ? ` [${m.level}]` : ""}\n`;
        }
      }

      const kb = new InlineKeyboard()
        .text("➕ Добавить модуль", `pg_add_${studentId}`).row()
        .text("↩️ К ученикам", "open_progress");
      await ctx.editMessageText(report, { reply_markup: kb });
    } catch (err) {
      console.error("Error in pg_view:", err);
      await ctx.editMessageText(ru.error);
    }
  });

  // Progress: add module dialog
  bot.callbackQuery(/^pg_add_(.+)$/, async (ctx) => {
    const user = getUser(ctx);
    if (!isTeacherOrAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔ Нет прав" }); return; }
    const studentId = ctx.match![1];
    if (ctx.session.dialog) clearDialog(ctx);
    await ctx.answerCallbackQuery();
    await ctx.reply(
      "📈 Добавление модуля\n\nОтправьте язык (например: es, it, de):",
      { reply_markup: new InlineKeyboard().text("❌ Отмена", "cancel") },
    );
    startDialog(ctx, "add_progress");
    setDialogData(ctx, "studentId", studentId);
  });
  bot.callbackQuery("back_add", async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(
      "➕ Что добавить?",
      { reply_markup: addSubmenuKeyboard() },
    );
  });
  bot.callbackQuery("goto_today", async (ctx) => {
    await ctx.answerCallbackQuery();
    await handleToday(ctx);
  });
  bot.callbackQuery("goto_week", async (ctx) => {
    await ctx.answerCallbackQuery();
    await handleWeek(ctx);
  });
  bot.callbackQuery("back_more", async (ctx) => {
    const user = getUser(ctx);
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(
      "⚙️ Дополнительные функции:",
      { reply_markup: moreSubmenuKeyboard(isAdmin(user)) },
    );
  });

  // ── Admin panel callbacks ──────────────────────────────────────
  bot.callbackQuery("admin_panel", async (ctx) => {
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔ Нет прав" }); return; }
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(
      "🔐 Админ-панель\n\nУправление школой:",
      { reply_markup: adminPanelKeyboard() },
    );
  });

  // Teachers list → click to view detail
  bot.callbackQuery("admin_teachers", async (ctx) => {
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔ Нет прав" }); return; }
    await ctx.answerCallbackQuery();
    try {
      const teachers = await getAllTeachersWithStats();
      if (teachers.length === 0) {
        await ctx.editMessageText("📝 Нет учителей.", { reply_markup: adminPanelKeyboard() });
        return;
      }
      const lines = teachers.map((t) => {
        const status = t.isActive ? "✅" : "🚫";
        const income = parseFloat(t.totalIncome).toFixed(0);
        return `  ${status} 👩\u200d🏫 ${t.name}\n     👥 ${t.studentCount} · 📚 ${t.lessonCount} · 💰 ${income} EUR`;
      });
      const kb = new InlineKeyboard();
      for (const t of teachers) {
        kb.text(`${t.isActive ? "✅" : "🚫"} ${t.name}`, `td_view_${t.id}`).row();
      }
      kb.text("↩️ Назад", "admin_panel");
      await ctx.editMessageText(
        `👩\u200d🏫 Учителя (${teachers.length}):\n\n${lines.join("\n")}\n\nНажмите для деталей:`,
        { reply_markup: kb },
      );
    } catch (err) {
      console.error("Error in admin_teachers:", err);
      await ctx.editMessageText(ru.error, { reply_markup: adminPanelKeyboard() });
    }
  });

  bot.callbackQuery("admin_add_teacher", async (ctx) => {
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔ Нет прав" }); return; }
    if (ctx.session.dialog) clearDialog(ctx);
    await ctx.answerCallbackQuery();
    await startAddTeacherDialog(ctx);
  });

  // All students list → click to view detail
  bot.callbackQuery("admin_all_students", async (ctx) => {
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔ Нет прав" }); return; }
    await ctx.answerCallbackQuery();
    try {
      const allStudents = await getAllStudents();
      if (allStudents.length === 0) {
        await ctx.editMessageText("📝 В системе нет учеников.", { reply_markup: adminPanelKeyboard() });
        return;
      }
      const lines = allStudents.map(
        (s) => `  👩\u200d🎓 ${s.name} — ${s.teacherName}${s.language ? ` (${s.language})` : ""}`,
      );
      const kb = new InlineKeyboard();
      for (const s of allStudents) {
        kb.text(`👩\u200d🎓 ${s.name}`, `asd_view_${s.id}`).row();
      }
      kb.text("↩️ Назад", "admin_panel");
      await ctx.editMessageText(
        `📋 Все ученики (${allStudents.length}):\n\n${lines.join("\n")}\n\nНажмите для деталей:`,
        { reply_markup: kb },
      );
    } catch (err) {
      console.error("Error in admin_all_students:", err);
      await ctx.editMessageText(ru.error, { reply_markup: adminPanelKeyboard() });
    }
  });

  // Overall stats
  bot.callbackQuery("admin_all_stats", async (ctx) => {
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔ Нет прав" }); return; }
    await ctx.answerCallbackQuery();
    try {
      const teachers = await getAllTeachersWithStats();
      if (teachers.length === 0) {
        await ctx.editMessageText("📊 Нет данных. Сначала добавьте учителей.", { reply_markup: adminPanelKeyboard() });
        return;
      }
      let report = "📊 Статистика по учителям:\n\n";
      let totalIncome = 0;
      let totalStudents = 0;
      let totalLessons = 0;
      for (const t of teachers) {
        const income = parseFloat(t.totalIncome);
        totalIncome += income;
        totalStudents += t.studentCount;
        totalLessons += t.lessonCount;
        const status = t.isActive ? "✅" : "🚫";
        report +=
          `${status} ${t.name}:\n` +
          `  👥 Учеников: ${t.studentCount}\n` +
          `  📚 Уроков: ${t.lessonCount} | ✅: ${t.completedLessons}\n` +
          `  💰 Доход: ${income.toFixed(2)} EUR\n\n`;
      }
      report += `━━━━━━━━━━━━━━━\n`;
      report += `📊 Всего:\n  👥 Учителей: ${teachers.length}\n  👥 Учеников: ${totalStudents}\n  📚 Уроков: ${totalLessons}\n  💰 Доход: ${totalIncome.toFixed(2)} EUR`;
      await ctx.editMessageText(report, { reply_markup: adminPanelKeyboard() });
    } catch (err) {
      console.error("Error in admin_all_stats:", err);
      await ctx.editMessageText(ru.error, { reply_markup: adminPanelKeyboard() });
    }
  });

  // ── Admin broadcast ──────────────────────────────────────────────
  bot.callbackQuery("admin_broadcast", async (ctx) => {
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔ Нет прав" }); return; }
    if (ctx.session.dialog) clearDialog(ctx);
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(
      "📢 Рассылка\n\nВыберите получателей:",
      { reply_markup: new InlineKeyboard()
        .text("👩\u200d🏫 Всем учителям", "bc_teachers").row()
        .text("✅ Только активным", "bc_active_teachers").row()
        .text("↩️ Назад", "admin_panel") },
    );
  });

  bot.callbackQuery(/^bc_(teachers|active_teachers)$/, async (ctx) => {
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔" }); return; }
    const target = ctx.match![1];
    if (ctx.session.dialog) clearDialog(ctx);
    startDialog(ctx, "broadcast");
    setDialogData(ctx, "broadcastTarget", target);
    await ctx.answerCallbackQuery();
    await ctx.reply(
      `📢 Рассылка: ${target === "teachers" ? "всем учителям" : "активным учителям"}\n\nОтправьте текст сообщения:`,
      { reply_markup: new InlineKeyboard().text("❌ Отмена", "cancel") },
    );
  });

  // ── Teacher detail view ────────────────────────────────────────
  bot.callbackQuery(/^td_view_(.+)$/, async (ctx) => {
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔ Нет прав" }); return; }
    const teacherId = ctx.match![1];
    await ctx.answerCallbackQuery();
    try {
      const teacher = await getUserById(teacherId);
      if (!teacher) { await ctx.editMessageText("❌ Учитель не найден."); return; }
      const stats = await getTeacherStats(teacherId);
      const payments = await getPaymentsByTeacher(teacherId);
      const income = payments.reduce((sum, p) => sum + parseFloat(p.amount), 0);
      const currentMonth = new Date().toISOString().slice(0, 7);
      const monthIncome = payments
        .filter((p) => p.month === currentMonth)
        .reduce((sum, p) => sum + parseFloat(p.amount), 0);
      const studentsList = await getStudentsByTeacher(teacherId);
      const completionRate = stats.totalLessons > 0
        ? Math.round((stats.completedLessons / stats.totalLessons) * 100)
        : 0;

      const status = teacher.isActive ? "✅ Активен" : "🚫 Деактивирован";
      const report =
        `👩\u200d🏫 ${teacher.name}\n` +
        `  Статус: ${status}\n` +
        `  🌐 Часовой пояс: ${teacher.timezone}\n` +
        (teacher.username ? `  🔗 @${teacher.username}\n` : "") +
        (teacher.phone ? `  📱 ${teacher.phone}\n` : "") +
        `\n━━━━━━━━━━━━━━━\n` +
        `👥 Ученики: ${studentsList.length} (активных: ${stats.activeStudents})\n` +
        `📚 Уроков: ${stats.totalLessons} | ✅: ${stats.completedLessons} | ⏳: ${stats.scheduledLessons}\n` +
        `📈 Завершаемость: ${completionRate}%\n\n` +
        `💰 Доход:\n  За месяц: ${monthIncome.toFixed(2)} EUR\n  Всего: ${income.toFixed(2)} EUR\n  Платежей: ${payments.length}`;

      if (studentsList.length > 0) {
        const studentLines = studentsList.map(
          (s) => `  👩\u200d🎓 ${s.name} — ${s.status}${s.language ? ` (${s.language})` : ""}`,
        );
        await ctx.editMessageText(
          report + "\n\n━━━━━━━━━━━━━━━\n👥 Ученики:\n" + studentLines.join("\n"),
          { reply_markup: teacherDetailKeyboard(teacherId, teacher.isActive) },
        );
      } else {
        await ctx.editMessageText(report, { reply_markup: teacherDetailKeyboard(teacherId, teacher.isActive) });
      }
    } catch (err) {
      console.error("Error in td_view:", err);
      await ctx.editMessageText(ru.error, { reply_markup: adminPanelKeyboard() });
    }
  });

  // Teacher detail: students list
  bot.callbackQuery(/^td_students_(.+)$/, async (ctx) => {
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔ Нет прав" }); return; }
    const teacherId = ctx.match![1];
    await ctx.answerCallbackQuery();
    try {
      const studentsList = await getStudentsByTeacher(teacherId);
      const teacher = await getUserById(teacherId);
      if (studentsList.length === 0) {
        await ctx.editMessageText(
          `👥 У ${teacher?.name ?? "учителя"} нет учеников.`,
          { reply_markup: teacherDetailKeyboard(teacherId, teacher?.isActive ?? true) },
        );
        return;
      }
      const kb = new InlineKeyboard();
      for (const s of studentsList) {
        kb.text(`👩\u200d🎓 ${s.name}`, `asd_view_${s.id}`).row();
      }
      kb.text("↩️ К учителю", `td_view_${teacherId}`);
      const lines = studentsList.map(
        (s) => `  👩\u200d🎓 ${s.name} — ${s.status}${s.language ? ` (${s.language})` : ""}`,
      );
      await ctx.editMessageText(
        `👥 Ученики ${teacher?.name ?? ""} (${studentsList.length}):\n\n${lines.join("\n")}\n\nНажмите для деталей:`,
        { reply_markup: kb },
      );
    } catch (err) {
      console.error("Error in td_students:", err);
      await ctx.editMessageText(ru.error);
    }
  });

  // Teacher detail: stats
  bot.callbackQuery(/^td_stats_(.+)$/, async (ctx) => {
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔ Нет прав" }); return; }
    const teacherId = ctx.match![1];
    await ctx.answerCallbackQuery();
    try {
      const teacher = await getUserById(teacherId);
      const stats = await getTeacherStats(teacherId);
      const payments = await getPaymentsByTeacher(teacherId);
      const income = payments.reduce((sum, p) => sum + parseFloat(p.amount), 0);
      const currentMonth = new Date().toISOString().slice(0, 7);
      const monthIncome = payments
        .filter((p) => p.month === currentMonth)
        .reduce((sum, p) => sum + parseFloat(p.amount), 0);
      const completionRate = stats.totalLessons > 0
        ? Math.round((stats.completedLessons / stats.totalLessons) * 100)
        : 0;

      const report =
        `📊 ${teacher?.name ?? "Учитель"}\n\n` +
        `━━━━━━━━━━━━━━━\n` +
        `👥 Ученики\n  Всего: ${stats.totalStudents} | Активных: ${stats.activeStudents}\n\n` +
        `📚 Уроки\n  Всего: ${stats.totalLessons} | ✅: ${stats.completedLessons} | ⏳: ${stats.scheduledLessons}\n` +
        `  📈 Завершаемость: ${completionRate}%\n\n` +
        `━━━━━━━━━━━━━━━\n` +
        `💰 Доход\n  За месяц: ${monthIncome.toFixed(2)} EUR\n  Всего: ${income.toFixed(2)} EUR\n  Платежей: ${payments.length}`;

      await ctx.editMessageText(report, { reply_markup: teacherDetailKeyboard(teacherId, teacher?.isActive ?? true) });
    } catch (err) {
      console.error("Error in td_stats:", err);
      await ctx.editMessageText(ru.error);
    }
  });

  // Teacher: deactivate
  bot.callbackQuery(/^td_deactivate_(.+)$/, async (ctx) => {
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔ Нет прав" }); return; }
    const teacherId = ctx.match![1];
    await ctx.answerCallbackQuery();
    try {
      await deactivateUser(teacherId);
      await ctx.answerCallbackQuery({ text: "✅ Деактивирован" });
      // Re-render teacher detail
      const teacher = await getUserById(teacherId);
      await ctx.editMessageText(
        `👩\u200d🏫 ${teacher?.name ?? "Учитель"} — 🚫 Деактивирован`,
        { reply_markup: teacherDetailKeyboard(teacherId, false) },
      );
    } catch (err) {
      console.error("Error in td_deactivate:", err);
      await ctx.answerCallbackQuery({ text: "Ошибка" });
    }
  });

  // Teacher: activate
  bot.callbackQuery(/^td_activate_(.+)$/, async (ctx) => {
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔ Нет прав" }); return; }
    const teacherId = ctx.match![1];
    try {
      await reactivateUser(teacherId);
      await ctx.answerCallbackQuery({ text: "✅ Активирован" });
      const teacher = await getUserById(teacherId);
      await ctx.editMessageText(
        `👩\u200d🏫 ${teacher?.name ?? "Учитель"} — ✅ Активен`,
        { reply_markup: teacherDetailKeyboard(teacherId, true) },
      );
    } catch (err) {
      console.error("Error in td_activate:", err);
      await ctx.answerCallbackQuery({ text: "Ошибка" });
    }
  });

  // ── Student detail view ────────────────────────────────────────
  bot.callbackQuery(/^asd_view_(.+)$/, async (ctx) => {
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔ Нет прав" }); return; }
    const studentId = ctx.match![1];
    await ctx.answerCallbackQuery();
    try {
      const detail = await getStudentDetail(studentId);
      if (!detail) { await ctx.editMessageText("❌ Ученик не найден."); return; }

      const statusEmoji: Record<string, string> = {
        active: "✅", paused: "⏸", graduated: "🎓", trial: "🔍",
      };
      let report =
        `👩\u200d🎓 ${detail.name}\n` +
        `  Статус: ${statusEmoji[detail.status] ?? detail.status}\n` +
        `  👩\u200d🏫 Учитель: ${detail.teacherName}\n` +
        `  🌐 Язык: ${detail.language ?? "?"}${detail.level ? ` (${detail.level})` : ""}\n`;
      if (detail.country) report += `  🌍 Страна: ${detail.country}\n`;
      if (detail.phone) report += `  📱 ${detail.phone}\n`;
      if (detail.telegram) report += `  🔗 @${detail.telegram}\n`;
      if (detail.goal) report += `  🎯 Цель: ${detail.goal}\n`;
      if (detail.source) report += `  📌 Источник: ${detail.source}\n`;

      report += `\n━━━━━━━━━━━━━━━\n`;
      report += `📚 Уроков: ${detail.totalLessons} | ✅: ${detail.completedLessons}\n`;

      if (detail.activePackage) {
        const remaining = detail.activePackage.total - detail.activePackage.used;
        report += `📦 Пакет: ${detail.activePackage.type} (${remaining}/${detail.activePackage.total})\n`;
        if (detail.activePackage.price) {
          report += `  💰 Цена: ${detail.activePackage.price} ${detail.activePackage.currency}\n`;
        }
      } else {
        report += `📦 Активный пакет: нет\n`;
      }

      report += `💰 Оплат всего: ${parseFloat(detail.totalPayments).toFixed(2)} EUR\n`;

      if (detail.recentLessons.length > 0) {
        report += `\n━━━━━━━━━━━━━━━\n📅 Последние уроки:\n`;
        for (const l of detail.recentLessons) {
          const emoji = LESSON_STATUS_EMOJI[l.status as keyof typeof LESSON_STATUS_EMOJI] ?? "📋";
          report += `  ${emoji} ${l.date} ${fmtTime(l.time)} — ${l.duration}м\n`;
        }
      }

      await ctx.editMessageText(report, { reply_markup: studentDetailKeyboard(studentId, detail.status) });
    } catch (err) {
      console.error("Error in asd_view:", err);
      await ctx.editMessageText(ru.error);
    }
  });

  // Student: delete (soft)
  bot.callbackQuery(/^sd_delete_(.+)$/, async (ctx) => {
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔ Нет прав" }); return; }
    const studentId = ctx.match![1];
    try {
      await softDeleteStudent(studentId);
      await ctx.answerCallbackQuery({ text: "✅ Удалён" });
      await ctx.editMessageText("✅ Ученик удалён (архивирован).", {
        reply_markup: new InlineKeyboard().text("↩️ К ученикам", "admin_all_students"),
      });
    } catch (err) {
      console.error("Error in sd_delete:", err);
      await ctx.answerCallbackQuery({ text: "Ошибка" });
    }
  });

  // Student: change status (pause / graduate / activate)
  bot.callbackQuery(/^sd_pause_(.+)$/, async (ctx) => {
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔" }); return; }
    const studentId = ctx.match![1];
    try {
      await updateStudent(studentId, { status: "paused" });
      await ctx.answerCallbackQuery({ text: "⏸ Пауза" });
      await ctx.editMessageReplyMarkup({ reply_markup: studentDetailKeyboard(studentId, "paused") });
    } catch (err) {
      console.error("Error in sd_pause:", err);
      await ctx.answerCallbackQuery({ text: "Ошибка" });
    }
  });

  bot.callbackQuery(/^sd_graduate_(.+)$/, async (ctx) => {
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔" }); return; }
    const studentId = ctx.match![1];
    try {
      await updateStudent(studentId, { status: "graduated" });
      await ctx.answerCallbackQuery({ text: "🎓 Выпускник" });
      await ctx.editMessageReplyMarkup({ reply_markup: studentDetailKeyboard(studentId, "graduated") });
    } catch (err) {
      console.error("Error in sd_graduate:", err);
      await ctx.answerCallbackQuery({ text: "Ошибка" });
    }
  });

  bot.callbackQuery(/^sd_activate_(.+)$/, async (ctx) => {
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔" }); return; }
    const studentId = ctx.match![1];
    try {
      await updateStudent(studentId, { status: "active" });
      await ctx.answerCallbackQuery({ text: "✅ Активен" });
      await ctx.editMessageReplyMarkup({ reply_markup: studentDetailKeyboard(studentId, "active") });
    } catch (err) {
      console.error("Error in sd_activate:", err);
      await ctx.answerCallbackQuery({ text: "Ошибка" });
    }
  });

  // Student: edit (start dialog)
  bot.callbackQuery(/^sd_edit_(.+)$/, async (ctx) => {
    const user = getUser(ctx);
    if (!isAdmin(user)) { await ctx.answerCallbackQuery({ text: "⛔" }); return; }
    const studentId = ctx.match![1];
    if (ctx.session.dialog) clearDialog(ctx);
    await ctx.answerCallbackQuery();
    const detail = await getStudentDetail(studentId);
    if (!detail) { await ctx.editMessageText("❌ Ученик не найден."); return; }
    startDialog(ctx, "edit_student");
    setDialogData(ctx, "studentId", studentId);
    await ctx.reply(
      `📝 Редактирование: ${detail.name}\n\nВыберите поле для изменения:`,
      { reply_markup: new InlineKeyboard()
        .text("👤 Имя", "se_name")
        .text("📱 Телефон", "se_phone").row()
        .text("🎯 Цель", "se_goal")
        .text("📝 Заметки", "se_notes").row()
        .text("🌍 Страна", "se_country")
        .text("🌐 Язык", "se_language").row()
        .text("❌ Отмена", "cancel") },
    );
  });

  // Student edit: field selection
  bot.callbackQuery(/^se_(name|phone|goal|notes|country|language)$/, async (ctx) => {
    if (ctx.session.dialog !== "edit_student") {
      await ctx.answerCallbackQuery({ text: "Не актуально" });
      return;
    }
    const field = ctx.match![1];
    setDialogData(ctx, "editField", field);
    nextStep(ctx);
    await ctx.answerCallbackQuery();
    const prompts: Record<string, string> = {
      name: "Отправьте новое имя:",
      phone: "Отправьте новый телефон (или '-' чтобы очистить):",
      goal: "Отправьте новую цель (или '-' чтобы очистить):",
      notes: "Отправьте заметки (или '-' чтобы очистить):",
      country: "Отправьте новую страну (или '-' чтобы очистить):",
      language: "Выберите язык:",
    };
    if (field === "language") {
      await ctx.reply(prompts[field], { reply_markup: languageKeyboard() });
    } else {
      await ctx.reply(prompts[field], { reply_markup: new InlineKeyboard().text("❌ Отмена", "cancel") });
    }
  });

  // ── Main menu (Keyboard buttons) ─────────────────────────────
  const menuButtons: Record<string, (ctx: BotContext) => Promise<void>> = {
    "📅 Сегодня": handleToday,
    "🗓 Неделя": handleWeek,
    "👥 Ученики": handleStudents,
    "📊 Статистика": handleStats,
    "➕ Добавить": async (ctx) => {
      if (ctx.session.dialog) clearDialog(ctx);
      await ctx.reply("➕ Что добавить?", {
        reply_markup: addSubmenuKeyboard(),
      });
    },
    "⚙️ Ещё": async (ctx) => {
      if (ctx.session.dialog) clearDialog(ctx);
      const user = getUser(ctx);
      await ctx.reply("⚙️ Дополнительные функции:", {
        reply_markup: moreSubmenuKeyboard(isAdmin(user)),
      });
    },
  };

  bot.on("message:text", async (ctx, next) => {
    const text = ctx.message.text;
    if (text.startsWith("/")) return next();

    const handler = menuButtons[text];
    if (handler) {
      if (ctx.session.dialog) {
        clearDialog(ctx);
      }
      await handler(ctx);
      return;
    }

    return next();
  });
}

async function handleToday(ctx: BotContext): Promise<void> {
  const user = getUser(ctx);
  if (!isTeacherOrAdmin(user)) { await ctx.reply("⛔ Недостаточно прав."); return; }
  try {
    const today = todayInTz(user.timezone);
    const lessonsList = await getLessonsByDate(user.id, today);
    const recurringSlots = await getScheduleByTeacher(user.id);

    // Get today's weekday (1=Mon..7=Sun)
    const todayDate = new Date(today);
    const jsDay = todayDate.getDay();
    const dbWeekday = jsDay === 0 ? 7 : jsDay;
    const todaySlots = recurringSlots.filter((s) => s.weekday === dbWeekday);

    if (lessonsList.length === 0 && todaySlots.length === 0) {
      await ctx.reply(ru.noLessonsToday);
      return;
    }

    const dayLabels = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
    const lines: string[] = [`� ${dayLabels[jsDay]}, ${todayDate.getDate()} ← сегодня\n`];

    // Show recurring slots without actual lessons
    for (const s of todaySlots) {
      const hasLesson = lessonsList.some(
        (l) => l.time === s.time && l.studentId === s.studentId,
      );
      if (!hasLesson) {
        lines.push(`   🔁 ${fmtTime(s.time)} · ${s.student.name} · ${s.duration}м`);
      }
    }

    // Show actual lessons
    for (const l of lessonsList) {
      const emoji = LESSON_STATUS_EMOJI[l.status];
      const lang = l.student.language || "?";
      const level = l.student.level || "?";
      lines.push(`   ${emoji} ${fmtTime(l.time)} · ${l.student.name} · ${lang} ${level} · ${l.duration}м`);
    }

    const scheduled = lessonsList.filter((l) => l.status === "scheduled").length;
    const completed = lessonsList.filter((l) => l.status === "completed").length;
    const summary = `\n\n━━━━━━━━━━━━━━━\n⏳ Запланировано: ${scheduled} | ✅ Проведено: ${completed} | 🔁 Слотов: ${todaySlots.length}`;

    const msg = lines.join("\n") + summary;
    if (lessonsList.some((l) => l.status === "scheduled")) {
      const kb = new InlineKeyboard();
      for (const lesson of lessonsList) {
        if (lesson.status === "scheduled") {
          const t = fmtTime(lesson.time);
          kb.text(`✅ ${t} ${lesson.student.name}`, `ls_done_${lesson.id}`)
            .text(`🚫 Не пришёл`, `ls_noshow_${lesson.id}`).row()
            .text(`🔄 Перенести`, `ls_reschedule_${lesson.id}`)
            .text(`❌ Отменить`, `ls_cancel_${lesson.id}`).row();
        }
      }
      await ctx.reply(msg, { reply_markup: kb });
    } else {
      await ctx.reply(msg);
    }
  } catch (err) {
    console.error("Error in today:", err);
    await ctx.reply(ru.error);
  }
}

async function handleWeek(ctx: BotContext): Promise<void> {
  const user = getUser(ctx);
  if (!isTeacherOrAdmin(user)) { await ctx.reply("⛔ Недостаточно прав."); return; }
  try {
    const { start, end } = getWeekRangeInTz(user.timezone);
    const lessonsList = await getLessonsForWeek(user.id, start, end);
    const recurringSlots = await getScheduleByTeacher(user.id);

    const dayLabels = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];

    // Build a map: date string → lessons
    const lessonsByDay = new Map<string, typeof lessonsList>();
    for (const l of lessonsList) {
      if (!lessonsByDay.has(l.date)) lessonsByDay.set(l.date, []);
      lessonsByDay.get(l.date)!.push(l);
    }

    // Build a map: weekday → recurring slots
    const slotsByWeekday = new Map<number, typeof recurringSlots>();
    for (const s of recurringSlots) {
      if (!slotsByWeekday.has(s.weekday)) slotsByWeekday.set(s.weekday, []);
      slotsByWeekday.get(s.weekday)!.push(s);
    }

    // Generate all 7 days of the week
    const startDate = new Date(start);
    const lines: string[] = [];
    let hasContent = false;
    const todayStr = todayInTz(user.timezone);

    for (let i = 0; i < 7; i++) {
      const date = new Date(startDate);
      date.setDate(startDate.getDate() + i);
      const dateStr = date.toISOString().split("T")[0];
      const jsWeekday = date.getDay();
      const dbWeekday = jsWeekday === 0 ? 7 : jsWeekday;
      const dayLabel = dayLabels[jsWeekday];
      const dayNum = date.getDate();
      const isToday = dateStr === todayStr;

      const dayLessons = lessonsByDay.get(dateStr) ?? [];
      const daySlots = slotsByWeekday.get(dbWeekday) ?? [];

      if (dayLessons.length === 0 && daySlots.length === 0) continue;

      hasContent = true;
      if (lines.length > 0) lines.push("");
      const todayMark = isToday ? " ← сегодня" : "";
      lines.push(`📌 ${dayLabel} ${dayNum}${todayMark}`);

      // Show recurring slots first
      for (const s of daySlots) {
        const hasLesson = dayLessons.some(
          (l) => l.time === s.time && l.studentId === s.studentId,
        );
        if (!hasLesson) {
          lines.push(`   🔁 ${fmtTime(s.time)} · ${s.student.name} · ${s.duration}м`);
        }
      }

      // Show actual lessons
      for (const l of dayLessons) {
        const emoji = LESSON_STATUS_EMOJI[l.status];
        const lang = l.student.language || "?";
        const level = l.student.level || "?";
        lines.push(`   ${emoji} ${fmtTime(l.time)} · ${l.student.name} · ${lang} ${level} · ${l.duration}м`);
      }
    }

    if (!hasContent) {
      await ctx.reply(ru.noLessonsWeek);
      return;
    }

    const total = lessonsList.length;
    const completed = lessonsList.filter((l) => l.status === "completed").length;
    const scheduled = lessonsList.filter((l) => l.status === "scheduled").length;
    const recurringCount = recurringSlots.length;

    const header = `📅 Неделя (${start} — ${end})\n`;
    const summary = `\n\n━━━━━━━━━━━━━━━\n📚 Уроков: ${total} | ✅: ${completed} | ⏳: ${scheduled}\n🔁 Регулярных слотов: ${recurringCount}`;

    const msg = header + lines.join("\n") + summary;

    if (lessonsList.some((l) => l.status === "scheduled")) {
      const kb = new InlineKeyboard();
      for (const lesson of lessonsList) {
        if (lesson.status === "scheduled") {
          const t = fmtTime(lesson.time);
          kb.text(`✅ ${lesson.date} ${t} ${lesson.student.name}`, `ls_done_${lesson.id}`).row()
            .text(`🔄 Перенести`, `ls_reschedule_${lesson.id}`)
            .text(`🚫 Не пришёл`, `ls_noshow_${lesson.id}`).row()
            .text(`❌ Отменить`, `ls_cancel_${lesson.id}`).row();
        }
      }
      await ctx.reply(msg, { reply_markup: kb });
    } else {
      await ctx.reply(msg);
    }
  } catch (err) {
    console.error("Error in week:", err);
    await ctx.reply(ru.error);
  }
}

async function handleStudents(ctx: BotContext): Promise<void> {
  const user = getUser(ctx);
  if (!isTeacherOrAdmin(user)) { await ctx.reply("⛔ Недостаточно прав."); return; }
  try {
    const studentList = await getStudentsByTeacher(user.id);
    await ctx.reply(formatStudentsList(studentList));
  } catch (err) {
    console.error("Error in students:", err);
    await ctx.reply(ru.error);
  }
}

async function handleStats(ctx: BotContext): Promise<void> {
  const user = getUser(ctx);
  if (!isTeacherOrAdmin(user)) { await ctx.reply("⛔ Недостаточно прав."); return; }
  try {
    const stats = await getTeacherStats(user.id);
    const payments = await getPaymentsByTeacher(user.id);
    const currentMonth = new Date().toISOString().slice(0, 7);
    const monthPayments = payments.filter((p) => p.month === currentMonth);
    const monthIncome = monthPayments.reduce((sum, p) => sum + parseFloat(p.amount), 0);
    const totalIncome = payments.reduce((sum, p) => sum + parseFloat(p.amount), 0);

    const completionRate = stats.totalLessons > 0
      ? Math.round((stats.completedLessons / stats.totalLessons) * 100)
      : 0;

    const report =
      `📊 Статистика\n\n` +
      `━━━━━━━━━━━━━━━\n` +
      `👥 Ученики\n` +
      `  Всего: ${stats.totalStudents}\n` +
      `  Активных: ${stats.activeStudents}\n\n` +
      `📚 Уроки\n` +
      `  Всего: ${stats.totalLessons}\n` +
      `  ✅ Проведено: ${stats.completedLessons}\n` +
      `  ⏳ Запланировано: ${stats.scheduledLessons}\n` +
      `  📈 Завершаемость: ${completionRate}%\n\n` +
      `━━━━━━━━━━━━━━━\n` +
      `💰 Доход\n` +
      `  За месяц: ${monthIncome.toFixed(2)} EUR\n` +
      `  Всего: ${totalIncome.toFixed(2)} EUR\n` +
      `  Платежей: ${payments.length}`;

    const kb = new InlineKeyboard()
      .text("📅 Сегодня", "goto_today")
      .text("🗓 Неделя", "goto_week");
    await ctx.reply(report, { reply_markup: kb });
  } catch (err) {
    console.error("Error in stats:", err);
    await ctx.reply(ru.error);
  }
}

function makeProgressBar(pct: number): string {
  const filled = Math.round(pct / 10);
  const empty = 10 - filled;
  return `[${"█".repeat(filled)}${"░".repeat(empty)}] ${pct}%`;
}

const HOLIDAY_STATUS_LABEL: Record<string, string> = {
  pending: "⏳ Ожидает",
  approved: "✅ Одобрен",
  rejected: "❌ Отклонён",
};

async function showTeacherHolidays(ctx: BotContext, teacherId: string): Promise<void> {
  const list = await getHolidaysByTeacher(teacherId);
  let text = "🏖 Мои отпуска\n\n";
  const kb = new InlineKeyboard();

  if (list.length === 0) {
    text += "Нет записей.";
  } else {
    for (const h of list) {
      const statusLabel = HOLIDAY_STATUS_LABEL[h.status] ?? h.status;
      text += `  ${statusLabel}  📅 ${h.startDate} → ${h.endDate}`;
      if (h.reason) text += ` (${h.reason})`;
      text += "\n";
      if (h.status !== "pending") {
        kb.text(`🗑 ${h.startDate}→${h.endDate}`, `hl_delete_${h.id}`).row();
      }
    }
  }
  kb.text("➕ Запросить отпуск", "hl_add").row()
    .text("↩️ Назад", "back_more");
  await ctx.editMessageText(text, { reply_markup: kb });
}

async function showAdminHolidays(ctx: BotContext): Promise<void> {
  const pending = await getPendingHolidays();
  const allTeachers = await getAllTeachers();

  let text = "🏖 Управление отпусками\n\n";

  const kb = new InlineKeyboard();

  if (pending.length > 0) {
    text += "⏳ Ожидают подтверждения:\n";
    for (const h of pending) {
      text += `  👩‍🏫 ${h.teacherName}  📅 ${h.startDate} → ${h.endDate}`;
      if (h.reason) text += ` (${h.reason})`;
      text += "\n";
      kb.text(`✅ ${h.teacherName} ${h.startDate}`, `hl_approve_${h.id}`)
        .text(`❌`, `hl_reject_${h.id}`).row();
    }
    text += "\n";
  }

  text += "📋 Все отпуска:\n";
  for (const teacher of allTeachers) {
    const teacherHolidays = await getHolidaysByTeacher(teacher.id);
    for (const h of teacherHolidays) {
      if (h.status === "rejected") continue;
      const statusLabel = HOLIDAY_STATUS_LABEL[h.status] ?? h.status;
      text += `  ${statusLabel}  👩‍🏫 ${teacher.name}  📅 ${h.startDate} → ${h.endDate}`;
      if (h.reason) text += ` (${h.reason})`;
      text += "\n";
    }
  }

  if (pending.length === 0 && allTeachers.length === 0) {
    text += "Нет записей.";
  }

  kb.text("↩️ Назад", "back_more");
  await ctx.editMessageText(text, { reply_markup: kb });
}
