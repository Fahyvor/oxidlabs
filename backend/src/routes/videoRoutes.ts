import express from "express";
import { getVideoInfo, downloadVideo } from "../controllers/videoController.js";
import verifyToken from "../middleware/verifyToken.js";

const router = express.Router();

router.get("/info", verifyToken, getVideoInfo);
router.get("/download", downloadVideo);

export default router;
