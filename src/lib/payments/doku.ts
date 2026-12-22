import "server-only";
import { z } from "zod";
import crypto from "node:crypto";

import type { CreateCheckoutInput, CreateCheckoutResult, PaymentProvider } from "./types";
import { PaymentConfigurationError } from "./types";

const CHECKOUT_TARGET = "/checkout/v1/payment";

interface DokuCheckoutResponse {
  response?: {
    payment?: {
      url?: string;
      token_id?: string;
      payment_method_types?: string[];
    };
  };
  error_messages?: string[];
  error?: {
    code?: string;
    message?: string;
    type?: string;
  };
  message?: string | string[];
}

function getDokuBaseUrl() {
  if (
    process.env.E2E_TEST_MODE === "true" &&
    process.env.NODE_ENV !== "production" &&
    process.env.DOKU_TEST_ORIGIN === "http://127.0.0.1:3099"
  )
    return process.env.DOKU_TEST_ORIGIN;
  return process.env.DOKU_IS_PRODUCTION === "true"
    ? "https://api.doku.com"
    : "https://api-sandbox.doku.com";
}

function getClientId() {
  return process.env.DOKU_CLIENT_ID ?? process.env.PAYMENT_PROVIDER_CLIENT_ID ?? "";
}

function getSecretKey() {
  return process.env.DOKU_SECRET_KEY ?? process.env.PAYMENT_PROVIDER_SECRET_KEY ?? "";
}

function getPaymentMethodTypes() {
  const configured =
    process.env.DOKU_PAYMENT_METHOD_TYPES ?? process.env.PAYMENT_PROVIDER_METHOD_TYPES ?? "";

  return configured
    .split(",")
    .map((method) => method.trim())
    .filter(Boolean);
}

function sanitizeDokuText(value: string | undefined, fallback: string) {
  const sanitized = (value ?? "")
    .replace(/[^a-zA-Z0-9 .\-/+,=_'@%:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return sanitized || fallback;
}

function toDokuTimestamp(date = new Date()) {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function createDokuDigest(body: string) {
  return crypto.createHash("sha256").update(body).digest("base64");
}

export function createDokuSignature({
  clientId,
  requestId,
  requestTimestamp,
  requestTarget,
  digest,
  secretKey,
}: {
  clientId: string;
  requestId: string;
  requestTimestamp: string;
  requestTarget: string;
  digest?: string;
  secretKey: string;
}) {
  const component = [
    `Client-Id:${clientId}`,
    `Request-Id:${requestId}`,
    `Request-Timestamp:${requestTimestamp}`,
    `Request-Target:${requestTarget}`,
    ...(digest ? [`Digest:${digest}`] : []),
  ].join("\n");

  const hmac = crypto.createHmac("sha256", secretKey).update(component).digest("base64");
  return `HMACSHA256=${hmac}`;
}

export function verifyDokuSignature({
  body,
  clientId,
  requestId,
  requestTimestamp,
  requestTarget,
  signature,
}: {
  body: string;
  clientId: string;
  requestId: string;
  requestTimestamp: string;
  requestTarget: string;
  signature: string;
}) {
  const expectedClientId = getClientId();
  const secretKey = getSecretKey();

  if (!expectedClientId || !secretKey || clientId !== expectedClientId) return false;

  const digest = createDokuDigest(body);
  const expected = createDokuSignature({
    clientId,
    requestId,
    requestTimestamp,
    requestTarget,
    digest,
    secretKey,
  });

  const suppliedBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (suppliedBuffer.length !== expectedBuffer.length) return false;
  return crypto.timingSafeEqual(suppliedBuffer, expectedBuffer);
}

function normalizePhone(phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("62")) return digits;
  if (digits.startsWith("0")) return `62${digits.slice(1)}`;
  return digits;
}

export function normalizeDokuPaymentMethod(channelId?: string) {
  const normalized = (channelId ?? "").toUpperCase();
  if (normalized === "CREDIT_CARD") return "DOKU.cc";
  if (normalized === "QRIS" || normalized === "QRIS_DOKU") return "DOKU.qris";
  if (normalized === "ONLINE_TO_OFFLINE_INDOMARET") return "DOKU.indomaret";
  if (normalized === "ONLINE_TO_OFFLINE_ALFA") return "DOKU.alfa";
  if (normalized.startsWith("EMONEY_"))
    return `DOKU.${normalized.replace("EMONEY_", "").toLowerCase()}`;
  if (normalized.startsWith("VIRTUAL_ACCOUNT_")) {
    return `DOKU.${normalized.replace("VIRTUAL_ACCOUNT_", "va_").toLowerCase()}`;
  }
  return normalized ? `DOKU.${normalized.toLowerCase()}` : "PAYMENT_PROVIDER";
}

export class DokuPaymentProvider implements PaymentProvider {
  readonly method = "PAYMENT_PROVIDER";

  async createCheckout(input: CreateCheckoutInput): Promise<CreateCheckoutResult> {
    const clientId = getClientId();
    const secretKey = getSecretKey();

    if (!clientId || !secretKey) {
      throw new PaymentConfigurationError("Payment provider credentials are not configured.");
    }

    const body = JSON.stringify({
      order: {
        amount: Math.round(input.amount),
        invoice_number: input.orderNumber,
        currency: "IDR",
        callback_url: input.successUrl,
        callback_url_result: input.successUrl,
        language: "EN",
        auto_redirect: true,
        line_items: input.lineItems.map((item) => ({
          id: sanitizeDokuText(item.id, "item"),
          name: sanitizeDokuText(item.name, "Product"),
          quantity: item.quantity,
          price: Math.round(item.price),
          sku: sanitizeDokuText(item.id, "item"),
          category: "gifts-and-flowers",
          image_url: item.imageUrl,
        })),
      },
      payment: {
        payment_due_date: 60,
        type: "SALE",
        ...(getPaymentMethodTypes().length > 0
          ? { payment_method_types: getPaymentMethodTypes() }
          : {}),
      },
      customer: {
        id: sanitizeDokuText(input.customer.id, "customer"),
        name: sanitizeDokuText(input.customer.firstName, "Customer"),
        last_name: sanitizeDokuText(input.customer.lastName, "-"),
        phone: normalizePhone(input.customer.phone),
        email: input.customer.email,
        address: sanitizeDokuText(input.customer.address, "-"),
        city: sanitizeDokuText(input.customer.city, "-"),
        postcode: sanitizeDokuText(input.customer.postalCode, "00000"),
        country: "ID",
      },
      additional_info: {
        override_notification_url: input.notificationUrl,
      },
    });

    const requestId = input.requestId ?? crypto.randomUUID();
    const requestTimestamp = toDokuTimestamp();
    const digest = createDokuDigest(body);
    const signature = createDokuSignature({
      clientId,
      requestId,
      requestTimestamp,
      requestTarget: CHECKOUT_TARGET,
      digest,
      secretKey,
    });

    const response = await fetch(`${getDokuBaseUrl()}${CHECKOUT_TARGET}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Client-Id": clientId,
        "Request-Id": requestId,
        "Request-Timestamp": requestTimestamp,
        Signature: signature,
      },
      body,
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) throw new Error("DOKU checkout request could not be confirmed.");
    const data = (await response.json()) as DokuCheckoutResponse;
    const checkoutUrl = data.response?.payment?.url;
    const tokenId = data.response?.payment?.token_id;
    if (!checkoutUrl || !tokenId) throw new Error("Invalid DOKU checkout response.");
    const url = new URL(checkoutUrl);
    if (
      url.protocol !== "https:" ||
      !(url.hostname === "doku.com" || url.hostname.endsWith(".doku.com"))
    )
      throw new Error("Invalid payment URL.");
    return { provider: "DOKU", checkoutUrl, transactionId: tokenId, raw: {} };
  }
  async getStatus(identifier: string) {
    const clientId = getClientId(),
      secretKey = getSecretKey();
    if (!clientId || !secretKey) throw new Error("DOKU credentials missing.");
    const target = `/orders/v1/status/${encodeURIComponent(identifier)}`;
    const requestId = crypto.randomUUID(),
      requestTimestamp = toDokuTimestamp();
    const signature = createDokuSignature({
      clientId,
      requestId,
      requestTimestamp,
      requestTarget: target,
      secretKey,
    });
    const response = await fetch(`${getDokuBaseUrl()}${target}`, {
      headers: {
        "Client-Id": clientId,
        "Request-Id": requestId,
        "Request-Timestamp": requestTimestamp,
        Signature: signature,
      },
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("DOKU status unavailable.");
    const raw: unknown = await response.json();
    const data = dokuStatusSchema.parse(raw);
    if (
      data.order.invoice_number !== identifier &&
      data.transaction.original_request_id !== identifier
    )
      throw new Error("DOKU invoice mismatch.");
    return {
      status: data.transaction.status,
      amount: Number(data.order.amount),
      method: normalizeDokuPaymentMethod(data.channel?.id),
      paidAt: data.transaction.date ? new Date(data.transaction.date) : undefined,
    };
  }
}

const dokuStatusSchema = z.object({
  order: z.object({ invoice_number: z.string(), amount: z.coerce.number().finite().nonnegative() }),
  transaction: z.object({
    status: z.string(),
    date: z.string().datetime({ offset: true }).optional(),
    original_request_id: z.string().optional(),
  }),
  channel: z.object({ id: z.string() }).optional(),
});
