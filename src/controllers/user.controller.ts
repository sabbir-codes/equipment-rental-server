import type { RequestHandler } from "express";

import { listUsers, setUserRole } from "../services/user.service.js";
import { parseRoleUpdate, parseUserListQuery } from "../validators/admin.js";

export const getUsers: RequestHandler = async (req, res) => {
  const data = await listUsers(parseUserListQuery(req.query as Record<string, unknown>));
  res.json({ success: true, data });
};

export const patchUserRole: RequestHandler = async (req, res) => {
  const data = await setUserRole(req.user!.id, String(req.params.id), parseRoleUpdate(req.body));
  res.json({ success: true, message: `Role changed to ${data.role}`, data });
};
