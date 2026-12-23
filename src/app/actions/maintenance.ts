"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/server/auth";
import { prisma } from "@/lib/prisma";
import { uuid } from "@/lib/contracts";
export async function retryOperationalIssue(kind: string, id: string) {
  await requireAdmin();
  uuid.parse(id);
  z.enum(["attempt", "job"]).parse(kind);
  if (kind === "attempt")
    await prisma.checkoutAttempt.updateMany({
      where: { id, status: { in: ["UNKNOWN", "NEEDS_REVIEW"] } },
      data: { nextCheckAt: new Date() },
    });
  else
    await prisma.backgroundJob.updateMany({
      where: { id, status: "FAILED", createdAt: { gt: new Date(Date.now() - 23 * 3600000) } },
      data: { status: "PENDING", attempts: 0, runAt: new Date(), lastError: null },
    });
  revalidatePath("/admin/payment-logs");
}
