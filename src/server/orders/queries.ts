import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/server/auth";
import {
  isDateKeyInPickupWindow,
  getPickupAvailabilityWindow,
  dateKeyToDate,
} from "@/lib/pickup-availability";
import { paginationSchema, errorMessage } from "@/lib/contracts";
import { orderInclude, mapOrder } from "./mapper";
import type { Prisma } from "@prisma/client";
export async function getOpenPickupDates() {
  try {
    const { start, end } = getPickupAvailabilityWindow();
    const records = await prisma.pickupAvailability.findMany({
      where: { isOpen: true, date: { gte: dateKeyToDate(start), lte: dateKeyToDate(end) } },
      take: 32,
      orderBy: { date: "asc" },
      select: { date: true },
    });
    return {
      dates: records.map((r) => r.date.toISOString().slice(0, 10)).filter(isDateKeyInPickupWindow),
      error: null,
    };
  } catch {
    return { dates: [], error: "Failed to fetch pickup availability." };
  }
}
export async function listOrdersForUser(userId: string, page = 1, filter = "all") {
  const paging = paginationSchema.parse({ page });
  z.enum(["all", "active", "completed", "cancelled"]).parse(filter);
  const where: Prisma.OrderWhereInput = {
    userId,
    ...(filter === "active"
      ? { status: { in: ["PENDING", "PAID", "PROCESSING", "SHIPPED"] } }
      : filter === "completed"
        ? { status: "COMPLETED" }
        : filter === "cancelled"
          ? { status: "CANCELLED" }
          : {}),
  };
  const [orders, totalCount] = await prisma.$transaction(
    [
      prisma.order.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: paging.pageSize,
        skip: (paging.page - 1) * paging.pageSize,
        include: orderInclude,
      }),
      prisma.order.count({ where }),
    ],
    { isolationLevel: "RepeatableRead" }
  );
  return { orders: orders.map(mapOrder), totalCount, error: null };
}
export async function getUserOrders(page = 1, filter = "all") {
  try {
    const session = await requireUser();
    return await listOrdersForUser(session.user.id, page, filter);
  } catch (error) {
    return { orders: [], totalCount: 0, error: errorMessage(error) };
  }
}
export async function getOrderByNumber(orderNumber: string) {
  try {
    const session = await requireUser();
    z.string()
      .regex(/^FIO-[A-Z0-9]{1,40}$/)
      .parse(orderNumber);
    const order = await prisma.order.findFirst({
      where: { orderNumber, userId: session.user.id },
      include: orderInclude,
    });
    return { order: order ? mapOrder(order) : null, error: order ? null : "Order not found." };
  } catch (error) {
    return { order: null, error: errorMessage(error) };
  }
}
