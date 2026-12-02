import { ObjectId } from "mongodb";

import { AppError } from "./app-error.js";

export function toObjectId(value: unknown, name = "id"): ObjectId {
  if (typeof value !== "string" || !ObjectId.isValid(value) || value.length !== 24) {
    throw new AppError(400, `Invalid ${name}`);
  }
  return new ObjectId(value);
}
