export const CATEGORIES = [
  "construction",
  "photography",
  "vehicles",
  "agriculture",
  "electronics",
  "event",
] as const;

/** Display names (kept in sync with the client's config/categories.ts) — used for search. */
export const CATEGORY_LABELS: Record<(typeof CATEGORIES)[number], string> = {
  construction: "Construction Equipment",
  photography: "Photography Equipment",
  vehicles: "Vehicles & Transportation",
  agriculture: "Agriculture Equipment",
  electronics: "Electronics",
  event: "Event Equipment",
};

export const RENTAL_TYPES = ["daily", "weekly", "monthly"] as const;
export const EQUIPMENT_STATUSES = ["pending", "approved", "rejected"] as const;
export const AVAILABILITY = ["available", "unavailable"] as const;
export const SORT_OPTIONS = ["newest", "price_asc", "price_desc"] as const;

export type Category = (typeof CATEGORIES)[number];
export type RentalType = (typeof RENTAL_TYPES)[number];
export type EquipmentStatus = (typeof EQUIPMENT_STATUSES)[number];
export type Availability = (typeof AVAILABILITY)[number];
export type SortOption = (typeof SORT_OPTIONS)[number];
