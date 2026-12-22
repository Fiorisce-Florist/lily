import type { Metadata } from "next";
import { ListPagination } from "@/components/elements/list-pagination";
import { adminGetAllUsers, adminGetUserCount } from "@/app/actions/admin";
import { UsersView } from "@/modules/AdminModule";

export const metadata: Metadata = { title: "Users" };

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const params = await searchParams;
  const page = Math.max(1, Math.min(100000, Math.floor(Number(params.page) || 1)));
  const [users, totalCount] = await Promise.all([adminGetAllUsers(page), adminGetUserCount()]);
  return (
    <>
      <UsersView users={users} totalCount={totalCount} />
      <ListPagination path="/admin/users" page={page} totalCount={totalCount} />
    </>
  );
}
