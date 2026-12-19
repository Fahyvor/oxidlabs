import express from "express";
import {
  googleRedirect,
  googleCallback,
  getCurrentUser,
  getAllUsers,
} from "../controllers/authController.js";
import verifyToken from "../middleware/verifyToken.js";

const router = express.Router();

router.get("/google", googleRedirect);
router.get("/google/callback", googleCallback);
router.get("/me", verifyToken, getCurrentUser);
router.get("/users/all-users", verifyToken, getAllUsers);

export default router;
