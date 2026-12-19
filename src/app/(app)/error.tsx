"use client";
import { AlertTriangle } from "lucide-react";
export default function ErrorBoundary({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto mt-16 max-w-md rounded-lg border border-red-200 bg-white p-6 text-center shadow-card">
      <AlertTriangle className="mx-auto h-8 w-8 text-red-500" />
      <h2 className="mt-3 text-base font-semibold text-navy-950">This page could not be loaded</h2>
      <p className="mt-1 text-sm text-slate-500">The error has been logged{error.digest ? ` (ref ${error.digest})` : ""}.</p>
      <button onClick={reset} className="mt-4 rounded-md bg-navy-800 px-4 py-2 text-sm font-medium text-white">Try again</button>
    </div>
  );
}
