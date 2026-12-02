import type { ObjectId } from "mongodb";

export type BookingStatus = "pending" | "confirmed" | "active" | "completed" | "cancelled";
export type PaymentStatus = "unpaid" | "paid" | "failed" | "refunded";

export interface BookingDoc {
  _id?: ObjectId;
  equipmentId: ObjectId;
  customerId: string;
  ownerId: string;
  startDate: Date;
  endDate: Date;
  quantity: number;
  totalAmount: number;
  bookingStatus: BookingStatus;
  paymentStatus: PaymentStatus;
  createdAt: Date;
}

export interface FavoriteDoc {
  _id?: ObjectId;
  userId: string;
  equipmentId: ObjectId;
  createdAt: Date;
}
