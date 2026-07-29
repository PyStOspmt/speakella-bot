import type { Bot } from "grammy";
import { InlineKeyboard } from "grammy";
import type { BotContext } from "./session.js";
import {
  getUser,
  startDialog,
  clearDialog,
  setDialogData,
  getDialogData,
  nextStep,
} from "./session.js";
import { isValidTimezone, formatTimeInTz, fmtTime } from "../services/timezone.js";
import { formatInTimeZone } from "date-fns-tz";
import { isAdmin, isTeacherOrAdmin } from "../services/permissions.js";
import { createStudent, getStudentsByTeacher, searchStudentsByName, getActivePackage, incrementPackageUsed, decrementPackageUsed, updateStudent } from "../db/queries/students.js";
import { createLesson, updateLessonStatus, updateLessonDateTime, checkOverlapping, getLessonById, getLessonWithStudent } from "../db/queries/lessons.js";
import { createProgress, getProgressByStudent } from "../db/queries/progress.js";
import { createPayment } from "../db/queries/payments.js";
import { getScheduleByTeacher, createScheduleSlot, deactivateScheduleSlot } from "../db/queries/schedule.js";
import { createHoliday, updateHolidayStatus, getPendingHolidays } from "../db/queries/holidays.js";
import { createUser, getUserByTelegramId, updateUserTimezone, updateNotificationSettings, getAllTeachers, getAdmins, getUserById } from "../db/queries/users.js";
import { db } from "../db/client.js";
import { packages } from "../db/schema.js";
import { PACKAGE_TYPE_LABEL } from "../types/index.js";
import {
  timezoneKeyboard,
  languageKeyboard,
  levelKeyboard,
  packageKeyboard,
  addPackageKeyboard,
  confirmKeyboard,
  cancelKeyboard,
  durationKeyboard,
  studentPickerKeyboard,
  paymentStudentPickerKeyboard,
  paymentMethodKeyboard,
  weekdayKeyboard,
  scheduleSlotKeyboard,
} from "./keyboards.js";
import { ru } from "../i18n/ru.js";

export function registerDialogs(bot: Bot<BotContext>): void {
  // ── Cancel callback ──────────────────────────────────────────
  bot.callbackQuery("cancel", async (ctx) => {
    clearDialog(ctx);
    await ctx.answerCallbackQuery();
    try {
      await ctx.editMessageText("❌ Отменено.");
    } catch {
      await ctx.reply("❌ Отменено.");
    }
  });

  // ── Skip extra fields (add_student optional steps) ────────────
  bot.callbackQuery("skip_extra", async (ctx) => {
    if (ctx.session.dialog !== "add_student") {
      await ctx.answerCallbackQuery({ text: "Не актуально" });
      return;
    }
    await ctx.answerCallbackQuery();
    await advanceExtraField(ctx);
  });

  // ── Skip holiday reason ───────────────────────────────────────
  bot.callbackQuery("skip_holiday_reason", async (ctx) => {
    if (ctx.session.dialog !== "add_holiday" || ctx.session.step !== 2) {
      await ctx.answerCallbackQuery({ text: "Не актуально" });
      return;
    }
    const user = getUser(ctx);
    const startDate = getDialogData<string>(ctx, "startDate")!;
    const endDate = getDialogData<string>(ctx, "endDate")!;
    try {
      const holiday = await createHoliday(user.id, startDate, endDate, undefined);
      clearDialog(ctx);
      await ctx.answerCallbackQuery();
      await ctx.reply(
        `✅ Запрос на отпуск отправлен администратору!\n\n` +
        `📅 ${startDate} → ${endDate}\n\n` +
        `⏳ Статус: ожидает подтверждения`,
      );
      await notifyAdminsHolidayRequest(ctx, user.name, holiday.id, startDate, endDate, undefined);
    } catch (err) {
      console.error("Error creating holiday:", err);
      await ctx.answerCallbackQuery({ text: "Ошибка" });
      clearDialog(ctx);
    }
  });

  // ── Timezone selection callback ──────────────────────────────
  bot.callbackQuery(/^tz_(.+)$/, async (ctx) => {
    const tz = ctx.match![1];
    if (!isValidTimezone(tz)) {
      await ctx.answerCallbackQuery({ text: "Неверный часовой пояс" });
      return;
    }
    const user = getUser(ctx);
    try {
      await updateUserTimezone(user.id, tz);
      await ctx.answerCallbackQuery({ text: `✅ ${tz}` });
      await ctx.editMessageText(ru.timezoneSet(tz));
    } catch {
      await ctx.answerCallbackQuery({ text: "Ошибка" });
    }
  });

  // ── Language selection (add_student step 2) ──────────────────
  bot.callbackQuery(/^lang_(.+)$/, async (ctx) => {
    const lang = ctx.match![1];

    if (ctx.session.dialog === "edit_student" && ctx.session.step === 1) {
      const studentId = getDialogData<string>(ctx, "studentId")!;
      try {
        await updateStudent(studentId, { language: lang });
        clearDialog(ctx);
        await ctx.answerCallbackQuery({ text: "✅ Язык обновлён" });
        await ctx.editMessageText(`✅ Язык обновлён: ${lang}`);
      } catch (err) {
        console.error("Error updating student language:", err);
        await ctx.answerCallbackQuery({ text: "Ошибка" });
      }
      return;
    }

    if (ctx.session.dialog !== "add_student" || ctx.session.step !== 2) {
      await ctx.answerCallbackQuery({ text: "Не актуально" });
      return;
    }
    setDialogData(ctx, "language", lang);
    nextStep(ctx);
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(
      `📚 Язык: ${lang}\n\nВыберите уровень ученика:`,
      { reply_markup: levelKeyboard() },
    );
  });

  // ── Level selection (add_student step 3 / add_progress step 3) ─
  bot.callbackQuery(/^lvl_(.+)$/, async (ctx) => {
    const level = ctx.match![1];

    if (ctx.session.dialog === "add_progress" && ctx.session.step === 3) {
      setDialogData(ctx, "level", level);
      const studentId = getDialogData<string>(ctx, "studentId")!;
      const language = getDialogData<string>(ctx, "language")!;
      const module = getDialogData<string>(ctx, "module")!;
      const topic = getDialogData<string | null>(ctx, "topic") ?? null;

      try {
        await createProgress({
          studentId,
          language,
          module,
          topic,
          level: level as "A1" | "A2" | "B1" | "B2" | "C1" | "C2",
          status: "not_started",
        });
        clearDialog(ctx);
        await ctx.answerCallbackQuery({ text: "✅ Добавлен" });
        await ctx.editMessageText(
          `✅ Модуль добавлен!\n\n` +
          `🌐 ${language}\n` +
          `📚 ${module}${topic ? ` → ${topic}` : ""}\n` +
          `🎯 ${level}`,
          { reply_markup: new InlineKeyboard().text("📈 К прогрессу", `pg_view_${studentId}`) },
        );
      } catch (err) {
        console.error("Error creating progress:", err);
        await ctx.answerCallbackQuery({ text: "Ошибка" });
        await ctx.reply(ru.error);
        clearDialog(ctx);
      }
      return;
    }

    if (ctx.session.dialog !== "add_student" || ctx.session.step !== 3) {
      await ctx.answerCallbackQuery({ text: "Не актуально" });
      return;
    }
    setDialogData(ctx, "level", level);
    nextStep(ctx);
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(
      `📊 Уровень: ${level}\n\nВыберите пакет уроков:`,
      { reply_markup: packageKeyboard() },
    );
  });

  // ── Package selection (add_student step 4) ───────────────────
  bot.callbackQuery(/^pkg_(.+)_(\d+)$/, async (ctx) => {
    if (ctx.session.dialog !== "add_student" || ctx.session.step !== 4) {
      await ctx.answerCallbackQuery({ text: "Не актуально" });
      return;
    }
    const pkgType = ctx.match![1] as "single" | "pack8" | "pack20" | "kids" | "trial";
    const pkgTotal = parseInt(ctx.match![2], 10);
    setDialogData(ctx, "packageType", pkgType);
    setDialogData(ctx, "packageTotal", pkgTotal);
    nextStep(ctx);
    await ctx.answerCallbackQuery();

    const name = getDialogData<string>(ctx, "name");
    const lang = getDialogData<string>(ctx, "language");
    const level = getDialogData<string>(ctx, "level");
    const pkgLabel = PACKAGE_TYPE_LABEL[pkgType];

    await ctx.editMessageText(
      `Проверьте данные ученика:\n\n` +
        `👤 Имя: ${name}\n` +
        `🌐 Язык: ${lang}\n` +
        `📊 Уровень: ${level}\n` +
        `📦 Пакет: ${pkgLabel} (${pkgTotal} уроков)\n\n` +
        `Всё верно?`,
      { reply_markup: confirmKeyboard() },
    );
  });

  // ── Confirm Yes ──────────────────────────────────────────────
  bot.callbackQuery("confirm_yes", async (ctx) => {
    const dialog = ctx.session.dialog;
    if (dialog === "add_student") {
      await handleAddStudentConfirm(ctx);
    } else if (dialog === "add_teacher") {
      await handleAddTeacherConfirm(ctx);
    } else if (dialog === "add_lesson") {
      await handleAddLessonConfirm(ctx);
    } else if (dialog === "add_package") {
      await handleAddPackageConfirm(ctx);
    } else if (dialog === "add_payment") {
      await handleAddPaymentConfirm(ctx);
    } else {
      await ctx.answerCallbackQuery({ text: "Не актуально" });
    }
  });

  // ── Confirm No ───────────────────────────────────────────────
  bot.callbackQuery("confirm_no", async (ctx) => {
    clearDialog(ctx);
    await ctx.answerCallbackQuery();
    try {
      await ctx.editMessageText("❌ Отменено. Используйте /students для списка.");
    } catch {
      await ctx.reply("❌ Отменено. Используйте /students для списка.");
    }
  });

  // ── Student picker for lesson (add_lesson step 0) ───────────
  bot.callbackQuery(/^sl_(.+)$/, async (ctx) => {
    const studentId = ctx.match![1];

    if (ctx.session.dialog !== "add_lesson" || ctx.session.step !== 0) {
      if (!ctx.session.dialog) {
        const user = getUser(ctx);
        if (!isTeacherOrAdmin(user)) {
          await ctx.answerCallbackQuery({ text: "⛔ Нет прав" });
          return;
        }
        const studentsList = await getStudentsByTeacher(user.id);
        const student = studentsList.find((s) => s.id === studentId);
        if (!student) {
          await ctx.answerCallbackQuery({ text: "Ученик не найден" });
          return;
        }
        const namesMap: Record<string, string> = {};
        for (const s of studentsList) namesMap[s.id] = s.name;
        startDialog(ctx, "add_lesson");
        setDialogData(ctx, "studentId", studentId);
        setDialogData(ctx, "studentNames", namesMap);
        nextStep(ctx);
        await ctx.answerCallbackQuery();
        await ctx.editMessageText(
          `👤 Ученик: ${student.name}\n\nОтправьте дату урока (ДД.ММ.ГГГГ или сегодня/завтра):`,
          { reply_markup: new InlineKeyboard().text("❌ Отмена", "cancel") },
        );
        return;
      }
      await ctx.answerCallbackQuery({ text: "Не актуально" });
      return;
    }
    setDialogData(ctx, "studentId", studentId);
    nextStep(ctx);
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(
      `👤 Ученик выбран.\n\nОтправьте дату урока (ДД.ММ.ГГГГ или сегодня/завтра):`,
    );
  });

  // ── Duration selection (add_lesson step 3 / add_schedule_slot step 3) ─
  bot.callbackQuery(/^dur_(\d+)$/, async (ctx) => {
    const duration = parseInt(ctx.match![1], 10);

    if (ctx.session.dialog === "add_schedule_slot" && ctx.session.step === 3) {
      setDialogData(ctx, "duration", duration);
      const user = getUser(ctx);
      const studentId = getDialogData<string>(ctx, "studentId")!;
      const weekday = getDialogData<number>(ctx, "weekday")!;
      const time = getDialogData<string>(ctx, "time")!;
      const namesMap = getDialogData<Record<string, string>>(ctx, "studentNames") ?? {};
      const sName = namesMap[studentId] ?? "Ученик";
      const dayLabels = ["", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

      try {
        await createScheduleSlot({
          studentId,
          teacherId: user.id,
          weekday,
          time,
          duration,
          active: true,
        });
        clearDialog(ctx);
        await ctx.answerCallbackQuery({ text: "✅ Создан" });
        await ctx.editMessageText(
          `✅ Слот расписания добавлен!\n\n` +
            `👤 ${sName}\n` +
            `📅 ${dayLabels[weekday]} в ${fmtTime(time)}\n` +
            `⏱ ${duration} мин`,
        );
      } catch (err) {
        console.error("Error creating schedule slot:", err);
        await ctx.answerCallbackQuery({ text: "Ошибка" });
        await ctx.reply(ru.error);
        clearDialog(ctx);
      }
      return;
    }

    if (ctx.session.dialog !== "add_lesson" || ctx.session.step !== 3) {
      await ctx.answerCallbackQuery({ text: "Не актуально" });
      return;
    }
    setDialogData(ctx, "duration", duration);
    nextStep(ctx);
    await ctx.answerCallbackQuery();

    const studentId = getDialogData<string>(ctx, "studentId")!;
    const date = getDialogData<string>(ctx, "date")!;
    const time = getDialogData<string>(ctx, "time")!;
    const namesMap = getDialogData<Record<string, string>>(ctx, "studentNames") ?? {};
    const sName = namesMap[studentId] ?? "Ученик";

    await ctx.editMessageText(
      `Проверьте данные урока:\n\n` +
        `👤 Ученик: ${sName}\n` +
        `📅 Дата: ${date}\n` +
        `🕐 Время: ${fmtTime(time)}\n` +
        `⏱ Длительность: ${duration} мин\n\n` +
        `Всё верно?`,
      { reply_markup: confirmKeyboard() },
    );
  });

  // ── Lesson status callbacks ──────────────────────────────────
  bot.callbackQuery(/^ls_done_(.+)$/, async (ctx) => {
    await handleLessonStatus(ctx, ctx.match![1], "completed");
  });
  bot.callbackQuery(/^ls_noshow_(.+)$/, async (ctx) => {
    await handleLessonStatus(ctx, ctx.match![1], "no_show");
  });
  bot.callbackQuery(/^ls_cancel_(.+)$/, async (ctx) => {
    await handleLessonStatus(ctx, ctx.match![1], "cancelled");
  });

  // ── Create lesson in debt (no package) ────────────────────────
  bot.callbackQuery("ls_debt_confirm", async (ctx) => {
    if (ctx.session.dialog !== "add_lesson") {
      await ctx.answerCallbackQuery({ text: "Не актуально" });
      return;
    }
    const user = getUser(ctx);
    const studentId = getDialogData<string>(ctx, "studentId")!;
    const date = getDialogData<string>(ctx, "date")!;
    const time = getDialogData<string>(ctx, "time")!;
    const duration = getDialogData<number>(ctx, "duration")!;
    const namesMap = getDialogData<Record<string, string>>(ctx, "studentNames") ?? {};
    const sName = namesMap[studentId] ?? "Ученик";

    try {
      await createLesson({
        studentId,
        teacherId: user.id,
        packageId: null,
        date,
        time,
        duration,
        status: "scheduled",
      });
      clearDialog(ctx);
      await ctx.answerCallbackQuery({ text: "✅ Создан (в долг)" });
      await ctx.editMessageText(
        `✅ Урок запланирован (в долг)!\n\n` +
          `👤 ${sName}\n` +
          `📅 ${date} в ${fmtTime(time)}\n` +
          `⏱ ${duration} мин\n\n` +
          `⚠️ Пакет не использован. Добавьте пакет через /add_package.`,
      );
    } catch (err) {
      console.error("Error creating debt lesson:", err);
      await ctx.answerCallbackQuery({ text: "Ошибка" });
      await ctx.reply(ru.error);
      clearDialog(ctx);
    }
  });

  // ── Reschedule lesson dialog ──────────────────────────────────
  bot.callbackQuery(/^ls_reschedule_(.+)$/, async (ctx) => {
    const lessonId = ctx.match![1];
    const lesson = await getLessonById(lessonId);
    if (!lesson) {
      await ctx.answerCallbackQuery({ text: "Урок не найден" });
      return;
    }
    if (lesson.status !== "scheduled") {
      await ctx.answerCallbackQuery({ text: "Уже обработан" });
      return;
    }
    if (ctx.session.dialog) clearDialog(ctx);
    startDialog(ctx, "reschedule_lesson");
    setDialogData(ctx, "lessonId", lessonId);
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(
      `🔄 Перенос урока\n\nОтправьте новую дату (ДД.ММ.ГГГГ или сегодня/завтра):`,
      { reply_markup: cancelKeyboard() },
    );
  });

  // ── Student picker for add_package (step 0) ──────────────────
  bot.callbackQuery(/^sp_(.+)$/, async (ctx) => {
    const studentId = ctx.match![1];

    if (ctx.session.dialog !== "add_package" || ctx.session.step !== 0) {
      if (!ctx.session.dialog) {
        const user = getUser(ctx);
        if (!isTeacherOrAdmin(user)) {
          await ctx.answerCallbackQuery({ text: "⛔ Нет прав" });
          return;
        }
        const studentsList = await getStudentsByTeacher(user.id);
        const student = studentsList.find((s) => s.id === studentId);
        if (!student) {
          await ctx.answerCallbackQuery({ text: "Ученик не найден" });
          return;
        }
        startDialog(ctx, "add_package");
        setDialogData(ctx, "studentId", studentId);
        nextStep(ctx);
        await ctx.answerCallbackQuery();
        await ctx.editMessageText("📦 Выберите тип пакета:", {
          reply_markup: addPackageKeyboard(),
        });
        return;
      }
      await ctx.answerCallbackQuery({ text: "Не актуально" });
      return;
    }
    setDialogData(ctx, "studentId", studentId);
    nextStep(ctx);
    await ctx.answerCallbackQuery();
    await ctx.editMessageText("Выберите тип пакета:", {
      reply_markup: addPackageKeyboard(),
    });
  });

  // ── Package type selection for add_package (step 1) ──────────
  bot.callbackQuery(/^ap_(.+)_(\d+)$/, async (ctx) => {
    if (ctx.session.dialog !== "add_package" || ctx.session.step !== 1) {
      await ctx.answerCallbackQuery({ text: "Не актуально" });
      return;
    }
    const pkgType = ctx.match![1] as "single" | "pack8" | "pack20" | "kids" | "trial";
    const pkgTotal = parseInt(ctx.match![2], 10);
    setDialogData(ctx, "packageType", pkgType);
    setDialogData(ctx, "packageTotal", pkgTotal);
    nextStep(ctx);
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(
      `📦 ${PACKAGE_TYPE_LABEL[pkgType]} — ${pkgTotal} уроков\n\n` +
        `Отправьте цену пакета в EUR (или 0 для trial):`,
    );
  });

  // ── Student picker for add_payment (step 0) ──────────────────
  bot.callbackQuery(/^ps_(.+)$/, async (ctx) => {
    const studentId = ctx.match![1];

    if (ctx.session.dialog !== "add_payment" || ctx.session.step !== 0) {
      if (!ctx.session.dialog) {
        const user = getUser(ctx);
        if (!isTeacherOrAdmin(user)) {
          await ctx.answerCallbackQuery({ text: "⛔ Нет прав" });
          return;
        }
        const studentsList = await getStudentsByTeacher(user.id);
        const student = studentsList.find((s) => s.id === studentId);
        if (!student) {
          await ctx.answerCallbackQuery({ text: "Ученик не найден" });
          return;
        }
        startDialog(ctx, "add_payment");
        setDialogData(ctx, "studentId", studentId);
        nextStep(ctx);
        await ctx.answerCallbackQuery();
        await ctx.editMessageText("💰 Отправьте сумму оплаты в EUR:", {
          reply_markup: new InlineKeyboard().text("❌ Отмена", "cancel"),
        });
        return;
      }
      await ctx.answerCallbackQuery({ text: "Не актуально" });
      return;
    }
    setDialogData(ctx, "studentId", studentId);
    nextStep(ctx);
    await ctx.answerCallbackQuery();
    await ctx.editMessageText("💰 Отправьте сумму оплаты в EUR:");
  });

  // ── Payment method selection for add_payment (step 2) ────────
  bot.callbackQuery(/^pm_(.+)$/, async (ctx) => {
    if (ctx.session.dialog !== "add_payment" || ctx.session.step !== 2) {
      await ctx.answerCallbackQuery({ text: "Не актуально" });
      return;
    }
    const method = ctx.match![1] as "card" | "transfer" | "cash" | "online";
    setDialogData(ctx, "method", method);
    nextStep(ctx);

    const studentId = getDialogData<string>(ctx, "studentId")!;
    const amount = getDialogData<number>(ctx, "amount")!;
    const namesMap = getDialogData<Record<string, string>>(ctx, "studentNames") ?? {};
    const sName = namesMap[studentId] ?? "Ученик";
    const methodLabels: Record<string, string> = {
      card: "💳 Карта",
      transfer: "🏦 Перевод",
      cash: "💵 Наличные",
      online: "🌐 Онлайн",
    };

    await ctx.answerCallbackQuery();
    await ctx.editMessageText(
      `Проверьте данные оплаты:\n\n` +
        `👤 Ученик: ${sName}\n` +
        `💰 Сумма: ${amount} EUR\n` +
        `Способ: ${methodLabels[method]}\n\n` +
        `Всё верно?`,
      { reply_markup: confirmKeyboard() },
    );
  });

  // ── Schedule: delete slot ─────────────────────────────────────
  bot.callbackQuery(/^slotdel_(.+)$/, async (ctx) => {
    const slotId = ctx.match![1];
    try {
      await deactivateScheduleSlot(slotId);
      await ctx.answerCallbackQuery({ text: "✅ Удалён" });
      await ctx.editMessageText("✅ Слот расписания удалён.");
    } catch (err) {
      console.error("Error deleting schedule slot:", err);
      await ctx.answerCallbackQuery({ text: "Ошибка" });
    }
  });

  // ── Schedule: add slot button → student picker ────────────────
  bot.callbackQuery("add_slot", async (ctx) => {
    const user = getUser(ctx);
    const studentsList = await getStudentsByTeacher(user.id);
    if (studentsList.length === 0) {
      await ctx.answerCallbackQuery({ text: "Нет учеников" });
      return;
    }
    const namesMap: Record<string, string> = {};
    for (const s of studentsList) {
      namesMap[s.id] = s.name;
    }
    startDialog(ctx, "add_schedule_slot");
    setDialogData(ctx, "studentNames", namesMap);
    const kb = studentPickerKeyboard(
      studentsList.map((s) => ({ id: s.id, name: s.name })),
    );
    // Replace sl_ prefix with ss_ for schedule student picker
    const ssKb = new InlineKeyboard();
    for (const s of studentsList) {
      ssKb.text(s.name, `ss_${s.id}`).row();
    }
    await ctx.answerCallbackQuery();
    await ctx.editMessageText("📅 Добавление слота расписания\n\nВыберите ученика:", {
      reply_markup: ssKb,
    });
  });

  // ── Schedule: student selected → weekday picker ───────────────
  bot.callbackQuery(/^ss_(.+)$/, async (ctx) => {
    if (ctx.session.dialog !== "add_schedule_slot" || ctx.session.step !== 0) {
      await ctx.answerCallbackQuery({ text: "Не актуально" });
      return;
    }
    const studentId = ctx.match![1];
    setDialogData(ctx, "studentId", studentId);
    nextStep(ctx);
    await ctx.answerCallbackQuery();
    await ctx.editMessageText("Выберите день недели:", {
      reply_markup: weekdayKeyboard(),
    });
  });

  // ── Schedule: weekday selected → ask time ─────────────────────
  bot.callbackQuery(/^wd_(\d+)$/, async (ctx) => {
    if (ctx.session.dialog !== "add_schedule_slot" || ctx.session.step !== 1) {
      await ctx.answerCallbackQuery({ text: "Не актуально" });
      return;
    }
    const weekday = parseInt(ctx.match![1], 10);
    setDialogData(ctx, "weekday", weekday);
    nextStep(ctx);
    const dayLabels = ["", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(
      `📅 День: ${dayLabels[weekday]}\n\nОтправьте время (ЧЧ:ММ, например 17:00):`,
    );
  });

  // ── Dialog text input handler ────────────────────────────────
  const menuTexts = new Set([
    "📅 Сегодня", "🗓 Неделя", "👥 Ученики",
    "📊 Статистика", "➕ Добавить", "⚙️ Ещё",
  ]);

  bot.on("message:text", async (ctx, next) => {
    const text = ctx.message.text;
    if (text.startsWith("/")) return next();
    if (!ctx.session.dialog) return next();
    if (menuTexts.has(text)) return next();

    if (ctx.session.dialog === "add_student") {
      await handleAddStudentText(ctx, text);
    } else if (ctx.session.dialog === "add_teacher") {
      await handleAddTeacherText(ctx, text);
    } else if (ctx.session.dialog === "add_lesson") {
      await handleAddLessonText(ctx, text);
    } else if (ctx.session.dialog === "add_package") {
      await handleAddPackageText(ctx, text);
    } else if (ctx.session.dialog === "add_payment") {
      await handleAddPaymentText(ctx, text);
    } else if (ctx.session.dialog === "add_schedule_slot") {
      await handleAddScheduleSlotText(ctx, text);
    } else if (ctx.session.dialog === "reschedule_lesson") {
      await handleRescheduleText(ctx, text);
    } else if (ctx.session.dialog === "add_progress") {
      await handleAddProgressText(ctx, text);
    } else if (ctx.session.dialog === "set_morning_time") {
      await handleSetMorningTimeText(ctx, text);
    } else if (ctx.session.dialog === "broadcast") {
      await handleBroadcastText(ctx, text);
    } else if (ctx.session.dialog === "edit_student") {
      await handleEditStudentText(ctx, text);
    } else if (ctx.session.dialog === "add_holiday") {
      await handleAddHolidayText(ctx, text);
    } else {
      return next();
    }
  });
}

// ── Add Student dialog ─────────────────────────────────────────

async function handleAddStudentText(ctx: BotContext, text: string): Promise<void> {
  if (ctx.session.step === 0) {
    const name = text.trim();
    if (name.length < 2 || name.length > 100) {
      await ctx.reply("❌ Имя должно быть от 2 до 100 символов. Попробуйте снова:");
      return;
    }

    const user = getUser(ctx);
    const existing = await searchStudentsByName(user.id, name);
    if (existing.length > 0) {
      const names = existing.map((s) => s.name).join(", ");
      await ctx.reply(
        `⚠️ Похожий ученик уже есть: ${names}\n\n` +
          `Продолжить создание? Отправьте "да" или новое имя.`,
      );
      setDialogData(ctx, "pendingName", name);
      nextStep(ctx);
      return;
    }

    setDialogData(ctx, "name", name);
    nextStep(ctx);
    nextStep(ctx);
    await ctx.reply(`👤 Имя: ${name}\n\nВыберите язык обучения:`, {
      reply_markup: languageKeyboard(),
    });
  } else if (ctx.session.step === 1) {
    const pendingName = getDialogData<string>(ctx, "pendingName");
    if (text.trim().toLowerCase() === "да" && pendingName) {
      setDialogData(ctx, "name", pendingName);
      nextStep(ctx);
      await ctx.reply(`👤 Имя: ${pendingName}\n\nВыберите язык обучения:`, {
        reply_markup: languageKeyboard(),
      });
    } else {
      const name = text.trim();
      if (name.length < 2 || name.length > 100) {
        await ctx.reply("❌ Имя должно быть от 2 до 100 символов. Попробуйте снова:");
        return;
      }
      setDialogData(ctx, "name", name);
      nextStep(ctx);
      await ctx.reply(`👤 Имя: ${name}\n\nВыберите язык обучения:`, {
        reply_markup: languageKeyboard(),
      });
    }
  } else if (ctx.session.step >= 6 && ctx.session.step <= 10) {
    await handleExtraFieldInput(ctx, text);
  }
}

async function handleAddStudentConfirm(ctx: BotContext): Promise<void> {
  const user = getUser(ctx);
  const name = getDialogData<string>(ctx, "name")!;
  const lang = getDialogData<string>(ctx, "language")!;
  const level = getDialogData<string>(ctx, "level")!;
  const pkgType = getDialogData<string>(ctx, "packageType") as "single" | "pack8" | "pack20" | "kids" | "trial";
  const pkgTotal = getDialogData<number>(ctx, "packageTotal")!;

  try {
    const student = await createStudent({
      teacherId: user.id,
      name,
      language: lang,
      level,
      status: pkgType === "trial" ? "trial" : "active",
    });

    await db.insert(packages).values({
      studentId: student.id,
      type: pkgType,
      total: pkgTotal,
      used: 0,
      status: "active",
    });

    setDialogData(ctx, "studentId", student.id);
    nextStep(ctx);
    await ctx.answerCallbackQuery({ text: "✅ Создан" });
    await ctx.editMessageText(
      `✅ Ученик добавлен!\n\n` +
        `👤 ${name} (${lang}, ${level})\n` +
        `📦 ${PACKAGE_TYPE_LABEL[pkgType]} — ${pkgTotal} уроков\n\n` +
        `Отправьте возраст ученика (или '-' чтобы пропустить):`,
      { reply_markup: new InlineKeyboard().text("⏭ Пропустить", "skip_extra") },
    );
  } catch (err) {
    console.error("Error creating student:", err);
    await ctx.answerCallbackQuery({ text: "Ошибка" });
    await ctx.reply(ru.error);
  }
}

const EXTRA_FIELDS = [
  { step: 6, key: "age", label: "Отправьте возраст ученика", prompt: "Отправьте возраст ученика (или '-' чтобы пропустить):" },
  { step: 7, key: "country", label: "Отправьте страну ученика", prompt: "🌍 Отправьте страну (или '-' чтобы пропустить):" },
  { step: 8, key: "goal", label: "Отправьте цель ученика", prompt: "🎯 Отправьте цель обучения (или '-' чтобы пропустить):" },
  { step: 9, key: "source", label: "Отправьте источник", prompt: "📌 Откуда ученик узнал о вас? (или '-' чтобы пропустить):" },
  { step: 10, key: "meetingLink", label: "Отправьте ссылку на занятия", prompt: "🔗 Отправьте постоянную ссылку на занятия (или '-' чтобы пропустить):" },
];

async function handleExtraFieldInput(ctx: BotContext, text: string): Promise<void> {
  const step = ctx.session.step;
  const field = EXTRA_FIELDS.find((f) => f.step === step);
  if (!field) return;

  const value = text.trim();
  if (value !== "-") {
    if (field.key === "age") {
      const age = parseInt(value, 10);
      if (isNaN(age) || age < 3 || age > 120) {
        await ctx.reply("❌ Возраст должен быть числом от 3 до 120:");
        return;
      }
      setDialogData(ctx, field.key, age);
    } else {
      setDialogData(ctx, field.key, value);
    }
  }
  await advanceExtraField(ctx);
}

async function advanceExtraField(ctx: BotContext): Promise<void> {
  const step = ctx.session.step;
  const currentIdx = EXTRA_FIELDS.findIndex((f) => f.step === step);
  const nextField = EXTRA_FIELDS[currentIdx + 1];

  if (nextField) {
    nextStep(ctx);
    await ctx.editMessageText(nextField.prompt, {
      reply_markup: new InlineKeyboard().text("⏭ Пропустить", "skip_extra"),
    });
  } else {
    await saveExtraFields(ctx);
  }
}

async function saveExtraFields(ctx: BotContext): Promise<void> {
  const studentId = getDialogData<string>(ctx, "studentId")!;
  const updates: Record<string, unknown> = {};

  for (const f of EXTRA_FIELDS) {
    const val = getDialogData<unknown>(ctx, f.key);
    if (val !== undefined && val !== null) {
      updates[f.key] = val;
    }
  }

  if (Object.keys(updates).length > 0) {
    try {
      await updateStudent(studentId, updates);
    } catch (err) {
      console.error("Error updating student extras:", err);
    }
  }

  const name = getDialogData<string>(ctx, "name")!;
  clearDialog(ctx);
  await ctx.editMessageText(
    `✅ Ученик ${name} полностью настроен!\n\n` +
    `Используйте /today для просмотра расписания.`,
  );
}

// ── Add Teacher dialog ─────────────────────────────────────────

async function handleAddTeacherText(ctx: BotContext, text: string): Promise<void> {
  if (ctx.session.step === 0) {
    const name = text.trim();
    if (name.length < 2 || name.length > 100) {
      await ctx.reply("❌ Имя должно быть от 2 до 100 символов. Попробуйте снова:");
      return;
    }
    setDialogData(ctx, "name", name);
    nextStep(ctx);
    await ctx.reply(
      `👤 Имя: ${name}\n\nОтправьте Telegram ID учителя (число).\nУзнать ID: @userinfobot`,
    );
  } else if (ctx.session.step === 1) {
    const tgIdStr = text.trim();
    if (!/^\d{5,12}$/.test(tgIdStr)) {
      await ctx.reply("❌ Telegram ID должен быть числом (5-12 цифр). Попробуйте снова:");
      return;
    }
    const tgId = BigInt(tgIdStr);
    const existing = await getUserByTelegramId(tgId);
    if (existing) {
      await ctx.reply("❌ Пользователь с таким Telegram ID уже существует в системе.");
      clearDialog(ctx);
      return;
    }
    setDialogData(ctx, "telegramId", tgIdStr);
    nextStep(ctx);
    const name = getDialogData<string>(ctx, "name");
    await ctx.reply(
      `Проверьте данные учителя:\n\n` +
        `👤 Имя: ${name}\n` +
        `🆔 Telegram ID: ${tgIdStr}\n\n` +
        `Всё верно?`,
      { reply_markup: confirmKeyboard() },
    );
  }
}

async function handleAddTeacherConfirm(ctx: BotContext): Promise<void> {
  const name = getDialogData<string>(ctx, "name")!;
  const tgIdStr = getDialogData<string>(ctx, "telegramId")!;
  const tgId = BigInt(tgIdStr);

  try {
    await createUser({
      telegramId: tgId,
      role: "teacher",
      name,
    });
    clearDialog(ctx);
    await ctx.answerCallbackQuery({ text: "✅ Создан" });
    await ctx.editMessageText(
      `✅ Учитель добавлен!\n\n` +
        `👤 ${name}\n` +
        `🆔 Telegram ID: ${tgIdStr}\n\n` +
        `Учитель должен написать боту /start для активации.`,
    );
  } catch (err) {
    console.error("Error creating teacher:", err);
    await ctx.answerCallbackQuery({ text: "Ошибка" });
    await ctx.reply(ru.error);
  }
}

// ── Add Lesson dialog ──────────────────────────────────────────

function parseDate(input: string, timezone: string): string | null {
  const lower = input.trim().toLowerCase();
  const now = new Date();

  if (lower === "сегодня" || lower === "today") {
    return formatInTimeZone(now, timezone, "yyyy-MM-dd");
  }
  if (lower === "завтра" || lower === "tomorrow") {
    const tomorrow = new Date(now);
    tomorrow.setDate(now.getDate() + 1);
    return formatInTimeZone(tomorrow, timezone, "yyyy-MM-dd");
  }

  const m = lower.match(/^(\d{1,2})\.(\d{1,2})\.?(\d{4})?$/);
  if (!m) return null;
  const day = m[1].padStart(2, "0");
  const month = m[2].padStart(2, "0");
  const year = m[3] || String(now.getFullYear());
  return `${year}-${month}-${day}`;
}

function parseTime(input: string): string | null {
  const m = input.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

async function handleAddLessonText(ctx: BotContext, text: string): Promise<void> {
  const user = getUser(ctx);

  if (ctx.session.step === 1) {
    const date = parseDate(text, user.timezone);
    if (!date) {
      await ctx.reply("❌ Неверный формат даты. Пример: 25.07.2026 или сегодня/завтра:");
      return;
    }
    setDialogData(ctx, "date", date);
    nextStep(ctx);
    await ctx.reply(`📅 Дата: ${date}\n\nОтправьте время урока (ЧЧ:ММ, например 14:30):`);
  } else if (ctx.session.step === 2) {
    const time = parseTime(text);
    if (!time) {
      await ctx.reply("❌ Неверный формат времени. Пример: 14:30");
      return;
    }
    setDialogData(ctx, "time", time);
    nextStep(ctx);
    await ctx.reply(`🕐 Время: ${time}\n\nВыберите длительность урока:`, {
      reply_markup: durationKeyboard(),
    });
  }
}

async function handleAddLessonConfirm(ctx: BotContext): Promise<void> {
  const user = getUser(ctx);
  const studentId = getDialogData<string>(ctx, "studentId")!;
  const date = getDialogData<string>(ctx, "date")!;
  const time = getDialogData<string>(ctx, "time")!;
  const duration = getDialogData<number>(ctx, "duration")!;
  const namesMap = getDialogData<Record<string, string>>(ctx, "studentNames") ?? {};
  const sName = namesMap[studentId] ?? "Ученик";

  try {
    const overlap = await checkOverlapping(user.id, date, time, duration);
    if (overlap) {
      clearDialog(ctx);
      await ctx.answerCallbackQuery({ text: "Конфликт!" });
      await ctx.editMessageText(
        `❌ Урок пересекается с существующим!\n` +
          `Существующий: ${overlap.date} в ${overlap.time} (${overlap.duration} мин)`,
      );
      return;
    }

    const pkg = await getActivePackage(studentId);
    const remaining = pkg ? pkg.total - pkg.used : 0;

    if (!pkg || remaining <= 0) {
      setDialogData(ctx, "noPackage", true);
      await ctx.answerCallbackQuery({ text: "Нет уроков" });
      await ctx.editMessageText(
        `⚠️ У ученика ${sName} нет доступных уроков в пакете!\n\n` +
          `Добавьте пакет через /add_package или проведите урок в долг:`,
        { reply_markup: new InlineKeyboard()
          .text("✅ В долг (без пакета)", "ls_debt_confirm").row()
          .text("❌ Отмена", "cancel") },
      );
      return;
    }

    const lesson = await createLesson({
      studentId,
      teacherId: user.id,
      packageId: pkg.id,
      date,
      time,
      duration,
      status: "scheduled",
    });

    clearDialog(ctx);
    await ctx.answerCallbackQuery({ text: "✅ Создан" });
    await ctx.editMessageText(
      `✅ Урок запланирован!\n\n` +
        `👤 ${sName}\n` +
        `📅 ${date} в ${fmtTime(time)}\n` +
        `⏱ ${duration} мин\n` +
        `📦 Осталось уроков: ${remaining - 1}`,
    );
  } catch (err) {
    console.error("Error creating lesson:", err);
    await ctx.answerCallbackQuery({ text: "Ошибка" });
    await ctx.reply(ru.error);
  }
}

async function handleLessonStatus(
  ctx: BotContext,
  lessonId: string,
  status: "completed" | "cancelled" | "no_show",
): Promise<void> {
  try {
    const lesson = await getLessonById(lessonId);
    if (!lesson) {
      await ctx.answerCallbackQuery({ text: "Урок не найден" });
      return;
    }

    if (lesson.status === status) {
      await ctx.answerCallbackQuery({ text: "Уже установлен" });
      return;
    }

    await updateLessonStatus(lessonId, status, "teacher");

    if (lesson.packageId) {
      if (lesson.status === "scheduled") {
        if (status === "completed" || status === "no_show") {
          await incrementPackageUsed(lesson.packageId);
        }
        // cancelled from scheduled: no change (wasn't counted yet)
      } else if (lesson.status === "completed" && status === "cancelled") {
        // was completed (counted), now cancelled → return to package
        await decrementPackageUsed(lesson.packageId);
      } else if (lesson.status === "no_show" && status === "cancelled") {
        // was no_show (counted), now cancelled → return to package
        await decrementPackageUsed(lesson.packageId);
      }
      // no_show → completed: already counted, no change
      // completed → no_show: already counted, no change
    }

    const labels: Record<string, string> = {
      completed: "✅ Проведён",
      cancelled: "❌ Отменён",
      no_show: "🚫 Не пришёл",
    };
    await ctx.answerCallbackQuery({ text: labels[status] });
    try {
      await ctx.editMessageText(`Урок обновлён: ${labels[status]}`);
    } catch {
      await ctx.reply(`Урок обновлён: ${labels[status]}`);
    }
  } catch (err) {
    console.error("Error updating lesson status:", err);
    await ctx.answerCallbackQuery({ text: "Ошибка" });
  }
}

// ── Add Package dialog ─────────────────────────────────────────

async function handleAddPackageText(ctx: BotContext, text: string): Promise<void> {
  if (ctx.session.step === 2) {
    const priceStr = text.trim().replace(",", ".").replace("€", "").replace("EUR", "").trim();
    const price = parseFloat(priceStr);
    if (isNaN(price) || price < 0) {
      await ctx.reply("❌ Неверная цена. Пример: 120 или 0 для trial:");
      return;
    }
    setDialogData(ctx, "price", price);
    nextStep(ctx);

    const studentId = getDialogData<string>(ctx, "studentId")!;
    const pkgType = getDialogData<string>(ctx, "packageType")!;
    const pkgTotal = getDialogData<number>(ctx, "packageTotal")!;
    const namesMap = getDialogData<Record<string, string>>(ctx, "studentNames") ?? {};
    const sName = namesMap[studentId] ?? "Ученик";

    await ctx.reply(
      `Проверьте данные пакета:\n\n` +
        `👤 Ученик: ${sName}\n` +
        `📦 ${PACKAGE_TYPE_LABEL[pkgType as keyof typeof PACKAGE_TYPE_LABEL]} — ${pkgTotal} уроков\n` +
        `💰 Цена: ${price === 0 ? "Бесплатно (trial)" : `${price} EUR`}\n\n` +
        `Всё верно?`,
      { reply_markup: confirmKeyboard() },
    );
  }
}

async function handleAddPackageConfirm(ctx: BotContext): Promise<void> {
  const studentId = getDialogData<string>(ctx, "studentId")!;
  const pkgType = getDialogData<string>(ctx, "packageType") as "single" | "pack8" | "pack20" | "kids" | "trial";
  const pkgTotal = getDialogData<number>(ctx, "packageTotal")!;
  const price = getDialogData<number>(ctx, "price")!;
  const namesMap = getDialogData<Record<string, string>>(ctx, "studentNames") ?? {};
  const sName = namesMap[studentId] ?? "Ученик";

  try {
    const user = getUser(ctx);
    const pkg = await db.insert(packages).values({
      studentId,
      type: pkgType,
      total: pkgTotal,
      used: 0,
      price: price.toString(),
      currency: "EUR",
      status: "active",
      purchasedAt: new Date().toISOString().split("T")[0],
    }).returning();

    if (price > 0) {
      await createPayment({
        studentId,
        teacherId: user.id,
        packageId: pkg[0].id,
        amount: price.toString(),
        currency: "EUR",
        method: "transfer",
        paidAt: new Date().toISOString().split("T")[0],
        month: new Date().toISOString().slice(0, 7),
      });
    }

    clearDialog(ctx);
    await ctx.answerCallbackQuery({ text: "✅ Добавлен" });
    await ctx.editMessageText(
      `✅ Пакет добавлен!\n\n` +
        `👤 ${sName}\n` +
        `📦 ${PACKAGE_TYPE_LABEL[pkgType]} — ${pkgTotal} уроков\n` +
        `💰 ${price === 0 ? "Бесплатно" : `${price} EUR (записано в оплаты)`}`,
    );
  } catch (err) {
    console.error("Error creating package:", err);
    await ctx.answerCallbackQuery({ text: "Ошибка" });
    await ctx.reply(ru.error);
  }
}

// ── Add Payment dialog ─────────────────────────────────────────

async function handleAddPaymentText(ctx: BotContext, text: string): Promise<void> {
  if (ctx.session.step === 1) {
    const amountStr = text.trim().replace(",", ".").replace("€", "").replace("EUR", "").trim();
    const amount = parseFloat(amountStr);
    if (isNaN(amount) || amount <= 0) {
      await ctx.reply("❌ Неверная сумма. Пример: 120");
      return;
    }
    setDialogData(ctx, "amount", amount);
    nextStep(ctx);
    await ctx.reply("Выберите способ оплаты:", {
      reply_markup: paymentMethodKeyboard(),
    });
  }
}

async function handleAddPaymentConfirm(ctx: BotContext): Promise<void> {
  const user = getUser(ctx);
  const studentId = getDialogData<string>(ctx, "studentId")!;
  const amount = getDialogData<number>(ctx, "amount")!;
  const method = getDialogData<string>(ctx, "method") as "card" | "transfer" | "cash" | "online";
  const namesMap = getDialogData<Record<string, string>>(ctx, "studentNames") ?? {};
  const sName = namesMap[studentId] ?? "Ученик";

  try {
    await createPayment({
      studentId,
      teacherId: user.id,
      amount: amount.toString(),
      currency: "EUR",
      method,
      paidAt: new Date().toISOString().split("T")[0],
      month: new Date().toISOString().slice(0, 7),
    });

    clearDialog(ctx);
    await ctx.answerCallbackQuery({ text: "✅ Записан" });
    await ctx.editMessageText(
      `✅ Оплата записана!\n\n` +
        `👤 ${sName}\n` +
        `💰 ${amount} EUR\n` +
        `📅 ${new Date().toISOString().split("T")[0]}`,
    );
  } catch (err) {
    console.error("Error creating payment:", err);
    await ctx.answerCallbackQuery({ text: "Ошибка" });
    await ctx.reply(ru.error);
  }
}

// ── Schedule Slot dialog ────────────────────────────────────────

async function handleAddScheduleSlotText(ctx: BotContext, text: string): Promise<void> {
  if (ctx.session.step === 2) {
    const time = parseTime(text);
    if (!time) {
      await ctx.reply("❌ Неверный формат времени. Пример: 17:00");
      return;
    }
    setDialogData(ctx, "time", time);
    nextStep(ctx);
    await ctx.reply("⏱ Выберите длительность:", {
      reply_markup: durationKeyboard(),
    });
  }
}

// ── Start dialog helpers ───────────────────────────────────────

export async function startAddStudentDialog(ctx: BotContext): Promise<void> {
  const user = getUser(ctx);
  if (!isTeacherOrAdmin(user)) {
    await ctx.reply("⛔ Недостаточно прав.");
    return;
  }
  startDialog(ctx, "add_student");
  await ctx.reply(
    "➕ Добавление ученика\n\nШаг 1/4: Отправьте имя ученика:",
    { reply_markup: cancelKeyboard() },
  );
}

export async function startAddTeacherDialog(ctx: BotContext): Promise<void> {
  const user = getUser(ctx);
  if (!isAdmin(user)) {
    await ctx.reply("⛔ Только для администратора.");
    return;
  }
  startDialog(ctx, "add_teacher");
  await ctx.reply(
    "➕ Добавление учителя\n\nШаг 1/2: Отправьте имя учителя:",
    { reply_markup: cancelKeyboard() },
  );
}

export async function startTimezoneDialog(ctx: BotContext): Promise<void> {
  const user = getUser(ctx);
  await ctx.reply(
    `🕐 Ваш текущий часовой пояс: ${user.timezone}\n\nВыберите из списка:`,
    { reply_markup: timezoneKeyboard() },
  );
}

export async function startAddLessonDialog(ctx: BotContext): Promise<void> {
  const user = getUser(ctx);
  if (!isTeacherOrAdmin(user)) {
    await ctx.reply("⛔ Недостаточно прав.");
    return;
  }

  const studentsList = await getStudentsByTeacher(user.id);
  if (studentsList.length === 0) {
    await ctx.reply("📝 У вас нет учеников. Сначала добавьте ученика кнопкой ➕ Ученика.");
    return;
  }

  const namesMap: Record<string, string> = {};
  for (const s of studentsList) {
    namesMap[s.id] = s.name;
  }

  startDialog(ctx, "add_lesson");
  setDialogData(ctx, "studentNames", namesMap);

  const kb = studentPickerKeyboard(
    studentsList.map((s) => ({ id: s.id, name: s.name })),
  );
  await ctx.reply("📝 Добавление урока\n\nШаг 1/4: Выберите ученика:", {
    reply_markup: kb,
  });
}

export async function startAddPackageDialog(ctx: BotContext): Promise<void> {
  const user = getUser(ctx);
  if (!isTeacherOrAdmin(user)) {
    await ctx.reply("⛔ Недостаточно прав.");
    return;
  }

  const studentsList = await getStudentsByTeacher(user.id);
  if (studentsList.length === 0) {
    await ctx.reply("📝 У вас нет учеников. Сначала добавьте ученика кнопкой ➕ Ученика.");
    return;
  }

  const namesMap: Record<string, string> = {};
  for (const s of studentsList) {
    namesMap[s.id] = s.name;
  }

  startDialog(ctx, "add_package");
  setDialogData(ctx, "studentNames", namesMap);

  const kb = studentPickerKeyboard(
    studentsList.map((s) => ({ id: s.id, name: s.name })),
    "sp",
  );
  await ctx.reply("📦 Добавление пакета\n\nШаг 1/3: Выберите ученика:", {
    reply_markup: kb,
  });
}

export async function startAddPaymentDialog(ctx: BotContext): Promise<void> {
  const user = getUser(ctx);
  if (!isTeacherOrAdmin(user)) {
    await ctx.reply("⛔ Недостаточно прав.");
    return;
  }

  const studentsList = await getStudentsByTeacher(user.id);
  if (studentsList.length === 0) {
    await ctx.reply("📝 У вас нет учеников. Сначала добавьте ученика кнопкой ➕ Ученика.");
    return;
  }

  const namesMap: Record<string, string> = {};
  for (const s of studentsList) {
    namesMap[s.id] = s.name;
  }

  startDialog(ctx, "add_payment");
  setDialogData(ctx, "studentNames", namesMap);

  const kb = paymentStudentPickerKeyboard(
    studentsList.map((s) => ({ id: s.id, name: s.name })),
  );
  await ctx.reply("💰 Добавление оплаты\n\nШаг 1/3: Выберите ученика:", {
    reply_markup: kb,
  });
}

export async function startScheduleDialog(ctx: BotContext): Promise<void> {
  const user = getUser(ctx);
  if (!isTeacherOrAdmin(user)) {
    await ctx.reply("⛔ Недостаточно прав.");
    return;
  }

  const slots = await getScheduleByTeacher(user.id);
  const dayLabels = ["", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

  if (slots.length === 0) {
    await ctx.reply(
      "📅 Расписание\n\nРегулярных слотов пока нет.\n\nНажмите кнопку ниже, чтобы добавить:",
      {
        reply_markup: new InlineKeyboard().text("➕ Добавить слот", "add_slot"),
      },
    );
    return;
  }

  const lines = slots.map(
    (s) => `  ${dayLabels[s.weekday]} ${fmtTime(s.time)} — ${s.student.name} (${s.duration} мин)`,
  );
  const msg = `📅 Регулярное расписание:\n\n${lines.join("\n")}`;

  const kb = scheduleSlotKeyboard(
    slots.map((s) => ({
      id: s.id,
      weekday: s.weekday,
      time: fmtTime(s.time),
      studentName: s.student.name,
    })),
  );
  await ctx.reply(msg, { reply_markup: kb });
}

// ── Reschedule Lesson dialog ────────────────────────────────────

async function handleRescheduleText(ctx: BotContext, text: string): Promise<void> {
  const user = getUser(ctx);

  if (ctx.session.step === 0) {
    const date = parseDate(text, user.timezone);
    if (!date) {
      await ctx.reply("❌ Неверный формат даты. Пример: 25.07.2026 или сегодня/завтра:");
      return;
    }
    setDialogData(ctx, "newDate", date);
    nextStep(ctx);
    await ctx.reply("🕐 Отправьте новое время (ЧЧ:ММ, например 17:00):", {
      reply_markup: cancelKeyboard(),
    });
    return;
  }

  if (ctx.session.step === 1) {
    const time = parseTime(text);
    if (!time) {
      await ctx.reply("❌ Неверный формат времени. Пример: 17:00");
      return;
    }

    const lessonId = getDialogData<string>(ctx, "lessonId")!;
    const newDate = getDialogData<string>(ctx, "newDate")!;

    try {
      const lesson = await getLessonWithStudent(lessonId);
      if (!lesson) {
        await ctx.reply("❌ Урок не найден.");
        clearDialog(ctx);
        return;
      }

      const overlap = await checkOverlapping(user.id, newDate, time, lesson.duration);
      if (overlap && overlap.id !== lessonId) {
        await ctx.reply(
          `⚠️ На ${newDate} в ${time} уже есть урок: ${overlap.studentId}.\n\nВыберите другое время:`,
          { reply_markup: cancelKeyboard() },
        );
        return;
      }

      await updateLessonStatus(lessonId, "rescheduled", "teacher");
      await updateLessonDateTime(lessonId, newDate, time);

      clearDialog(ctx);
      await ctx.reply(
        `✅ Урок перенесён!\n\n` +
        `👤 ${lesson.student.name}\n` +
        `📅 ${newDate} в ${fmtTime(time)}\n` +
        `⏱ ${lesson.duration} мин`,
      );
    } catch (err) {
      console.error("Error rescheduling lesson:", err);
      await ctx.reply(ru.error);
      clearDialog(ctx);
    }
  }
}

// ── Add Progress dialog ─────────────────────────────────────────

async function handleAddProgressText(ctx: BotContext, text: string): Promise<void> {
  if (ctx.session.step === 0) {
    const language = text.trim().toLowerCase();
    if (language.length < 2 || language.length > 10) {
      await ctx.reply("❌ Введите язык (2-10 символов, например: es, it, de):");
      return;
    }
    setDialogData(ctx, "language", language);
    nextStep(ctx);
    await ctx.reply("📚 Отправьте название модуля:", {
      reply_markup: cancelKeyboard(),
    });
    return;
  }

  if (ctx.session.step === 1) {
    const module = text.trim();
    if (module.length < 2 || module.length > 200) {
      await ctx.reply("❌ Название модуля слишком короткое или длинное (2-200 символов):");
      return;
    }
    setDialogData(ctx, "module", module);
    nextStep(ctx);
    await ctx.reply("📝 Отправьте тему (или '-' чтобы пропустить):", {
      reply_markup: cancelKeyboard(),
    });
    return;
  }

  if (ctx.session.step === 2) {
    const topic = text.trim();
    setDialogData(ctx, "topic", topic === "-" ? null : topic);
    nextStep(ctx);
    await ctx.reply("🎯 Выберите уровень:", {
      reply_markup: levelKeyboard(),
    });
    return;
  }

  if (ctx.session.step === 3) {
    const level = ctx.match?.[0] as string | undefined;
    // This step is handled by callback, but if text arrives, prompt again
    await ctx.reply("🎯 Выберите уровень (кнопкой ниже):", {
      reply_markup: levelKeyboard(),
    });
    return;
  }
}

// ── Set Morning Time dialog ─────────────────────────────────────

async function handleSetMorningTimeText(ctx: BotContext, text: string): Promise<void> {
  const time = parseTime(text);
  if (!time) {
    await ctx.reply("❌ Неверный формат времени. Пример: 07:30");
    return;
  }

  const user = getUser(ctx);
  try {
    await updateNotificationSettings(user.id, { morningSummaryTime: time });
    clearDialog(ctx);
    await ctx.reply(`✅ Время утренней сводки: ${time}`);
  } catch (err) {
    console.error("Error setting morning time:", err);
    await ctx.reply(ru.error);
    clearDialog(ctx);
  }
}

// ── Broadcast dialog ────────────────────────────────────────────

async function handleBroadcastText(ctx: BotContext, text: string): Promise<void> {
  const message = text.trim();
  if (message.length < 1 || message.length > 4000) {
    await ctx.reply("❌ Текст должен быть от 1 до 4000 символов:");
    return;
  }

  const target = getDialogData<string>(ctx, "broadcastTarget") ?? "teachers";
  const teachers = await getAllTeachers();
  const recipients = target === "active_teachers"
    ? teachers.filter((t) => t.isActive)
    : teachers;

  let sent = 0;
  let failed = 0;

  const msg = `📢 ${message}`;

  for (const teacher of recipients) {
    try {
      await ctx.api.sendMessage(teacher.telegramId.toString(), msg);
      sent++;
    } catch {
      failed++;
    }
  }

  clearDialog(ctx);
  await ctx.reply(
    `✅ Рассылка завершена!\n\n` +
    `📤 Отправлено: ${sent}\n` +
    `❌ Ошибок: ${failed}\n` +
    `👥 Всего получателей: ${recipients.length}`,
  );
}

// ── Edit Student dialog ─────────────────────────────────────────

async function handleEditStudentText(ctx: BotContext, text: string): Promise<void> {
  if (ctx.session.step !== 1) return;

  const field = getDialogData<string>(ctx, "editField");
  if (!field) return;

  const studentId = getDialogData<string>(ctx, "studentId")!;
  const value = text.trim();
  const updates: Record<string, string | null> = {};

  if (value === "-") {
    updates[field] = null;
  } else if (field === "name") {
    if (value.length < 2 || value.length > 100) {
      await ctx.reply("❌ Имя должно быть от 2 до 100 символов:");
      return;
    }
    updates[field] = value;
  } else if (field === "phone") {
    updates[field] = value;
  } else if (field === "goal") {
    updates[field] = value;
  } else if (field === "notes") {
    updates[field] = value;
  } else if (field === "country") {
    updates[field] = value;
  } else {
    return;
  }

  try {
    await updateStudent(studentId, updates);
    clearDialog(ctx);
    const fieldLabels: Record<string, string> = {
      name: "Имя", phone: "Телефон", goal: "Цель",
      notes: "Заметки", country: "Страна",
    };
    const label = fieldLabels[field] ?? field;
    const display = value === "-" ? "очищено" : value;
    await ctx.reply(`✅ ${label}: ${display}`);
  } catch (err) {
    console.error("Error editing student:", err);
    await ctx.reply(ru.error);
    clearDialog(ctx);
  }
}

// ── Add Holiday dialog ──────────────────────────────────────────

async function handleAddHolidayText(ctx: BotContext, text: string): Promise<void> {
  const user = getUser(ctx);

  if (ctx.session.step === 0) {
    const date = parseDate(text, user.timezone);
    if (!date) {
      await ctx.reply("❌ Неверный формат даты. Пример: 25.07.2026 или сегодня/завтра:");
      return;
    }
    setDialogData(ctx, "startDate", date);
    nextStep(ctx);
    await ctx.reply("📅 Конечная дата (ДД.ММ.ГГГГ или сегодня/завтра):", {
      reply_markup: new InlineKeyboard().text("❌ Отмена", "cancel"),
    });
    return;
  }

  if (ctx.session.step === 1) {
    const endDate = parseDate(text, user.timezone);
    if (!endDate) {
      await ctx.reply("❌ Неверный формат даты. Пример: 25.07.2026 или сегодня/завтра:");
      return;
    }
    const startDate = getDialogData<string>(ctx, "startDate")!;
    if (endDate < startDate) {
      await ctx.reply("❌ Конечная дата не может быть раньше начальной:");
      return;
    }
    setDialogData(ctx, "endDate", endDate);
    nextStep(ctx);
    await ctx.reply("📝 Причина? (или '-' чтобы пропустить):", {
      reply_markup: new InlineKeyboard().text("⏭ Пропустить", "skip_holiday_reason"),
    });
    return;
  }

  if (ctx.session.step === 2) {
    const startDate = getDialogData<string>(ctx, "startDate")!;
    const endDate = getDialogData<string>(ctx, "endDate")!;
    const reason = text.trim() === "-" ? undefined : text.trim();
    try {
      const holiday = await createHoliday(user.id, startDate, endDate, reason);
      clearDialog(ctx);
      await ctx.reply(
        `✅ Запрос на отпуск отправлен администратору!\n\n` +
        `📅 ${startDate} → ${endDate}` +
        (reason ? `\n📝 ${reason}` : "") +
        `\n\n⏳ Статус: ожидает подтверждения`,
      );
      await notifyAdminsHolidayRequest(ctx, user.name, holiday.id, startDate, endDate, reason);
    } catch (err) {
      console.error("Error creating holiday:", err);
      await ctx.reply(ru.error);
      clearDialog(ctx);
    }
  }
}

async function notifyAdminsHolidayRequest(
  ctx: BotContext,
  teacherName: string,
  holidayId: string,
  startDate: string,
  endDate: string,
  reason?: string,
): Promise<void> {
  try {
    const admins = await getAdmins();
    const text =
      `🏖 Запрос на отпуск\n\n` +
      `👩‍🏫 ${teacherName}\n` +
      `📅 ${startDate} → ${endDate}` +
      (reason ? `\n📝 ${reason}` : "") +
      `\n\nПодтвердите:`;
    const kb = new InlineKeyboard()
      .text("✅ Одобрить", `hl_approve_${holidayId}`)
      .text("❌ Отклонить", `hl_reject_${holidayId}`);

    for (const admin of admins) {
      try {
        await ctx.api.sendMessage(admin.telegramId.toString(), text, { reply_markup: kb });
      } catch (err) {
        console.error(`Failed to notify admin ${admin.id}:`, err);
      }
    }
  } catch (err) {
    console.error("Error notifying admins about holiday:", err);
  }
}
