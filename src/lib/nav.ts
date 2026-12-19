import type { Module } from "./rbac";

export type NavItem = { label: string; href: string; module: Module; icon: string; phase?: string };

/** Sidebar order as specified in the master prompt. `phase` marks modules not yet delivered. */
export const NAV: NavItem[] = [
  { label: "Dashboard", href: "/", module: "dashboard", icon: "LayoutDashboard" },
  { label: "Real Estate Developers", href: "/developers", module: "developers", icon: "Building2" },
  { label: "Projects", href: "/projects", module: "projects", icon: "MapPinned" },
  { label: "Marketing & Campaigns", href: "/marketing", module: "marketing", icon: "Megaphone" },
  { label: "Leads (CRM)", href: "/leads", module: "leads", icon: "Users" },
  { label: "Follow-ups", href: "/follow-ups", module: "followups", icon: "PhoneCall" },
  { label: "Project Matching", href: "/matching", module: "matching", icon: "Target" },
  { label: "Site Visits", href: "/site-visits", module: "siteVisits", icon: "CalendarCheck" },
  { label: "Bookings & Sales", href: "/bookings", module: "bookings", icon: "Handshake" },
  { label: "Commission", href: "/commission", module: "commission", icon: "BadgePercent" },
  { label: "Finance & Expenses", href: "/finance", module: "finance", icon: "Wallet" },
  { label: "Reports & Analytics", href: "/reports", module: "reports", icon: "BarChart3" },
  { label: "User Management", href: "/users", module: "users", icon: "UserCog" },
  { label: "Audit Logs", href: "/audit-logs", module: "auditLogs", icon: "ScrollText" },
  { label: "Settings", href: "/settings", module: "settings", icon: "Settings" },
  { label: "Policy & Documents", href: "/policies", module: "policies", icon: "FileText" },
  { label: "Inventory", href: "/inventory", module: "inventory", icon: "Boxes" },
];
