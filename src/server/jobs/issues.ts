import "server-only";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/server/auth";
export async function operationalIssues() {
  await requireAdmin();
  const [attempts, jobs] = await Promise.all([
    prisma.checkoutAttempt.findMany({
      where: {
        status: { in: ["UNKNOWN", "NEEDS_REVIEW"] },
        order: { payment: { status: "PENDING" } },
      },
      take: 50,
      orderBy: { createdAt: "desc" },
      select: { id: true, status: true, order: { select: { id: true, orderNumber: true } } },
    }),
    prisma.backgroundJob.findMany({
      where: { status: "FAILED" },
      take: 50,
      orderBy: { createdAt: "desc" },
      select: { id: true, kind: true, lastError: true, createdAt: true },
    }),
  ]);
  return {
    attempts,
    jobs: jobs.map((job) => ({
      ...job,
      canRetry: Date.now() - job.createdAt.getTime() < 23 * 3600000,
      createdAt: job.createdAt.toISOString(),
    })),
  };
}
