import { ResetForm } from "./reset-form";
export const metadata = { title: "Set new password" };
export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <>
      <h1 className="text-2xl font-semibold text-navy-950">Set a new password</h1>
      <p className="mt-1 text-sm text-slate-500">At least 10 characters, with letters and numbers.</p>
      <div className="mt-6"><ResetForm token={token ?? ""} /></div>
    </>
  );
}
