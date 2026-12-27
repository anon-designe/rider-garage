import type { RoleId, CustomPermissions } from "@/types/user";

export type Permissions = {
  canEdit: boolean;
  canManageUsers: boolean;
  canClockDriver: boolean;
  canViewReports: boolean;
  canViewDashboard: boolean;
  canViewGarages: boolean;
  canViewBikes: boolean;
  canViewDrivers: boolean;
  canViewSettings: boolean;
};

export const ROLE_PERMISSIONS: Record<RoleId, Permissions> = {
  admin: {
    canEdit: true,
    canManageUsers: true,
    canClockDriver: true,
    canViewReports: true,
    canViewDashboard: true,
    canViewGarages: true,
    canViewBikes: true,
    canViewDrivers: true,
    canViewSettings: true,
  },
  supervisor: {
    canEdit: false,
    canManageUsers: false,
    canClockDriver: false,
    canViewReports: true,
    canViewDashboard: true,
    canViewGarages: true,
    canViewBikes: true,
    canViewDrivers: true,
    canViewSettings: false,
  },
  observer: {
    canEdit: false,
    canManageUsers: false,
    canClockDriver: false,
    canViewReports: false,
    canViewDashboard: true,
    canViewGarages: false,
    canViewBikes: true,
    canViewDrivers: true,
    canViewSettings: false,
  },
  garage: {
    canEdit: false,
    canManageUsers: false,
    canClockDriver: true,
    canViewReports: false,
    canViewDashboard: true,
    canViewGarages: false,
    canViewBikes: false,
    canViewDrivers: false,
    canViewSettings: false,
  },
};

export const DEFAULT_PERMISSIONS: Permissions = {
  canEdit: false,
  canManageUsers: false,
  canClockDriver: false,
  canViewReports: false,
  canViewDashboard: false,
  canViewGarages: false,
  canViewBikes: false,
  canViewDrivers: false,
  canViewSettings: false,
};

export function resolvePermissions(
  role: RoleId | string | undefined,
  customPermissions?: CustomPermissions | null,
): Permissions {
  const base = (role && ROLE_PERMISSIONS[role as RoleId]) || DEFAULT_PERMISSIONS;
  if (!customPermissions) return base;
  const cp = customPermissions;
  return {
    canEdit: cp.canEdit ?? base.canEdit,
    canManageUsers: cp.canManageUsers ?? base.canManageUsers,
    canClockDriver: cp.canClockDriver ?? base.canClockDriver,
    canViewReports: cp.canViewReports ?? base.canViewReports,
    canViewDashboard: cp.canViewDashboard ?? base.canViewDashboard,
    canViewGarages: cp.canViewGarages ?? base.canViewGarages,
    canViewBikes: cp.canViewBikes ?? base.canViewBikes,
    canViewDrivers: cp.canViewDrivers ?? base.canViewDrivers,
    canViewSettings: cp.canViewSettings ?? base.canViewSettings,
  };
}
