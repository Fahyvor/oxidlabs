import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import {
  getCountries,
  searchNumbers,
  checkRequirements,
  getRegulatoryProfiles,
  createRegulatoryProfile,
  reserveNumber,
  initializeNumberCheckout,
  verifyNumberOrderPayment,
  listOrders,
  syncOrderStatus,
  listOwnedNumbers,
  updateOwnedNumber,
} from "../controllers/phoneController.js";

const router = express.Router();

router.use(verifyToken);

router.get("/countries", getCountries);
router.get("/search", searchNumbers);
router.get("/requirements", checkRequirements);
router.get("/regulatory-profiles", getRegulatoryProfiles);
router.post("/regulatory-profiles", createRegulatoryProfile);
router.post("/reserve", reserveNumber);
router.post("/orders/checkout", initializeNumberCheckout);
router.post("/orders/verify", verifyNumberOrderPayment);
router.get("/orders", listOrders);
router.post("/orders/:orderId/sync", syncOrderStatus);
router.get("/mine", listOwnedNumbers);
router.patch("/mine/:id", updateOwnedNumber);

export default router;
