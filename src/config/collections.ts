import type { EquipmentDoc } from "../types/equipment.js";
import { getDB } from "./db.js";

export const collections = {
  equipment: () => getDB().collection<EquipmentDoc>("equipment"),
};
