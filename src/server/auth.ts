import "server-only";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { AppError } from "@/lib/contracts";

export async function requireUser(requestHeaders?: Headers) {
  const session = await auth.api.getSession({ headers: requestHeaders ?? (await headers()) });
  if (!session?.user.id) throw new AppError("AUTH_REQUIRED", "Please sign in.", 401);
  return session;
}

export async function requireAdmin(requestHeaders?: Headers) {
  const session = await requireUser(requestHeaders);
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { role: true },
  });
  if (user?.role !== "ADMIN") throw new AppError("FORBIDDEN", "Admin access required.", 403);
  return session;
}
