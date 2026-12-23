import { OrderModule } from "@/modules/OrderModule";
import { getUserOrders } from "@/app/actions/orders";

export const metadata = {
  title: "My Orders",
  description: "View your past orders, track current shipments, and manage your purchase history.",
};

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; filter?: string }>;
}) {
  const params = await searchParams;
  const page = Math.max(1, Math.min(100000, Math.floor(Number(params.page) || 1)));
  const filter = ["active", "completed", "cancelled"].includes(params.filter ?? "")
    ? params.filter!
    : "all";
  const { orders, error, totalCount } = await getUserOrders(page, filter);
  return (
    <OrderModule
      orders={orders}
      error={error}
      page={page}
      filter={filter}
      totalCount={totalCount}
    />
  );
}
