import type { Context, SessionFlavor } from "grammy";
import type { User } from "../db/schema.js";

export interface BotSession {
  user?: User;
  dialog: string | null;
  step: number;
  data: Record<string, unknown>;
  dialogStartedAt?: number;
}

export type BotContext = Context & SessionFlavor<BotSession>;

export function initialSession(): BotSession {
  return {
    user: undefined,
    dialog: null,
    step: 0,
    data: {},
  };
}

export function getUser(ctx: { session: BotSession }): User {
  const user = ctx.session.user;
  if (!user) throw new Error("No user in session");
  return user;
}

export function startDialog(
  ctx: { session: BotSession },
  dialog: string,
): void {
  ctx.session.dialog = dialog;
  ctx.session.step = 0;
  ctx.session.data = {};
  ctx.session.dialogStartedAt = Date.now();
}

export function clearDialog(ctx: { session: BotSession }): void {
  ctx.session.dialog = null;
  ctx.session.step = 0;
  ctx.session.data = {};
  ctx.session.dialogStartedAt = undefined;
}

export function setDialogData(
  ctx: { session: BotSession },
  key: string,
  value: unknown,
): void {
  ctx.session.data[key] = value;
}

export function getDialogData<T>(
  ctx: { session: BotSession },
  key: string,
): T | undefined {
  return ctx.session.data[key] as T | undefined;
}

export function nextStep(ctx: { session: BotSession }): void {
  ctx.session.step++;
}
