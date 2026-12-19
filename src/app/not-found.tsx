import Link from "next/link";
export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-sm font-semibold text-accent-600">404</p>
      <h1 className="text-xl font-semibold text-navy-950">Page or record not found</h1>
      <Link href="/" className="text-sm text-navy-700 underline">Back to dashboard</Link>
    </div>
  );
}
