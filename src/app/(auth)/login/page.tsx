import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { LoginForm } from "./login-form";
export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getCurrentUser()) redirect("/");
  const { next } = await searchParams;
  return (
    <>
      <h1 className="text-2xl font-semibold text-navy-950">Sign in</h1>
      <p className="mt-1 text-sm text-slate-500">Use your BBIT work account.</p>
      <div className="mt-6"><LoginForm next={next} /></div>
    </>
  );
}
