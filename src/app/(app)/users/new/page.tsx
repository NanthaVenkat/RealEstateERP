import { requirePage } from "@/lib/auth";
import { PageHeader } from "@/components/page-header";
import { UserForm } from "../user-form";
import { createUserAction } from "../actions";

export const metadata = { title: "New user" };
export default async function NewUserPage() {
  await requirePage("users", "create");
  return (
    <>
      <PageHeader title="New user" crumbs={[["Users", "/users"], ["New"]]} />
      <UserForm action={createUserAction} />
    </>
  );
}
