import { BOOKING_STATUSES, type BookingStatus } from "../constants/booking.js";
import { EQUIPMENT_STATUSES, type EquipmentStatus } from "../constants/equipment.js";
import { ROLES, type Role } from "../constants/roles.js";
import { AppError } from "../utils/app-error.js";

const one = (v: unknown) => (Array.isArray(v) ? v[0] : v) as string | undefined;

function int(v: unknown, name: string, fallback: number, max: number) {
  const raw = one(v);
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > max) throw new AppError(400, `Invalid ${name}`);
  return n;
}

function pick<T extends string>(v: unknown, allowed: readonly T[], name: string): T | undefined {
  const raw = one(v);
  if (raw === undefined || raw === "") return undefined;
  if (!allowed.includes(raw as T)) throw new AppError(400, `Invalid ${name}`);
  return raw as T;
}

const search = (v: unknown) => one(v)?.trim().slice(0, 100) || undefined;

export interface UserListQuery {
  page: number;
  limit: number;
  search?: string;
  role?: Role;
}

export function parseUserListQuery(q: Record<string, unknown>): UserListQuery {
  return {
    page: int(q.page, "page", 1, 10_000),
    limit: int(q.limit, "limit", 20, 100),
    search: search(q.search),
    role: pick(q.role, ROLES, "role"),
  };
}

export interface AdminEquipmentQuery {
  page: number;
  limit: number;
  search?: string;
  status?: EquipmentStatus;
}

export function parseAdminEquipmentQuery(q: Record<string, unknown>): AdminEquipmentQuery {
  return {
    page: int(q.page, "page", 1, 10_000),
    limit: int(q.limit, "limit", 20, 100),
    search: search(q.search),
    status: pick(q.status, EQUIPMENT_STATUSES, "status"),
  };
}

function strictBody(body: unknown, allowed: string[]): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new AppError(400, "Request body must be a JSON object");
  const extra = Object.keys(body).filter((k) => !allowed.includes(k));
  if (extra.length) throw new AppError(400, `Unknown field(s): ${extra.join(", ")}`);
  return body as Record<string, unknown>;
}

export function parseRoleUpdate(body: unknown): Role {
  const role = pick(strictBody(body, ["role"]).role, ROLES, "role");
  if (!role) throw new AppError(400, `role must be one of: ${ROLES.join(", ")}`);
  return role;
}

/** Statuses an admin can move a booking to. */
export const ADMIN_BOOKING_TARGETS = ["active", "completed", "cancelled"] as const satisfies readonly BookingStatus[];
export type AdminBookingTarget = (typeof ADMIN_BOOKING_TARGETS)[number];

export function parseBookingStatusUpdate(body: unknown): AdminBookingTarget {
  const status = pick(strictBody(body, ["status"]).status, ADMIN_BOOKING_TARGETS, "status");
  if (!status) throw new AppError(400, `status must be one of: ${ADMIN_BOOKING_TARGETS.join(", ")}`);
  return status;
}

export { BOOKING_STATUSES };
