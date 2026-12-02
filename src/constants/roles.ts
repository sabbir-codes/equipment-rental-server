export const ROLES = ["customer", "owner", "admin"] as const;
export type Role = (typeof ROLES)[number];
