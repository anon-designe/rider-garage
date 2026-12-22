"use client";

import { useState, useEffect } from "react";
import { X, ShieldCheck, RotateCcw, Eye, EyeOff } from "lucide-react";
import type { User, RoleId, CustomPermissions } from "@/types/user";
import { ROLES } from "@/types/user";
import { useGarages } from "@/contexts/control-panel-context";
import { GarageAssignmentSelect } from "@/components/users/garage-assignment-select";
import { isGarageAssignable } from "@/lib/garage-assignment";
import { ROLE_PERMISSIONS } from "@/contexts/auth-context";
import { hashPassword } from "@/lib/crypto";
import { userEditSchema, type UserEditFormData } from "@/lib/schemas";

type EditUserModalProps = {
  user: User | null;
  onSave: (id: string, changes: Partial<Omit<User, "id">>) => void | Promise<unknown>;
  onChangeId?: (oldId: string, newId: string) => Promise<void>;
  onClose: () => void;
  existingUsernames?: string[];
  existingIds?: string[];
};

const CORE_PERMS: { key: keyof CustomPermissions; label: string; desc: string }[] = [
  { key: "canEdit",         label: "Edit Records",    desc: "Add / edit / delete bikes and drivers" },
  { key: "canClockDriver",  label: "Clock Drivers",   desc: "Clock drivers in/out from Dashboard" },
];

const PAGE_PERMS: { key: keyof CustomPermissions; label: string; desc: string }[] = [
  { key: "canViewDashboard", label: "Dashboard Page", desc: "Access the dashboard and fleet overview" },
  { key: "canViewGarages",   label: "Garages Page",   desc: "Access the list of all garages and locations" },
  { key: "canViewBikes",     label: "Bikes Page",     desc: "Access fleet bikes and maintenance" },
  { key: "canViewDrivers",   label: "Drivers Page",   desc: "Access driver profiles and check shifts" },
  { key: "canViewReports",   label: "Reports Page",   desc: "Access the analytics and reports page" },
  { key: "canViewSettings",  label: "Settings Page",  desc: "Access the system configuration page" },
  { key: "canManageUsers",   label: "Control Panel",  desc: "Access operations and manage users" },
];

export function EditUserModal({ user, onSave, onChangeId, onClose, existingUsernames = [], existingIds = [] }: EditUserModalProps) {
  const { garages } = useGarages();
  const [customId, setCustomId] = useState("");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<RoleId>("observer");
  const [garageId, setGarageId] = useState("");
  const [customPerms, setCustomPerms] = useState<CustomPermissions>({});
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const otherUsernames = user ? existingUsernames.filter(u => u !== user.username.toLowerCase()) : existingUsernames;
  const otherIds = user ? existingIds.filter(id => id !== user.id) : existingIds;
  const isDuplicateUsername = username.trim() !== "" && otherUsernames.includes(username.trim().toLowerCase());
  const isDuplicateId = customId.trim() !== "" && otherIds.includes(customId.trim());
  const hasValidGarageAssignment =
    role !== "garage" ||
    (garageId !== "" && isGarageAssignable(garages, garageId, user?.id));

  useEffect(() => {
    if (user) {
      setCustomId(user.id);
      setName(user.name);
      setUsername(user.username);
      // Never preload the stored password (or its hash) into the form; blank means "unchanged".
      setPassword("");
      setEmail(user.email);
      setPhone(user.phone);
      setRole(user.role);
      setGarageId(user.garageId ?? "");
      setCustomPerms(user.customPermissions ?? {});
    }
  }, [user]);

  if (!user) return null;

  /* When role changes, reset custom perms so defaults apply */
  function handleRoleChange(newRole: RoleId) {
    if (user?.role === "admin") return;
    setRole(newRole);
    if (newRole !== "garage") setGarageId("");
    setCustomPerms({});
  }

  function togglePerm(key: keyof CustomPermissions) {
    if (user?.role === "admin") return;
    const base = ROLE_PERMISSIONS[role][key];
    const current = customPerms[key] ?? base;
    /* If toggling back to default, remove override */
    const next = !current;
    if (next === base) {
      setCustomPerms((p) => { const c = { ...p }; delete c[key]; return c; });
    } else {
      setCustomPerms((p) => ({ ...p, [key]: next }));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setValidationErrors({});
    setSubmitError("");
    
    if (!name.trim() || !username.trim() || !user) return;
    if (isDuplicateUsername || isDuplicateId || !hasValidGarageAssignment) return;

    // Validate with Zod
    const formData: UserEditFormData = {
      name,
      username,
      password: password.trim() ? password : undefined,
      email: email || undefined,
      phone: phone || undefined,
      role,
      garageId: role === "garage" ? garageId : undefined,
      customPermissions: Object.keys(customPerms).length > 0 ? customPerms : undefined,
    };
    
    const result = userEditSchema.safeParse(formData);
    if (!result.success) {
      const errors: Record<string, string> = {};
      result.error.issues.forEach((err) => {
        if (err.path[0]) {
          errors[err.path[0] as string] = err.message;
        }
      });
      setValidationErrors(errors);
      return;
    }

    const nextId = customId.trim() || user.id;
    const changes: Partial<Omit<User, "id">> = { name, username, email, phone, role };
    // Save customPermissions: use null to clear existing overrides, or the object if has overrides
    changes.customPermissions = Object.keys(customPerms).length > 0 ? customPerms : null;

    setSubmitting(true);
    try {
      // Only touch the password when a new one was entered; always store it hashed.
      if (password.trim()) {
        changes.password = await hashPassword(password);
      }
      if (role === "garage" && garageId) {
        changes.garageId = garageId;
      } else {
        changes.garageId = undefined;
      }
      // Change the ID first, then save edits under the NEW id so the old id
      // is not recreated as a partial ghost record.
      if (nextId !== user.id && onChangeId) {
        await onChangeId(user.id, nextId);
      }
      await onSave(nextId, changes);
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to save changes. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const hasOverrides = Object.keys(customPerms).length > 0;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-surface-950/60 backdrop-blur-sm" />
      <div className="relative w-full max-w-lg overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-black/5">
        {/* Header */}
        <div className="relative bg-gradient-to-br from-surface-900 to-surface-800 p-5 text-white">
          <div className="absolute inset-0 opacity-10" style={{ backgroundImage: "radial-gradient(circle at 20% 30%, #fff 1px, transparent 1px)", backgroundSize: "24px 24px" }} />
          <div className="relative flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/20">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <h3 className="text-lg font-bold tracking-tight">Edit User</h3>
            </div>
            <button type="button" onClick={onClose} className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-slate-300 ring-1 ring-white/15 transition-colors hover:bg-white/20 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="max-h-[80vh] overflow-y-auto">
        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          {/* User ID */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-surface-900">User ID</label>
            <input
              type="text"
              value={customId}
              onChange={(e) => setCustomId(e.target.value.replace(/\s+/g, ""))}
              className={`w-full rounded-xl border bg-white px-3 py-2 text-sm text-surface-900 outline-none focus:ring-2 ${
                isDuplicateId
                  ? "border-rose-400 focus:border-rose-400 focus:ring-rose-100"
                  : customId.trim() && !isDuplicateId && customId.trim() !== user?.id
                  ? "border-emerald-400 focus:border-emerald-400 focus:ring-emerald-100"
                  : "border-surface-200 focus:border-brand-400 focus:ring-brand-100"
              }`}
            />
            {isDuplicateId && (
              <p className="text-xs text-rose-500 flex items-center gap-1">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-rose-500" />
                This ID already exists. Please choose a different one.
              </p>
            )}
            {customId.trim() && !isDuplicateId && customId.trim() !== user?.id && (
              <p className="text-xs text-emerald-600 flex items-center gap-1">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500" />
                ID will be changed on save
              </p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">
                Full Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => { setName(e.target.value); setValidationErrors(prev => ({ ...prev, name: '' })); }}
                className={`w-full rounded-xl border bg-white px-3 py-2 text-sm text-surface-900 outline-none focus:ring-2 ${
                  validationErrors.name ? "border-rose-400 focus:border-rose-400 focus:ring-rose-100" : "border-surface-200 focus:border-brand-400 focus:ring-brand-100"
                }`}
              />
              {validationErrors.name && <p className="text-xs text-rose-500">{validationErrors.name}</p>}
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-surface-900">
                Email <span className="text-slate-400 text-xs font-normal">(optional)</span>
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setValidationErrors(prev => ({ ...prev, email: '' })); }}
                className={`w-full rounded-xl border bg-white px-3 py-2 text-sm text-surface-900 outline-none focus:ring-2 ${
                  validationErrors.email ? "border-rose-400 focus:border-rose-400 focus:ring-rose-100" : "border-surface-200 focus:border-brand-400 focus:ring-brand-100"
                }`}
              />
              {validationErrors.email && <p className="text-xs text-rose-500">{validationErrors.email}</p>}
            </div>
          </div>

          {/* Login credentials */}
          <div className="rounded-xl border border-brand-100 bg-brand-50/40 p-4 space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-brand-700">Login Credentials</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-surface-900">Username</label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => { setUsername(e.target.value.toLowerCase().replace(/\s+/g, "")); setValidationErrors(prev => ({ ...prev, username: '' })); }}
                  autoComplete="off"
                  className={`w-full rounded-xl border bg-white px-3 py-2 text-sm text-surface-900 outline-none focus:ring-2 ${
                    isDuplicateUsername || validationErrors.username
                      ? "border-rose-400 focus:border-rose-400 focus:ring-rose-100"
                      : username.trim() && !isDuplicateUsername
                      ? "border-emerald-400 focus:border-emerald-400 focus:ring-emerald-100"
                      : "border-surface-200 focus:border-brand-400 focus:ring-brand-100"
                  }`}
                />
                {isDuplicateUsername && (
                  <p className="text-xs text-rose-500 flex items-center gap-1">
                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-rose-500" />
                    This username already exists. Please choose a different one.
                  </p>
                )}
                {validationErrors.username && <p className="text-xs text-rose-500">{validationErrors.username}</p>}
                {username.trim() && !isDuplicateUsername && (
                  <p className="text-xs text-emerald-600 flex items-center gap-1">
                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    Username is available
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-surface-900">
                  Password <span className="text-slate-400 text-xs font-normal">(leave blank to keep current)</span>
                </label>
                <div className="relative">
                  <input
                    type={showPass ? "text" : "password"}
                    value={password}
                    placeholder="New password"
                    onChange={(e) => { setPassword(e.target.value); setValidationErrors(prev => ({ ...prev, password: '' })); }}
                    autoComplete="new-password"
                    className={`w-full rounded-xl border bg-white px-3 py-2 pr-10 text-sm text-surface-900 outline-none focus:ring-2 ${
                      validationErrors.password ? "border-rose-400 focus:border-rose-400 focus:ring-rose-100" : "border-surface-200 focus:border-brand-400 focus:ring-brand-100"
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors"
                    tabIndex={-1}
                  >
                    {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {validationErrors.password && <p className="text-xs text-rose-500">{validationErrors.password}</p>}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-medium text-surface-900">
              Phone
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => { setPhone(e.target.value); setValidationErrors(prev => ({ ...prev, phone: '' })); }}
              className={`w-full rounded-xl border bg-white px-3 py-2 text-sm text-surface-900 outline-none focus:ring-2 ${
                validationErrors.phone ? "border-rose-400 focus:border-rose-400 focus:ring-rose-100" : "border-surface-200 focus:border-brand-400 focus:ring-brand-100"
              }`}
            />
            {validationErrors.phone && <p className="text-xs text-rose-500">{validationErrors.phone}</p>}
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-medium text-surface-900">Role</label>
            <select
              value={role}
              onChange={(e) => handleRoleChange(e.target.value as RoleId)}
              disabled={user?.role === "admin"}
              className="w-full rounded-xl border border-surface-200 bg-white px-3 py-2 text-sm text-surface-900 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 disabled:bg-surface-50 disabled:text-slate-500 disabled:cursor-not-allowed"
            >
              {ROLES.map((r) => (
                <option key={r.id} value={r.id}>{r.label}</option>
              ))}
            </select>
            {user?.role === "admin" && (
              <p className="text-[11px] text-rose-500 font-semibold mt-1">
                Admin roles and permissions are permanently locked and cannot be demoted or modified.
              </p>
            )}
          </div>

          {/* ── Permissions ──────────────────────────────────────── */}
          <div className="rounded-2xl border border-violet-100 bg-violet-50/40 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-violet-600" />
                <p className="text-xs font-bold uppercase tracking-wider text-violet-700">Permissions</p>
              </div>
              {hasOverrides && user?.role !== "admin" && (
                <button
                  type="button"
                  onClick={() => setCustomPerms({})}
                  className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-white hover:text-slate-700 transition-colors"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset to role defaults
                </button>
              )}
            </div>
            <div className="space-y-4">
              {/* Actions & Operations */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-violet-500 px-1">Actions & Operations</p>
                {CORE_PERMS.map(({ key, label, desc }) => {
                  const base = ROLE_PERMISSIONS[role][key];
                  const effective = customPerms[key] ?? base;
                  const isOverridden = customPerms[key] !== undefined;
                  return (
                    <button key={key} type="button" onClick={() => togglePerm(key)}
                      disabled={user?.role === "admin"}
                      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-all ${
                        effective ? "bg-white ring-1 ring-violet-200 shadow-sm" : "bg-white/50 ring-1 ring-surface-200"
                      } disabled:opacity-75 disabled:cursor-not-allowed`}
                    >
                      <div className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                        effective ? "bg-violet-600" : "bg-surface-300"
                      }`}>
                        <div className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                          effective ? "translate-x-4" : "translate-x-0.5"
                        }`} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className={`text-sm font-semibold ${
                            effective ? "text-surface-900" : "text-slate-400"
                          }`}>{label}</span>
                          {isOverridden && (
                            <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                              effective !== base ? "bg-amber-100 text-amber-700" : "bg-surface-100 text-slate-400"
                            }`}>{effective ? "granted" : "revoked"}</span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400">{desc}</p>
                      </div>
                      {!isOverridden && <span className="shrink-0 text-[10px] font-medium text-slate-400">default</span>}
                    </button>
                  );
                })}
              </div>

              {/* Page Visibility */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-violet-500 px-1">Page Visibility</p>
                {PAGE_PERMS.map(({ key, label, desc }) => {
                  const base = ROLE_PERMISSIONS[role][key];
                  const effective = customPerms[key] ?? base;
                  const isOverridden = customPerms[key] !== undefined;
                  return (
                    <button key={key} type="button" onClick={() => togglePerm(key)}
                      disabled={user?.role === "admin"}
                      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-all ${
                        effective ? "bg-white ring-1 ring-violet-200 shadow-sm" : "bg-white/50 ring-1 ring-surface-200"
                      } disabled:opacity-75 disabled:cursor-not-allowed`}
                    >
                      <div className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                        effective ? "bg-violet-600" : "bg-surface-300"
                      }`}>
                        <div className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                          effective ? "translate-x-4" : "translate-x-0.5"
                        }`} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className={`text-sm font-semibold ${
                            effective ? "text-surface-900" : "text-slate-400"
                          }`}>{label}</span>
                          {isOverridden && (
                            <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                              effective !== base ? "bg-amber-100 text-amber-700" : "bg-surface-100 text-slate-400"
                            }`}>{effective ? "granted" : "revoked"}</span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400">{desc}</p>
                      </div>
                      {!isOverridden && <span className="shrink-0 text-[10px] font-medium text-slate-400">default</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {role === "garage" && (
            <GarageAssignmentSelect
              value={garageId}
              onChange={setGarageId}
              currentManagerUserId={user.id}
              error={validationErrors.garageId}
            />
          )}

          {submitError && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-600 ring-1 ring-rose-100">
              {submitError}
            </p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={onClose} disabled={submitting} className="rounded-xl border border-surface-200 bg-white px-4 py-2.5 text-sm font-medium text-surface-700 transition-colors hover:bg-surface-50 disabled:cursor-not-allowed disabled:opacity-50">
              Cancel
            </button>
            <button
              type="submit"
              disabled={isDuplicateUsername || isDuplicateId || !hasValidGarageAssignment || submitting}
              className={`rounded-xl px-4 py-2.5 text-sm font-semibold shadow-md transition-all active:scale-[0.98] ${
                isDuplicateUsername || isDuplicateId || !hasValidGarageAssignment || submitting
                  ? "bg-surface-200 text-slate-400 cursor-not-allowed"
                  : "bg-brand-600 text-white shadow-brand-200 hover:bg-brand-700"
              }`}
            >
              {submitting ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>
        </div>
      </div>
    </div>
  );
}
