"use client";

import { useEffect, useRef } from "react";
import { ref, onValue, query, orderByChild, limitToLast, db } from "@/lib/rtdb";
import { useDrivers } from "@/contexts/drivers-context";
import { useAuth } from "@/contexts/auth-context";
import { useToast } from "@/components/ui/toast";
import { useNotifications } from "@/contexts/notifications-context";
import type { AttendanceRecord } from "@/types/attendance";
import { notifyDriverMovement } from "@/lib/driver-movement-notify";
import {
  getDriverGarageId,
  shouldNotifyUserForDriverGarage,
} from "@/lib/notification-scope";
import {
  isAttendanceNotificationSuppressed,
  markAttendanceNotificationHandled,
} from "@/lib/attendance-notification-suppress";

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function driverName(drivers: { id: string; name: string }[], driverId: string) {
  return drivers.find((d) => d.id === driverId)?.name ?? driverId;
}

export function AttendanceNotificationListener() {
  const { drivers } = useDrivers();
  const { user } = useAuth();
  const { toast } = useToast();
  const { addNotification } = useNotifications();
  const prevRecordsRef = useRef<Map<string, AttendanceRecord>>(new Map());
  const initializedRef = useRef(false);
  const driversRef = useRef(drivers);
  const userRef = useRef(user);
  const toastRef = useRef(toast);
  const addNotificationRef = useRef(addNotification);

  useEffect(() => {
    driversRef.current = drivers;
  }, [drivers]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  useEffect(() => {
    addNotificationRef.current = addNotification;
  }, [addNotification]);

  useEffect(() => {
    // Only watch the most recent records instead of streaming the entire
    // attendance history to every browser tab.
    const attRef = query(
      ref(db, "attendance"),
      orderByChild("clockIn"),
      limitToLast(200),
    );

    const unsub = onValue(attRef, (snap) => {
      const data = snap.val() as Record<string, Omit<AttendanceRecord, "id">> | null;
      const current = new Map<string, AttendanceRecord>();

      if (data) {
        for (const [id, record] of Object.entries(data)) {
          current.set(id, { ...record, id });
        }
      }

      if (!initializedRef.current) {
        prevRecordsRef.current = current;
        initializedRef.current = true;
        return;
      }

      const names = driversRef.current;
      const currentUser = userRef.current;
      if (!currentUser) return;

      for (const [id, record] of current) {
        if (
          !prevRecordsRef.current.has(id) &&
          !isAttendanceNotificationSuppressed(id, "exit")
        ) {
          const garageId = getDriverGarageId(names, record.driverId);
          if (!shouldNotifyUserForDriverGarage(currentUser, garageId)) continue;
          if (!markAttendanceNotificationHandled(id, "exit")) continue;

          notifyDriverMovement({
            kind: "exit",
            driverId: record.driverId,
            driverName: driverName(names, record.driverId),
            time: formatTime(record.clockIn),
            recordId: id,
            toast: toastRef.current,
            addNotification: addNotificationRef.current,
          });
        }
      }

      for (const [id, record] of current) {
        const prev = prevRecordsRef.current.get(id);
        if (
          prev &&
          !prev.clockOut &&
          record.clockOut &&
          !isAttendanceNotificationSuppressed(id, "entry")
        ) {
          const garageId = getDriverGarageId(names, record.driverId);
          if (!shouldNotifyUserForDriverGarage(currentUser, garageId)) continue;
          if (!markAttendanceNotificationHandled(id, "entry")) continue;

          notifyDriverMovement({
            kind: "entry",
            driverId: record.driverId,
            driverName: driverName(names, record.driverId),
            time: formatTime(record.clockOut),
            recordId: id,
            toast: toastRef.current,
            addNotification: addNotificationRef.current,
          });
        }
      }

      prevRecordsRef.current = current;
    });

    return () => unsub();
  }, []);

  return null;
}
