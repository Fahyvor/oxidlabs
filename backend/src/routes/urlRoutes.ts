import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import { shortenUrl, redirectUrl } from "../controllers/urlController.js";

const router = express.Router();

router.post("/shorten", verifyToken, shortenUrl);
router.get("/:code", redirectUrl);

export default router;
