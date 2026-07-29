import { InlineKeyboard, Keyboard } from "grammy";

export function mainMenuKeyboard(): Keyboard {
  return new Keyboard()
    .text("📅 Сегодня")
    .text("🗓 Неделя")
    .row()
    .text("👥 Ученики")
    .text("📊 Статистика")
    .row()
    .text("➕ Добавить")
    .text("⚙️ Ещё")
    .resized();
}

export function addSubmenuKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("👤 Ученика", "add_student")
    .text("📝 Урок", "add_lesson").row()
    .text("📦 Пакет", "add_package")
    .text("💰 Оплату", "add_payment").row()
    .text("📅 Слот расписания", "add_slot_menu").row()
    .text("↩️ Назад", "back_more");
}

export function moreSubmenuKeyboard(isAdmin: boolean): InlineKeyboard {
  const kb = new InlineKeyboard()
    .text("📅 Расписание", "open_schedule")
    .text("🌐 Часовой пояс", "open_timezone").row()
    .text("📈 Прогресс", "open_progress")
    .text("🔔 Уведомления", "open_notif_settings").row()
    .text("🏖 Отпуск", "open_holidays")
    .text("❓ Помощь", "open_help").row()
    .text("🚫 Отмена диалога", "cancel");
  if (isAdmin) {
    kb.row()
      .text("🔐 Админ-панель", "admin_panel");
  }
  kb.row().text("↩️ Назад", "back_add");
  return kb;
}

export function notificationSettingsKeyboard(
  morningEnabled: boolean,
  lessonCheckEnabled: boolean,
  packageAlertsEnabled: boolean,
): InlineKeyboard {
  return new InlineKeyboard()
    .text(morningEnabled ? "✅ Утренняя сводка" : "🚫 Утренняя сводка", "toggle_morning").row()
    .text(lessonCheckEnabled ? "✅ Проверка уроков" : "🚫 Проверка уроков", "toggle_lesson_check").row()
    .text(packageAlertsEnabled ? "✅ Алерты пакетов" : "🚫 Алерты пакетов", "toggle_package_alerts").row()
    .text("🕐 Время сводки", "set_morning_time").row()
    .text("↩️ Назад", "back_more");
}

export function adminPanelKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("👩‍🏫 Учителя", "admin_teachers")
    .text("➕ Добавить учителя", "admin_add_teacher").row()
    .text("📋 Все ученики", "admin_all_students")
    .text("📊 Статистика", "admin_all_stats").row()
    .text("📢 Рассылка", "admin_broadcast")
    .text("↩️ Назад", "back_more");
}

export function teacherDetailKeyboard(teacherId: string, isActive: boolean): InlineKeyboard {
  const kb = new InlineKeyboard()
    .text("👥 Ученики", `td_students_${teacherId}`).row()
    .text("📊 Статистика", `td_stats_${teacherId}`).row();
  if (isActive) {
    kb.text("🚫 Деактивировать", `td_deactivate_${teacherId}`).row();
  } else {
    kb.text("✅ Активировать", `td_activate_${teacherId}`).row();
  }
  kb.text("↩️ К учителям", "admin_teachers");
  return kb;
}

export function studentDetailKeyboard(studentId: string, status?: string): InlineKeyboard {
  const kb = new InlineKeyboard();
  if (status === "active") {
    kb.text("⏸ Пауза", `sd_pause_${studentId}`)
      .text("🎓 Выпуск", `sd_graduate_${studentId}`).row();
  } else if (status === "paused") {
    kb.text("✅ Активировать", `sd_activate_${studentId}`)
      .text("🎓 Выпуск", `sd_graduate_${studentId}`).row();
  } else if (status === "trial") {
    kb.text("✅ Активировать", `sd_activate_${studentId}`).row();
  } else if (status === "graduated") {
    kb.text("✅ Возврат", `sd_activate_${studentId}`).row();
  }
  kb.text("📝 Редактировать", `sd_edit_${studentId}`).row()
    .text("🗑 Удалить", `sd_delete_${studentId}`).row()
    .text("↩️ К ученикам", "admin_all_students");
  return kb;
}

export function timezoneKeyboard(): InlineKeyboard {
  const kb = new InlineKeyboard();
  const zones = [
    { label: "🇩🇪 Berlin (CET)", value: "Europe/Berlin" },
    { label: "🇺🇦 Kyiv (EET)", value: "Europe/Kyiv" },
    { label: "🇬🇧 London (GMT)", value: "Europe/London" },
    { label: "🇵🇱 Warsaw (CET)", value: "Europe/Warsaw" },
    { label: "🇪🇸 Madrid (CET)", value: "Europe/Madrid" },
    { label: "🇮🇹 Rome (CET)", value: "Europe/Rome" },
    { label: "🇵🇹 Lisbon (WET)", value: "Europe/Lisbon" },
    { label: "🇬🇷 Athens (EET)", value: "Europe/Athens" },
    { label: "🇺🇸 New York (EST)", value: "America/New_York" },
    { label: "🇺🇸 Los Angeles (PST)", value: "America/Los_Angeles" },
    { label: "🇦🇪 Dubai (GST)", value: "Asia/Dubai" },
    { label: "🇯🇵 Tokyo (JST)", value: "Asia/Tokyo" },
    { label: "🌐 UTC", value: "UTC" },
  ];
  for (const z of zones) {
    kb.text(z.label, `tz_${z.value}`).row();
  }
  return kb;
}

export function languageKeyboard(): InlineKeyboard {
  const kb = new InlineKeyboard();
  const langs = [
    { label: "🇬🇧 English", value: "en" },
    { label: "🇩🇪 Deutsch", value: "de" },
    { label: "🇪🇸 Español", value: "es" },
    { label: "🇫🇷 Français", value: "fr" },
    { label: "🇮🇹 Italiano", value: "it" },
    { label: "🇵🇹 Português", value: "pt" },
    { label: "🇷🇺 Русский", value: "ru" },
    { label: "🇺🇦 Українська", value: "uk" },
  ];
  for (let i = 0; i < langs.length; i += 2) {
    kb.text(langs[i].label, `lang_${langs[i].value}`);
    if (i + 1 < langs.length) {
      kb.text(langs[i + 1].label, `lang_${langs[i + 1].value}`);
    }
    kb.row();
  }
  return kb;
}

export function levelKeyboard(): InlineKeyboard {
  const kb = new InlineKeyboard();
  const levels = ["A1", "A2", "B1", "B2", "C1", "C2"];
  for (let i = 0; i < levels.length; i += 3) {
    kb.text(levels[i], `lvl_${levels[i]}`);
    if (i + 1 < levels.length) kb.text(levels[i + 1], `lvl_${levels[i + 1]}`);
    if (i + 2 < levels.length) kb.text(levels[i + 2], `lvl_${levels[i + 2]}`);
    kb.row();
  }
  return kb;
}

export function packageKeyboard(): InlineKeyboard {
  const kb = new InlineKeyboard();
  const pkgs = [
    { label: "🎫 Trial (1 урок)", value: "trial", total: 1 },
    { label: "1️⃣ Single (1 урок)", value: "single", total: 1 },
    { label: "8️⃣ Pack 8", value: "pack8", total: 8 },
    { label: "2️⃣0️⃣ Pack 20", value: "pack20", total: 20 },
    { label: "🧒 Kids", value: "kids", total: 8 },
  ];
  for (const p of pkgs) {
    kb.text(p.label, `pkg_${p.value}_${p.total}`).row();
  }
  return kb;
}

export function addPackageKeyboard(): InlineKeyboard {
  const kb = new InlineKeyboard();
  const pkgs = [
    { label: "1️⃣ Single (1 урок)", value: "single", total: 1 },
    { label: "8️⃣ Pack 8", value: "pack8", total: 8 },
    { label: "2️⃣0️⃣ Pack 20", value: "pack20", total: 20 },
    { label: "🧒 Kids (8 уроков)", value: "kids", total: 8 },
    { label: "🎫 Trial (1 урок)", value: "trial", total: 1 },
  ];
  for (const p of pkgs) {
    kb.text(p.label, `ap_${p.value}_${p.total}`).row();
  }
  return kb;
}

export function studentsListKeyboard(
  students: { id: string; name: string }[],
  page = 0,
  perPage = 8,
): InlineKeyboard {
  const kb = new InlineKeyboard();
  const start = page * perPage;
  const end = start + perPage;
  const slice = students.slice(start, end);

  for (const s of slice) {
    kb.text(s.name, `s_${s.id}`).row();
  }

  const totalPages = Math.ceil(students.length / perPage);
  if (totalPages > 1) {
    if (page > 0) kb.text("←", `pg_${page - 1}`);
    kb.text(`${page + 1}/${totalPages}`, "noop");
    if (page < totalPages - 1) kb.text("→", `pg_${page + 1}`);
  }

  return kb;
}

export function lessonStatusKeyboard(lessonId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text("✅ Проведён", `ls_done_${lessonId}`)
    .text("🚫 Не пришёл", `ls_noshow_${lessonId}`)
    .row()
    .text("❌ Отменён", `ls_cancel_${lessonId}`);
}

export function durationKeyboard(): InlineKeyboard {
  const kb = new InlineKeyboard();
  const durations = [
    { label: "30 мин", value: 30 },
    { label: "45 мин", value: 45 },
    { label: "60 мин", value: 60 },
    { label: "90 мин", value: 90 },
  ];
  for (const d of durations) {
    kb.text(d.label, `dur_${d.value}`);
  }
  return kb;
}

export function studentPickerKeyboard(
  students: { id: string; name: string }[],
  prefix = "sl",
): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const s of students) {
    kb.text(s.name, `${prefix}_${s.id}`).row();
  }
  return kb;
}

export function paymentStudentPickerKeyboard(
  students: { id: string; name: string }[],
): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const s of students) {
    kb.text(s.name, `ps_${s.id}`).row();
  }
  return kb;
}

export function confirmKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text("✅ Да", "confirm_yes").text("❌ Нет", "confirm_no");
}

export function paymentMethodKeyboard(): InlineKeyboard {
  const kb = new InlineKeyboard();
  const methods = [
    { label: "💳 Карта", value: "card" },
    { label: "🏦 Перевод", value: "transfer" },
    { label: "💵 Наличные", value: "cash" },
    { label: "🌐 Онлайн", value: "online" },
  ];
  for (const m of methods) {
    kb.text(m.label, `pm_${m.value}`);
  }
  return kb;
}

export function cancelKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text("❌ Отмена", "cancel");
}

export function weekdayKeyboard(): InlineKeyboard {
  const kb = new InlineKeyboard();
  const days = [
    { label: "Пн", value: 1 },
    { label: "Вт", value: 2 },
    { label: "Ср", value: 3 },
    { label: "Чт", value: 4 },
    { label: "Пт", value: 5 },
    { label: "Сб", value: 6 },
    { label: "Вс", value: 7 },
  ];
  for (let i = 0; i < days.length; i += 4) {
    for (let j = i; j < Math.min(i + 4, days.length); j++) {
      kb.text(days[j].label, `wd_${days[j].value}`);
    }
    kb.row();
  }
  return kb;
}

export function scheduleSlotKeyboard(
  slots: { id: string; weekday: number; time: string; studentName: string }[],
): InlineKeyboard {
  const kb = new InlineKeyboard();
  const dayLabels = ["", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
  for (const s of slots) {
    kb.text(`❌ ${dayLabels[s.weekday]} ${s.time} ${s.studentName}`, `slotdel_${s.id}`).row();
  }
  kb.text("➕ Добавить слот", "add_slot").row();
  return kb;
}
