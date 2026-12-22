import { get, ref, update } from "firebase/database";
import { db } from "@/lib/firebase";

/**
 * Update a record only if it still exists.
 *
 * Firebase's `update()` creates missing nodes, so updating a dangling foreign
 * key (e.g. `bikes/GHOST/driverId = null`) would silently create a malformed
 * record with no required fields and crash list/report views. Always use this
 * helper when touching a record that is only referenced by ID.
 */
export async function updateIfExists(
  path: string,
  changes: Record<string, unknown>,
): Promise<boolean> {
  const targetRef = ref(db, path);
  const snapshot = await get(targetRef);
  if (!snapshot.exists()) return false;
  await update(targetRef, changes);
  return true;
}
