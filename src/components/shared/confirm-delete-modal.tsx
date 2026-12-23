"use client";

import { useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, AlertTriangle, Lock } from "lucide-react";
import { useUsers } from "@/contexts/control-panel-context";
import { useAuth } from "@/contexts/auth-context";
import { useModalBehavior } from "@/hooks/use-modal";
import { isHashedPassword, verifyPassword } from "@/lib/crypto";

type ConfirmDeleteModalProps = {
  title: string;
  description: string;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
};

export function ConfirmDeleteModal({ title, description, onConfirm, onCancel }: ConfirmDeleteModalProps) {
  const { users } = useUsers();
  const { user } = useAuth();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<null | "checking" | "deleting">(null);
  const busyRef = useRef(false);

  const cancel = useCallback(() => {
    if (!busyRef.current) onCancel();
  }, [onCancel]);

  useModalBehavior(true, cancel);

  async function handleConfirm() {
    if (busyRef.current) return;
    setError("");

    const admins = users.filter((u) => u.role === "admin");
    if (admins.length === 0) {
      setError("No admin account found.");
      return;
    }

    // Prefer the signed-in admin's own password, then accept any other admin.
    const currentAdmin = user ? admins.find((u) => u.id === user.id) : undefined;
    const candidates = currentAdmin
      ? [currentAdmin, ...admins.filter((u) => u.id !== currentAdmin.id)]
      : admins;

    busyRef.current = true;
    setBusy("checking");
    let valid = false;
    try {
      for (const admin of candidates) {
        valid = isHashedPassword(admin.password)
          ? await verifyPassword(password, admin.password)
          : password === admin.password;
        if (valid) break;
      }
    } catch {
      valid = false;
    }

    if (!valid) {
      busyRef.current = false;
      setBusy(null);
      setError("Incorrect admin password.");
      setPassword("");
      return;
    }

    setBusy("deleting");
    try {
      await onConfirm();
      busyRef.current = false;
      setBusy(null);
      onCancel();
    } catch (err) {
      busyRef.current = false;
      setBusy(null);
      setPassword("");
      setError(err instanceof Error ? err.message : "Delete failed. Please try again.");
    }
  }

  if (typeof document === "undefined") return null;

  const modal = (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" role="alertdialog" aria-modal="true" aria-label={title}>
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={cancel} />

      {/* Modal */}
      <div className="relative w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-surface-200">
        {/* Header */}
        <div className="flex items-center gap-3 border-b border-surface-200 bg-red-50 px-6 py-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100">
            <AlertTriangle className="h-5 w-5 text-red-600" />
          </div>
          <div className="flex-1">
            <h3 className="text-base font-bold text-red-900">{title}</h3>
            <p className="text-sm text-red-700">{description}</p>
          </div>
          <button
            type="button"
            onClick={cancel}
            disabled={busy !== null}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-red-400 transition-colors hover:bg-red-100 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4">
          <p className="text-sm text-slate-600">
            Enter the admin password to confirm this action.
          </p>

          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="password"
              value={password}
              disabled={busy !== null}
              onChange={(e) => { setPassword(e.target.value); setError(""); }}
              onKeyDown={(e) => { if (e.key === "Enter") void handleConfirm(); }}
              placeholder="Admin password"
              className="w-full rounded-xl border border-surface-200 py-2.5 pl-10 pr-4 text-sm text-surface-900 placeholder-slate-400 outline-none transition-all focus:border-brand-400 focus:ring-2 focus:ring-brand-100 disabled:cursor-not-allowed disabled:bg-surface-50"
              autoFocus
            />
          </div>

          {error && (
            <div role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700 ring-1 ring-red-100">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 border-t border-surface-200 bg-surface-50 px-6 py-4">
          <button
            type="button"
            onClick={cancel}
            disabled={busy !== null}
            className="rounded-xl px-4 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-surface-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={busy !== null}
            className="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-all hover:bg-red-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy === "checking" ? "Checking..." : busy === "deleting" ? "Deleting..." : "Delete"}
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
