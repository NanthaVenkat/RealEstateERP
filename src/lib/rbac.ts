import type { Role } from "@prisma/client";

export const MODULES = [
  "dashboard",
  "developers",
  "projects",
  "inventory",
  "commission",
  "marketing",
  "leads",
  "followups",
  "matching",
  "siteVisits",
  "bookings",
  "finance",
  "reports",
  "users",
  "auditLogs",
  "settings",
  "policies",
] as const;
export type Module = (typeof MODULES)[number];

export const ACTIONS = ["view", "create", "edit", "delete", "export", "approve"] as const;
export type Action = (typeof ACTIONS)[number];

type PermissionSet = Partial<Record<Module, readonly Action[]>>;
const ALL = ACTIONS;

const operational: PermissionSet = Object.fromEntries(
  MODULES.filter((m) => !["users", "auditLogs", "settings"].includes(m)).map((m) => [m, ALL]),
) as PermissionSet;

/**
 * Role → permissions. Both roles have organisation-wide data scope (no row filtering).
 * Future roles (Project Manager, Marketing, CRM, Finance, Read-only) are added here.
 */
export const ROLE_PERMISSIONS: Record<Role, PermissionSet> = {
  SUPER_ADMIN: {
    ...operational,
    users: ALL,
    auditLogs: ["view", "export"],
    settings: ALL,
  },
  ADMIN: {
    ...operational,
    users: ["view"],
    settings: ["view"],
    // Policies: Admins read and export published policies; only Super Admins write and publish them (BBIT may relax this).
    policies: ["view", "export"],
  },
};

export function can(role: Role, module: Module, action: Action = "view"): boolean {
  return ROLE_PERMISSIONS[role]?.[module]?.includes(action) ?? false;
}

export const ROLE_LABEL: Record<Role, string> = { SUPER_ADMIN: "Super Admin", ADMIN: "Admin" };
