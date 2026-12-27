import { ref, set, update, remove, db } from "@/lib/rtdb";
import type { AttendanceRecord } from "@/types/attendance";

function stripUndefined<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined)
  ) as Partial<T>;
}

export async function addAttendanceRecord(
  record: Omit<AttendanceRecord, "id">,
  customId?: string
): Promise<string> {
  if (customId) {
    await set(ref(db, `attendance/${customId}`), stripUndefined(record));
    return customId;
  }

  const newId = `att_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  await set(ref(db, `attendance/${newId}`), stripUndefined(record));
  return newId;
}

export async function updateAttendanceRecord(
  id: string,
  changes: Partial<Omit<AttendanceRecord, "id">>
): Promise<void> {
  await update(ref(db, `attendance/${id}`), stripUndefined(changes));
}

export async function deleteAttendanceRecord(id: string): Promise<void> {
  await remove(ref(db, `attendance/${id}`));
}
