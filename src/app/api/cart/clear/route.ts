import { NextResponse } from "next/server";
import { requireUser } from "@/server/auth";
import { emptyCart } from "@/server/cart/service";
import { httpError } from "@/server/http";
export async function DELETE() {
  try {
    const s = await requireUser();
    await emptyCart(s.user.id);
    return NextResponse.json({ success: true });
  } catch (e) {
    return httpError(e);
  }
}
