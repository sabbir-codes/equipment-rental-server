import {
  AVAILABILITY,
  CATEGORIES,
  RENTAL_TYPES,
  SORT_OPTIONS,
  type Availability,
  type Category,
  type RentalType,
  type SortOption,
} from "../constants/equipment.js";
import { AppError } from "../utils/app-error.js";

export interface EquipmentListQuery {
  search?: string;
  category?: Category;
  rentalType?: RentalType;
  availability?: Availability;
  minPrice?: number;
  maxPrice?: number;
  sort: SortOption;
  page: number;
  limit: number;
}

const MAX_LIMIT = 24;
/** Caps the DB skip for absurd page numbers (results are simply empty past the end). */
const MAX_PAGE = 10_000;

function single(value: unknown): string | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
}

function oneOf<T extends string>(name: string, value: unknown, allowed: readonly T[]): T | undefined {
  const v = single(value);
  if (v === undefined) return undefined;
  if (!allowed.includes(v as T)) throw new AppError(400, `Invalid ${name}: ${v}`);
  return v as T;
}

function number(name: string, value: unknown, { min = 0, integer = false } = {}): number | undefined {
  const v = single(value);
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || (integer && !Number.isInteger(n))) {
    throw new AppError(400, `Invalid ${name}: ${v}`);
  }
  return n;
}

/** Validates and normalises GET /api/equipment query params. */
export function parseEquipmentQuery(query: Record<string, unknown>): EquipmentListQuery {
  const search = single(query.search)?.slice(0, 100);
  const minPrice = number("minPrice", query.minPrice);
  const maxPrice = number("maxPrice", query.maxPrice);
  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
    throw new AppError(400, "minPrice cannot be greater than maxPrice");
  }

  return {
    search,
    category: oneOf("category", query.category, CATEGORIES),
    rentalType: oneOf("rentalType", query.rentalType, RENTAL_TYPES),
    availability: oneOf("availability", query.availability, AVAILABILITY),
    minPrice,
    maxPrice,
    sort: oneOf("sort", query.sort, SORT_OPTIONS) ?? "newest",
    page: Math.min(number("page", query.page, { min: 1, integer: true }) ?? 1, MAX_PAGE),
    limit: Math.min(number("limit", query.limit, { min: 1, integer: true }) ?? 9, MAX_LIMIT),
  };
}
