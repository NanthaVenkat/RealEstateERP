import Link from "next/link";
import { ShieldAlert } from "lucide-react";
export const metadata = { title: "Access denied" };
export default function Forbidden() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
      <ShieldAlert className="h-10 w-10 text-accent-500" />
      <h1 className="text-xl font-semibold text-navy-950">You don&apos;t have access to this page</h1>
      <p className="text-sm text-slate-500">Ask a Super Admin if you need this permission.</p>
      <Link href="/" className="text-sm text-navy-700 underline">Back to dashboard</Link>
    </div>
  );
}
