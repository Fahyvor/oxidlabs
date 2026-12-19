import express from "express";
import verifyToken from "../middleware/verifyToken.js";
import {
  getBanks,
  resolveBankAccount,
  listNairaAccounts,
  saveNairaAccount,
  deleteNairaAccount,
  getWalletSummary,
  initializeWalletTopup,
  verifyWalletTopup,
  createNairaPayout,
  handleBachsWebhook,
} from "../controllers/paymentController.js";

const router = express.Router();

// Public webhook endpoint (signature-verified via X-Bachs-Signature-V2)
router.post("/webhook", handleBachsWebhook);

// Authenticated Naira & Bachs endpoints
router.get("/banks", verifyToken, getBanks);
router.post("/resolve-account", verifyToken, resolveBankAccount);
router.get("/naira-accounts", verifyToken, listNairaAccounts);
router.post("/naira-accounts", verifyToken, saveNairaAccount);
router.delete("/naira-accounts/:id", verifyToken, deleteNairaAccount);
router.get("/wallet", verifyToken, getWalletSummary);
router.post("/wallet/topup", verifyToken, initializeWalletTopup);
router.post("/wallet/verify", verifyToken, verifyWalletTopup);
router.post("/payouts", verifyToken, createNairaPayout);

export default router;
