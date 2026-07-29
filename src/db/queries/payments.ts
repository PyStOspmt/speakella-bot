import { db } from "../client.js";
import { payments } from "../schema.js";
import { eq } from "drizzle-orm";
import type { Payment } from "../schema.js";

export async function createPayment(data: typeof payments.$inferInsert): Promise<Payment> {
  const result = await db.insert(payments).values(data).returning();
  return result[0];
}

export async function getPaymentsByTeacher(teacherId: string): Promise<Payment[]> {
  return db.select().from(payments).where(eq(payments.teacherId, teacherId));
}

export async function getPaymentsByStudent(studentId: string): Promise<Payment[]> {
  return db.select().from(payments).where(eq(payments.studentId, studentId));
}
