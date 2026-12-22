import { NextResponse } from "next/server";
import { requireUser } from "@/server/auth";
import { readCart, addCartLine } from "@/server/cart/service";
import { readBody, httpError } from "@/server/http";
export async function GET() {
  try {
    const s = await requireUser();
    return NextResponse.json({ cart: await readCart(s.user.id) });
  } catch (e) {
    return httpError(e);
  }
}
export async function POST(req: Request) {
  try {
    const s = await requireUser();
    await addCartLine(s.user.id, await readBody(req));
    return NextResponse.json({ success: true });
  } catch (e) {
    return httpError(e);
  }
}
