import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { maintenance } from "@/server/jobs/worker";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function GET(request: Request) {
  const expected = Buffer.from(`Bearer ${process.env.CRON_SECRET ?? ""}`),
    actual = Buffer.from(request.headers.get("authorization") ?? "");
  if (
    !process.env.CRON_SECRET ||
    expected.length !== actual.length ||
    !timingSafeEqual(expected, actual)
  )
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await maintenance(), { headers: { "cache-control": "no-store" } });
}
