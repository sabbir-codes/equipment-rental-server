import { CATEGORIES, RENTAL_TYPES, type Category, type RentalType } from "../constants/equipment.js";
import type { NewEquipmentInput } from "../models/equipment.model.js";
import { AppError } from "../utils/app-error.js";

type Parser<T> = (value: unknown, field: string) => T;

const text =
  (min: number, max: number): Parser<string> =>
  (value, field) => {
    if (typeof value !== "string") throw new AppError(400, `${field} must be a string`);
    const v = value.trim();
    if (v.length < min || v.length > max) {
      throw new AppError(400, `${field} must be between ${min} and ${max} characters`);
    }
    return v;
  };

const oneOf =
  <T extends string>(allowed: readonly T[]): Parser<T> =>
  (value, field) => {
    if (typeof value !== "string" || !allowed.includes(value as T)) {
      throw new AppError(400, `${field} must be one of: ${allowed.join(", ")}`);
    }
    return value as T;
  };

const price: Parser<number> = (value, field) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 1_000_000) {
    throw new AppError(400, `${field} must be a number greater than 0 and at most 1,000,000`);
  }
  if (Math.round(value * 100) / 100 !== value) throw new AppError(400, `${field} can have at most 2 decimal places`);
  return value;
};

const quantity: Parser<number> = (value, field) => {
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > 10_000) {
    throw new AppError(400, `${field} must be a whole number between 0 and 10,000`);
  }
  return value as number;
};

/** Images are uploaded to imgbb; only its CDN is accepted (and allowed by next/image on the client). */
const imgbbUrl: Parser<string> = (value, field) => {
  const v = text(10, 500)(value, field);
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    throw new AppError(400, `${field} must be a valid URL`);
  }
  if (url.protocol !== "https:" || url.hostname !== "i.ibb.co") {
    throw new AppError(400, `${field} must be an imgbb image URL (https://i.ibb.co/...)`);
  }
  return url.toString();
};

/** Every field an owner may set. Anything else is rejected. */
const editableFields = {
  name: text(3, 100),
  description: text(10, 2000),
  category: oneOf<Category>(CATEGORIES),
  location: text(2, 100),
  rentalPrice: price,
  rentalType: oneOf<RentalType>(RENTAL_TYPES),
  availableQuantity: quantity,
  condition: text(2, 50),
  brand: text(1, 50),
  model: text(1, 50),
  image: imgbbUrl,
  terms: text(10, 2000),
} satisfies Record<keyof NewEquipmentInput, Parser<unknown>>;

type EditableField = keyof typeof editableFields;

/** Server-controlled fields a client must never send. */
const PROTECTED_FIELDS = ["status", "rejectionReason", "ownerId", "owner", "_id", "createdAt", "updatedAt"];

function asObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new AppError(400, "Request body must be a JSON object");
  return body as Record<string, unknown>;
}

function rejectUnknownFields(body: Record<string, unknown>) {
  const protectedSent = Object.keys(body).filter((k) => PROTECTED_FIELDS.includes(k));
  if (protectedSent.length) throw new AppError(400, `These fields are set by the server and cannot be sent: ${protectedSent.join(", ")}`);
  const unknown = Object.keys(body).filter((k) => !(k in editableFields));
  if (unknown.length) throw new AppError(400, `Unknown field(s): ${unknown.join(", ")}`);
}

/** POST body: all fields required. Status is always "pending" (set by newEquipmentDoc). */
export function parseCreateEquipment(body: unknown): NewEquipmentInput {
  const b = asObject(body);
  rejectUnknownFields(b);
  const missing = (Object.keys(editableFields) as EditableField[]).filter((k) => b[k] === undefined);
  if (missing.length) throw new AppError(400, `Missing required field(s): ${missing.join(", ")}`);

  const out = {} as Record<EditableField, unknown>;
  for (const key of Object.keys(editableFields) as EditableField[]) out[key] = editableFields[key](b[key], key);
  return out as unknown as NewEquipmentInput;
}

/** PATCH body: any subset of editable fields (at least one). */
export function parseUpdateEquipment(body: unknown): Partial<NewEquipmentInput> {
  const b = asObject(body);
  rejectUnknownFields(b);
  const keys = Object.keys(b) as EditableField[];
  if (keys.length === 0) throw new AppError(400, "Provide at least one field to update");

  const out: Record<string, unknown> = {};
  for (const key of keys) out[key] = editableFields[key](b[key], key);
  return out as Partial<NewEquipmentInput>;
}

export interface StatusUpdate {
  status: "approved" | "rejected";
  reason: string | null;
}

/** Admin moderation body. */
export function parseStatusUpdate(body: unknown): StatusUpdate {
  const b = asObject(body);
  const unknown = Object.keys(b).filter((k) => k !== "status" && k !== "reason");
  if (unknown.length) throw new AppError(400, `Unknown field(s): ${unknown.join(", ")}`);

  const status = oneOf(["approved", "rejected"] as const)(b.status, "status");
  const reason = b.reason === undefined || b.reason === null || b.reason === "" ? null : text(3, 500)(b.reason, "reason");
  return { status, reason: status === "rejected" ? reason : null };
}
