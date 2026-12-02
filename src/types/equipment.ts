import type { ObjectId } from "mongodb";

import type { Category, EquipmentStatus, RentalType } from "../constants/equipment.js";

export interface EquipmentDoc {
  _id?: ObjectId;
  name: string;
  description: string;
  category: Category;
  location: string;
  rentalPrice: number;
  rentalType: RentalType;
  availableQuantity: number;
  condition: string;
  brand: string;
  model: string;
  image: string;
  terms: string;
  status: EquipmentStatus;
  owner: { id: string; name: string; email: string; image?: string };
  createdAt: Date;
  updatedAt: Date;
}
