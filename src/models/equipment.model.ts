import { ObjectId } from "mongodb";

import type { Category, RentalType } from "../constants/equipment.js";
import type { EquipmentDoc, PersonSnapshot } from "../types/equipment.js";
import { fromCents, toCents } from "../utils/money.js";

/** Fields read for cards/lists (use as a MongoDB projection). */
export const equipmentSummaryProjection = {
  name: 1,
  image: 1,
  category: 1,
  rentalPriceCents: 1,
  rentalType: 1,
  location: 1,
  availableQuantity: 1,
  createdAt: 1,
} as const;

type SummaryFields = Pick<
  EquipmentDoc,
  "_id" | "name" | "image" | "category" | "rentalPriceCents" | "rentalType" | "location" | "availableQuantity" | "createdAt"
>;

/** API shape for cards (decimal price, string id). */
export function toEquipmentSummary(doc: SummaryFields) {
  return {
    _id: doc._id.toHexString(),
    name: doc.name,
    image: doc.image,
    category: doc.category,
    rentalPrice: fromCents(doc.rentalPriceCents),
    rentalType: doc.rentalType,
    location: doc.location,
    availableQuantity: doc.availableQuantity,
    createdAt: doc.createdAt,
  };
}

/** API shape for the details page. */
export function toEquipmentDetails(doc: EquipmentDoc, extras: { isFavorite: boolean }) {
  return {
    ...toEquipmentSummary(doc),
    description: doc.description,
    condition: doc.condition,
    brand: doc.brand,
    model: doc.model,
    terms: doc.terms,
    status: doc.status,
    rejectionReason: doc.rejectionReason ?? null,
    owner: { id: doc.ownerId, ...doc.owner },
    updatedAt: doc.updatedAt,
    isFavorite: extras.isFavorite,
  };
}

export interface NewEquipmentInput {
  name: string;
  description: string;
  category: Category;
  location: string;
  /** Decimal currency units as entered by the owner; stored as cents. */
  rentalPrice: number;
  rentalType: RentalType;
  availableQuantity: number;
  condition: string;
  brand: string;
  model: string;
  image: string;
  terms: string;
}

/** New listings always start as "pending" and are owned by the authenticated user. */
export function newEquipmentDoc(input: NewEquipmentInput, owner: { id: string } & PersonSnapshot): EquipmentDoc {
  const now = new Date();
  return {
    _id: new ObjectId(),
    ownerId: owner.id,
    owner: { name: owner.name, email: owner.email, image: owner.image ?? null },
    name: input.name,
    description: input.description,
    category: input.category,
    location: input.location,
    rentalPriceCents: toCents(input.rentalPrice),
    rentalType: input.rentalType,
    availableQuantity: input.availableQuantity,
    condition: input.condition,
    brand: input.brand,
    model: input.model,
    image: input.image,
    terms: input.terms,
    status: "pending",
    rejectionReason: null,
    createdAt: now,
    updatedAt: now,
  };
}
