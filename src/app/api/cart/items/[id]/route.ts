import { NextResponse } from "next/server";
import { requireUser } from "@/server/auth";
import { changeCartLine } from "@/server/cart/service";
import { readBody, httpError } from "@/server/http";
import { z } from "zod";
type Context = { params: Promise<{ id: string }> };
export async function PATCH(req: Request, c: Context) {
  try {
    const s = await requireUser();
    const { quantity } = z
      .object({ quantity: z.number().int().min(1).max(10) })
      .parse(await readBody(req));
    await changeCartLine(s.user.id, (await c.params).id, quantity);
    return NextResponse.json({ success: true });
  } catch (e) {
    return httpError(e);
  }
}
export async function DELETE(req: Request, c: Context) {
  try {
    const s = await requireUser();
    await changeCartLine(s.user.id, (await c.params).id);
    return NextResponse.json({ success: true });
  } catch (e) {
    return httpError(e);
  }
}
