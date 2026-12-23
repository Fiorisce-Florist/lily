import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getPaymentProvider } from "@/lib/payments";
import { sendOrderNotificationToAdmin } from "@/lib/mail";
import { customerSnapshotSchema, readAddressSnapshot } from "@/lib/order-snapshot";
import { applyPayment } from "@/server/orders/transitions";
import { logOperational } from "@/server/logger";

export async function claimJob() {
  const token = randomUUID();
  const rows = await prisma.$queryRaw<
    Array<{ id: string; order_id: string; kind: string; attempts: number; created_at: Date }>
  >`
    UPDATE background_jobs SET status='RUNNING', locked_until=NOW()+INTERVAL '60 seconds', lease_token=${token}, attempts=attempts+1, updated_at=NOW()
    WHERE id=(SELECT id FROM background_jobs WHERE (status='PENDING' AND run_at<=NOW()) OR (status='RUNNING' AND locked_until<NOW())
      ORDER BY run_at,id FOR UPDATE SKIP LOCKED LIMIT 1)
    RETURNING id,order_id,kind,attempts,created_at`;
  return rows[0] ? { ...rows[0], token } : null;
}
export async function processNotification(send = sendOrderNotificationToAdmin) {
  const job = await claimJob();
  if (!job) return false;
  try {
    if (job.kind !== "ORDER_NOTIFICATION") throw new Error("Unknown job kind");
    if (Date.now() - job.created_at.getTime() >= 23 * 3600000)
      throw new Error("Retry window elapsed");
    const order = await prisma.order.findUniqueOrThrow({
      where: { id: job.order_id },
      include: { items: true, address: true, user: true },
    });
    const customer = customerSnapshotSchema.parse(order.customerSnapshot);
    await send(
      {
        orderNumber: order.orderNumber,
        customerName: `${customer.firstName} ${customer.lastName}`,
        customerEmail: customer.email,
        customerPhone: customer.phone,
        totalAmount: Number(order.totalAmount),
        subtotal: Number(order.subtotal),
        shippingCost: Number(order.shippingCost),
        deliveryMethod: order.deliveryMethod,
        deliveryDate: order.deliveryDate?.toISOString().slice(0, 10) ?? "",
        deliveryTime: order.deliveryTime,
        messageCard: order.messageCard,
        includePaperBag: order.includePaperBag,
        items: order.items.map((i) => ({
          productName: i.productName,
          variantName: i.variantName,
          quantity: i.quantity,
          unitPrice: Number(i.unitPrice),
        })),
        address: readAddressSnapshot(order.addressSnapshot),
      },
      `order-notification/${order.id}`
    );
    await prisma.backgroundJob.updateMany({
      where: { id: job.id, leaseToken: job.token },
      data: { status: "DONE", lockedUntil: null, leaseToken: null, lastError: null },
    });
  } catch {
    const terminal = job.attempts >= 8 || Date.now() - job.created_at.getTime() >= 23 * 3600000;
    await prisma.backgroundJob.updateMany({
      where: { id: job.id, leaseToken: job.token },
      data: {
        status: terminal ? "FAILED" : "PENDING",
        lockedUntil: null,
        leaseToken: null,
        runAt: new Date(Date.now() + Math.min(3600, 60 * 2 ** job.attempts) * 1000),
        lastError: "Notification delivery failed. Check provider configuration.",
      },
    });
    logOperational("job_failed", { jobId: job.id, code: "NOTIFICATION_FAILED" });
  }
  return true;
}
export async function reconcileOne() {
  const rows = await prisma.$queryRaw<
    Array<{ id: string; order_id: string; created_at: Date; status: string }>
  >`
    UPDATE checkout_attempts SET next_check_at=NOW()+INTERVAL '2 minutes',updated_at=NOW()
    WHERE id=(SELECT a.id FROM checkout_attempts a JOIN orders o ON o.id=a.order_id JOIN payments p ON p.order_id=o.id
      WHERE p.status='PENDING' AND a.next_check_at<=NOW()
      ORDER BY a.next_check_at FOR UPDATE OF a SKIP LOCKED LIMIT 1)
    RETURNING id,order_id,created_at,status`;
  const attempt = rows[0];
  if (!attempt) return false;
  try {
    const order = await prisma.order.findUniqueOrThrow({ where: { id: attempt.order_id } });
    const result = await getPaymentProvider().getStatus(order.orderNumber);
    if (result)
      await applyPayment({
        ...result,
        orderNumber: order.orderNumber,
        requestId: `reconcile:${randomUUID()}`,
        source: "DOKU_RECONCILIATION",
      });
    if (Date.now() - attempt.created_at.getTime() > 24 * 3600000)
      await prisma.checkoutAttempt.updateMany({
        where: { id: attempt.id, status: { not: "FAILED" } },
        data: { status: "NEEDS_REVIEW", nextCheckAt: new Date(Date.now() + 3600000) },
      });
    else if (attempt.status === "INITIALIZING")
      await prisma.checkoutAttempt.updateMany({
        where: { id: attempt.id, status: "INITIALIZING" },
        data: { status: "UNKNOWN" },
      });
  } catch {
    logOperational("reconciliation_failed", {
      attemptId: attempt.id,
      code: "PROVIDER_UNAVAILABLE",
    });
  }
  return true;
}
export async function maintenance() {
  const started = Date.now();
  let reconciled = 0,
    notifications = 0;
  for (let i = 0; i < 20 && Date.now() - started < 20000; i++) {
    if (i % 2 === 0) {
      if (await reconcileOne()) reconciled++;
      else if (await processNotification()) notifications++;
      else break;
    } else {
      if (await processNotification()) notifications++;
      else if (await reconcileOne()) reconciled++;
      else break;
    }
  }
  const cutoff = new Date(Date.now() - 30 * 86400000);
  await prisma.$transaction([
    prisma.$executeRaw`DELETE FROM checkout_logs WHERE id IN (SELECT id FROM checkout_logs WHERE created_at<${cutoff} ORDER BY created_at LIMIT 1000)`,
    prisma.$executeRaw`DELETE FROM payment_logs WHERE id IN (SELECT id FROM payment_logs WHERE created_at<${cutoff} AND provider_request_id IS NULL ORDER BY created_at LIMIT 1000)`,
    prisma.$executeRaw`DELETE FROM background_jobs WHERE id IN (SELECT id FROM background_jobs WHERE created_at<${cutoff} AND status='DONE' ORDER BY created_at LIMIT 1000)`,
    prisma.$executeRaw`DELETE FROM rate_limit_buckets WHERE key IN (SELECT key FROM rate_limit_buckets WHERE expires_at<NOW() ORDER BY expires_at LIMIT 1000)`,
  ]);
  return { reconciled, notifications, durationMs: Date.now() - started };
}
