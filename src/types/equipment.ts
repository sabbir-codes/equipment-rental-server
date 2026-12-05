import type { ObjectId } from "mongodb";

import type { Category, EquipmentStatus, RentalType } from "../constants/equipment.js";

/** Display snapshot of a person at write time (avoids a lookup on every list/table). */
export interface PersonSnapshot {
  name: string;
  email: string;
  image?: string | null;
}

/** `equipment` collection. */
export interface EquipmentDoc {
  _id: ObjectId;
  /** Better Auth user id of the listing owner — the field ownership checks use. */
  ownerId: string;
  owner: PersonSnapshot;
  name: string;
  description: string;
  category: Category;
  location: string;
  /** Price per rental period, integer cents. */
  rentalPriceCents: number;
  rentalType: RentalType;
  /** Total units the owner has; per-date availability subtracts reserving bookings. */
  availableQuantity: number;
  condition: string;
  brand: string;
  model: string;
  image: string;
  terms: string;
  status: EquipmentStatus;
  /** Set by an admin when status is "rejected". */
  rejectionReason?: string | null;
  /** Internal: touched inside booking transactions to serialize reservations per item. */
  bookingLock?: ObjectId;
  createdAt: Date;
  updatedAt: Date;
}
