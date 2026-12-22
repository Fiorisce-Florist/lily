import { NextResponse } from "next/server";
import { normalizeDokuPaymentMethod, verifyDokuSignature } from "@/lib/payments";
import { dokuNotificationSchema } from "@/lib/doku-notification";
import { applyPayment } from "@/server/orders/transitions";
import { httpError } from "@/server/http";
export async function POST(request: Request) {
  try {
    const reader = request.body?.getReader();
    let length = 0;
    const parts: Uint8Array[] = [];
    if (reader)
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > 24000) {
          await reader.cancel();
          return NextResponse.json({ error: "Body too large" }, { status: 413 });
        }
        parts.push(value);
      }
    const body = Buffer.concat(parts).toString("utf8");
    const requestId = request.headers.get("Request-Id") ?? "";
    const requestTimestamp = request.headers.get("Request-Timestamp") ?? "";
    if (
      !requestId ||
      requestId.length > 128 ||
      !Number.isFinite(Date.parse(requestTimestamp)) ||
      !verifyDokuSignature({
        body,
        clientId: request.headers.get("Client-Id") ?? "",
        requestId,
        requestTimestamp,
        requestTarget: "/api/payments/doku/notification",
        signature: request.headers.get("Signature") ?? "",
      })
    )
      return NextResponse.json({ error: "Invalid signature or metadata" }, { status: 401 });
    let raw: unknown;
    try {
      raw = JSON.parse(body);
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }
    const payload = dokuNotificationSchema.parse(raw);
    await applyPayment({
      orderNumber: payload.order.invoice_number,
      requestId,
      status: payload.transaction?.status ?? payload.order.status ?? "UNKNOWN",
      amount: payload.order.amount,
      method: normalizeDokuPaymentMethod(payload.channel?.id),
      paidAt: payload.transaction?.date ? new Date(payload.transaction.date) : undefined,
      source: "DOKU_WEBHOOK",
    });
    return NextResponse.json({ status: "OK" });
  } catch (error) {
    return httpError(error);
  }
}
