export const ROLES = [
  { id: "observer", label: "Observer" },
  { id: "supervisor", label: "Supervisor" },
  { id: "garage", label: "Manager" },
  { id: "admin", label: "Admin" },
] as const;

export type RoleId = (typeof ROLES)[number]["id"];

export type CustomPermissions = {
  canEdit?: boolean;
  canManageUsers?: boolean;
  canClockDriver?: boolean;
  canViewReports?: boolean;
  canViewDashboard?: boolean;
  canViewGarages?: boolean;
  canViewBikes?: boolean;
  canViewDrivers?: boolean;
  canViewSettings?: boolean;
};

export type User = {
  id: string;
  name: string;
  username: string;
  /** Password hash — never exposed to the browser after login */
  password?: string;
  email: string;
  phone: string;
  role: RoleId;
  garageId?: string;
  customPermissions?: CustomPermissions | null;
};
