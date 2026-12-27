import type { PublicUser } from "@/lib/web-auth";
import { resolvePermissions, type Permissions } from "@/lib/permissions";

export type DataOp = "read" | "write";

export type AccessResult = { allowed: boolean; status?: number; reason?: string };

function deny(status: number, reason: string): AccessResult {
  return { allowed: false, status, reason };
}

function isOwnPushTokensPath(path: string, userId: string): boolean {
  const segments = path.split("/").filter(Boolean);
  if (segments[0] !== "pushTokens") return false;
  if (segments.length === 1) return false;
  return segments[1] === userId;
}

/**
 * Central authorization matrix for all browser database access.
 * The client UI is only a convenience — every read/write/stream is checked here.
 */
export function checkDataAccess(
  user: PublicUser,
  path: string,
  op: DataOp,
): AccessResult {
  const permissions: Permissions = resolvePermissions(user.role, user.customPermissions);
  const segments = path.split("/").filter(Boolean);
  const root = segments[0] || "";

  if (op === "read") {
    switch (root) {
      case "users":
      case "garages":
      case "deliveryCategories":
      case "drivers":
      case "bikes":
        return { allowed: true };

      case "attendance":
        if (
          permissions.canViewDashboard ||
          permissions.canViewReports ||
          permissions.canViewDrivers ||
          permissions.canClockDriver
        ) {
          return { allowed: true };
        }
        return deny(403, "You do not have permission to view attendance");

      case "pushTokens":
        if (permissions.canManageUsers || isOwnPushTokensPath(path, user.id)) {
          return { allowed: true };
        }
        return deny(403, "You can only read your own notification tokens");

      case "couriertrack":
        // iOS tracker admin UI only; other couriertrack nodes are server-only.
        if (segments[1] === "iosTrackers" && permissions.canManageUsers) {
          return { allowed: true };
        }
        return deny(403, "Access denied");

      default:
        return deny(403, "Access denied");
    }
  }

  // Write operations
  switch (root) {
    case "users":
    case "garages":
    case "deliveryCategories":
      return permissions.canManageUsers
        ? { allowed: true }
        : deny(403, "You do not have permission to manage this data");

    case "drivers":
    case "bikes":
      return permissions.canEdit
        ? { allowed: true }
        : deny(403, "You do not have permission to edit this data");

    case "attendance":
      return permissions.canEdit || permissions.canClockDriver
        ? { allowed: true }
        : deny(403, "You do not have permission to modify attendance");

    case "pushTokens":
      if (permissions.canManageUsers || isOwnPushTokensPath(path, user.id)) {
        return { allowed: true };
      }
      return deny(403, "You can only modify your own notification tokens");

    case "couriertrack":
      if (segments[1] === "iosTrackers" && permissions.canManageUsers) {
        return { allowed: true };
      }
      return deny(403, "Access denied");

    default:
      return deny(403, "Access denied");
  }
}

/** Remove sensitive fields from data before sending it to the browser. */
export function sanitizeDataForPath(path: string, value: unknown): unknown {
  if (value === null || value === undefined) return value;
  const segments = path.split("/").filter(Boolean);
  if (segments[0] !== "users") return value;

  if (segments.includes("password")) return null;

  const strip = (user: unknown): unknown => {
    if (!user || typeof user !== "object") return user;
    const copy = { ...(user as Record<string, unknown>) };
    delete copy.password;
    // Strip nested password fields too (defensive: users should be flat).
    for (const [key, nested] of Object.entries(copy)) {
      if (nested && typeof nested === "object" && !Array.isArray(nested)) {
        const nestedCopy = { ...(nested as Record<string, unknown>) };
        delete nestedCopy.password;
        copy[key] = nestedCopy;
      }
    }
    return copy;
  };

  if (segments.length === 1) {
    if (typeof value !== "object" || Array.isArray(value)) return value;
    const out: Record<string, unknown> = {};
    for (const [id, user] of Object.entries(value as Record<string, unknown>)) {
      out[id] = strip(user);
    }
    return out;
  }
  if (segments.length === 2) return strip(value);
  return value;
}
