import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AppError, errorMessage } from "@/lib/contracts";

export async function readBody(request: Request, maxBytes = 24000): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new AppError("INVALID_REQUEST", "Request body required.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxBytes) {
      await reader.cancel();
      throw new AppError("TOO_LARGE", "Request is too large.", 413);
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    throw new AppError("INVALID_REQUEST", "Invalid JSON.");
  }
}
export function httpError(error: unknown) {
  const status = error instanceof AppError ? error.status : error instanceof z.ZodError ? 400 : 500;
  return NextResponse.json({ error: errorMessage(error) }, { status });
}
