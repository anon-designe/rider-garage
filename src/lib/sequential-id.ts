import { get, ref, runTransaction } from "firebase/database";
import { db } from "@/lib/firebase";

/**
 * Sequential ID helpers.
 *
 * IDs are persisted counters under `_meta/idCounters` so that deleting a
 * record never frees its ID for reuse. Reusing IDs is dangerous because
 * attendance records, bikes/drivers and other references are keyed by
 * driver/garage IDs — a new record with an old ID would silently inherit
 * another record's history.
 */
const COUNTERS_PATH = "_meta/idCounters";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function numericSuffix(id: string, prefix: string): number | null {
  const match = id.match(new RegExp(`^${escapeRegExp(prefix)}-(\\d+)$`));
  if (!match) return null;
  const value = Number.parseInt(match[1], 10);
  return Number.isFinite(value) ? value : null;
}

function formatId(prefix: string, value: number): string {
  return `${prefix}-${String(value).padStart(3, "0")}`;
}

function maxUsed(prefix: string, existingIds: string[]): number {
  let max = 0;
  for (const id of existingIds) {
    const value = numericSuffix(id, prefix);
    if (value !== null && value > max) max = value;
  }
  return max;
}

/** Synchronous fallback used for the initial render / when Firebase is unreachable. */
export function nextIdFromExisting(prefix: string, existingIds: string[]): string {
  let next = maxUsed(prefix, existingIds) + 1;
  while (existingIds.includes(formatId(prefix, next))) next++;
  return formatId(prefix, next);
}

/** Read the next unused ID without consuming it (for modal previews). */
export async function peekNextId(prefix: string, counterKey: string, existingIds: string[]): Promise<string> {
  try {
    const snap = await get(ref(db, `${COUNTERS_PATH}/${counterKey}`));
    const stored = typeof snap.val() === "number" ? snap.val() : 0;
    let next = Math.max(stored, maxUsed(prefix, existingIds)) + 1;
    while (existingIds.includes(formatId(prefix, next))) next++;
    return formatId(prefix, next);
  } catch {
    return nextIdFromExisting(prefix, existingIds);
  }
}

/** Atomically allocate the next ID, never reusing IDs of deleted records. */
export async function allocateNextId(prefix: string, counterKey: string, existingIds: string[]): Promise<string> {
  const counterRef = ref(db, `${COUNTERS_PATH}/${counterKey}`);
  const maxExisting = maxUsed(prefix, existingIds);

  try {
    let result = await runTransaction(counterRef, (current) => {
      const stored = typeof current === "number" ? current : 0;
      return Math.max(stored, maxExisting) + 1;
    });
    if (!result.committed) return nextIdFromExisting(prefix, existingIds);

    let next = Number(result.snapshot.val());
    while (existingIds.includes(formatId(prefix, next))) {
      result = await runTransaction(counterRef, (current) => {
        const stored = typeof current === "number" ? current : 0;
        return Math.max(stored, next) + 1;
      });
      if (!result.committed) return nextIdFromExisting(prefix, existingIds);
      next = Number(result.snapshot.val());
    }
    return formatId(prefix, next);
  } catch {
    return nextIdFromExisting(prefix, existingIds);
  }
}

/**
 * Reject a custom numeric ID that was already handed out in the past.
 * Prevents a user from manually re-entering the ID of a deleted record and
 * resurrecting its old references.
 */
export async function assertCustomIdUsable(
  prefix: string,
  counterKey: string,
  id: string,
): Promise<void> {
  const value = numericSuffix(prefix, id);
  if (value === null) return;
  let used = 0;
  try {
    const snap = await get(ref(db, `${COUNTERS_PATH}/${counterKey}`));
    used = typeof snap.val() === "number" ? snap.val() : 0;
  } catch {
    return;
  }
  if (used > 0 && value <= used) {
    throw new Error(
      `ID "${id}" was used before and cannot be reused. Please choose a new ID.`,
    );
  }
}

/** Record a custom/removed ID so its number is never handed out again. */
export async function reserveId(prefix: string, counterKey: string, id: string): Promise<void> {
  const value = numericSuffix(id, prefix);
  if (value === null) return;
  try {
    await runTransaction(ref(db, `${COUNTERS_PATH}/${counterKey}`), (current) => {
      const stored = typeof current === "number" ? current : 0;
      return Math.max(stored, value);
    });
  } catch {
    // Best-effort: never block the actual record operation because of the counter.
  }
}
