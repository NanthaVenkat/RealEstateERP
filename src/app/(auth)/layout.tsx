import { Building2 } from "lucide-react";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-navy-900 lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-accent-500/10" />
        <div className="absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-navy-700/40" />
        <div className="relative flex items-center gap-3 text-white">
          <div className="rounded-lg bg-accent-500 p-2"><Building2 className="h-6 w-6" /></div>
          <div>
            <p className="text-lg font-semibold">Bright Bridge InfoTech</p>
            <p className="text-xs text-navy-200">Real Estate Partner ERP</p>
          </div>
        </div>
        <div className="relative max-w-md">
          <p className="text-3xl font-semibold leading-tight text-white">Developers, projects, inventory, campaigns and commission in one place.</p>
          <p className="mt-4 text-sm text-navy-200">One organisation-wide view of the partner business, from onboarding to collections.</p>
        </div>
        <p className="relative text-xs text-navy-300">© {new Date().getFullYear()} Bright Bridge InfoTech Pvt. Ltd.</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">{children}</div>
      </div>
    </div>
  );
}
