import { LogOut } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { can, ROLE_LABEL } from "@/lib/rbac";
import { NAV } from "@/lib/nav";
import { Sidebar } from "@/components/sidebar";
import { Reminders } from "@/components/reminders";
import { NotificationBell } from "@/components/notification-bell";
import { logoutAction } from "../(auth)/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const items = NAV.filter((n) => can(user.role, n.module, "view"));
  const initials = user.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar items={items} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-end gap-4 border-b border-slate-200 bg-white px-4 lg:px-8">
          <span className="hidden text-xs text-slate-500 sm:block">All times in IST</span>
          {can(user.role, "followups", "view") && <Reminders />}
          <NotificationBell />
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-navy-800 text-xs font-semibold text-white">{initials}</div>
            <div className="hidden leading-tight sm:block">
              <p className="text-sm font-medium text-navy-950">{user.name}</p>
              <p className="text-[11px] text-slate-500">{ROLE_LABEL[user.role]}</p>
            </div>
            <form action={logoutAction}>
              <button className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-navy-800" title="Sign out" aria-label="Sign out"><LogOut className="h-4 w-4" /></button>
            </form>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto px-4 py-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
