import type { BikeTypeId } from "./bike";
import type { DeliveryCategoryId } from "./delivery-category";

/**
 * Live GPS coordinates for a driver.
 *
 * Canonical Firebase location:
 *   drivers/{driverId}/location = {
 *     lat: number,
 *     lng: number,
 *     updatedAt?: number | string, // epoch ms / epoch s / ISO date
 *     accuracy?: number,           // metres
 *     heading?: number,            // degrees
 *     speed?: number,              // m/s
 *   }
 *
 * The dashboard also tolerates flat aliases (`lat`/`lng`, `latitude`/`longitude`)
 * and `gps` / `lastLocation` objects so any driver app can start sending
 * positions without a migration.
 */
export type DriverLocation = {
  lat: number;
  lng: number;
  accuracy?: number;
  heading?: number;
  speed?: number;
  updatedAt?: number | string;
};

export type Driver = {
  id: string;
  name: string;
  phone: string;
  joinDate?: string;
  appId: string;
  garageId?: string;
  bikeId?: string;
  preferredBikeType?: BikeTypeId;
  deliveryCategoryIds?: DeliveryCategoryId[];
  location?: DriverLocation;
};
