import { Router } from "express";

import { deleteFavorite, getMyFavorites, postFavorite } from "../controllers/favorite.controller.js";
import { verifyRenter, verifyToken } from "../middlewares/auth.js";

const router = Router();

// Customers only
router.use(verifyToken, verifyRenter);
router.get("/", getMyFavorites);
router.post("/", postFavorite);
router.delete("/:equipmentId", deleteFavorite);

export default router;
