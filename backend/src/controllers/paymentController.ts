import type { Request, Response } from "express";
import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import { env } from "../config/env.js";
import prisma from "../models/prismaClient.js";
import { BachsApiError, bachsService } from "../services/bachsService.js";
import { fulfillPaidPhoneOrder } from "./phoneController.js";

function handlePaymentError(res: Response, error: unknown, fallback: string): void {
  if (error instanceof BachsApiError) {
    res.status(error.status).json({
      success: false,
      error: error.message,
      details: error.details,
    });
    return;
  }
  console.error(fallback, error);
  res.status(500).json({
    success: false,
    error: error instanceof Error ? error.message : fallback,
  });
}

async function creditWalletTopupIdempotently(
  transactionId: string,
  chargeId?: string
): Promise<{ alreadyProcessed: boolean }> {
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.transaction.updateMany({
      where: {
        id: transactionId,
        type: "wallet_topup",
        status: "pending",
      },
      data: {
        status: "successful",
        providerChargeId: chargeId || undefined,
        paidAt: new Date(),
      },
    });

    if (claimed.count === 0) {
      return { alreadyProcessed: true };
    }

    const txn = await tx.transaction.findUnique({ where: { id: transactionId } });
    if (!txn) {
      throw new Error("Transaction missing during wallet topup");
    }

    await tx.user.update({
      where: { id: txn.userId },
      data: {
        nairaBalance: {
          increment: txn.amount,
        },
      },
    });

    return { alreadyProcessed: false };
  });
}

export const getBanks = async (req: Request, res: Response): Promise<void> => {
  try {
    const country = typeof req.query.country === "string" ? req.query.country : "NG";
    const banks = await bachsService.listBanks(country);
    res.json({ success: true, banks });
  } catch (error) {
    handlePaymentError(res, error, "Failed to fetch Nigerian banks");
  }
};

export const resolveBankAccount = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { accountNumber, bankCode, country } = req.body as {
      accountNumber?: string;
      bankCode?: string;
      country?: string;
    };

    if (!accountNumber || !bankCode) {
      res.status(400).json({
        success: false,
        error: "accountNumber and bankCode are required",
      });
      return;
    }

    if (!/^\d{10}$/.test(accountNumber.trim())) {
      res.status(400).json({
        success: false,
        error: "Nigerian bank account number must be 10 digits",
      });
      return;
    }

    const resolved = await bachsService.resolveBankAccount(
      accountNumber.trim(),
      bankCode.trim(),
      country || "NG"
    );

    res.json({ success: true, account: resolved });
  } catch (error) {
    handlePaymentError(res, error, "Failed to resolve bank account");
  }
};

export const listNairaAccounts = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, error: "Unauthorized" });
      return;
    }

    const accounts = await prisma.nairaBankDetail.findMany({
      where: { userId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    });

    res.json({ success: true, accounts });
  } catch (error) {
    handlePaymentError(res, error, "Failed to fetch Naira bank details");
  }
};

export const saveNairaAccount = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, error: "Unauthorized" });
      return;
    }

    const { bankCode, bankName, accountNumber, accountName, isDefault } = req.body as {
      bankCode?: string;
      bankName?: string;
      accountNumber?: string;
      accountName?: string;
      isDefault?: boolean;
    };

    if (!bankCode || !bankName || !accountNumber) {
      res.status(400).json({
        success: false,
        error: "bankCode, bankName, and accountNumber are required",
      });
      return;
    }

    const cleanAcct = accountNumber.trim();
    if (!/^\d{10}$/.test(cleanAcct)) {
      res.status(400).json({
        success: false,
        error: "Nigerian bank account number must be 10 digits",
      });
      return;
    }

    // Resolve account name via Bachs to verify ownership/validity
    let verifiedName = accountName?.trim() || "";
    try {
      const resolved = await bachsService.resolveBankAccount(
        cleanAcct,
        bankCode.trim(),
        "NG"
      );
      verifiedName = resolved.accountName;
    } catch (resolveErr) {
      if (!verifiedName) {
        handlePaymentError(res, resolveErr, "Failed to verify bank account");
        return;
      }
    }

    // Register payout destination on Bachs
    const dest = await bachsService.createPayoutDestination({
      bankCode: bankCode.trim(),
      accountNumber: cleanAcct,
      accountName: verifiedName,
      currency: "NGN",
    });

    const saved = await prisma.$transaction(async (tx) => {
      if (isDefault) {
        await tx.nairaBankDetail.updateMany({
          where: { userId },
          data: { isDefault: false },
        });
      }

      return tx.nairaBankDetail.upsert({
        where: {
          userId_bankCode_accountNumber: {
            userId,
            bankCode: bankCode.trim(),
            accountNumber: cleanAcct,
          },
        },
        update: {
          bankName: bankName.trim(),
          accountName: verifiedName,
          bachsDestinationId: dest.destinationId,
          destinationStatus: dest.status,
          verified: true,
          ...(typeof isDefault === "boolean" ? { isDefault } : {}),
        },
        create: {
          userId,
          bankCode: bankCode.trim(),
          bankName: bankName.trim(),
          accountNumber: cleanAcct,
          accountName: verifiedName,
          currency: "NGN",
          bachsDestinationId: dest.destinationId,
          destinationStatus: dest.status,
          verified: true,
          isDefault: Boolean(isDefault),
        },
      });
    });

    res.status(201).json({ success: true, account: saved });
  } catch (error) {
    handlePaymentError(res, error, "Failed to save Naira bank account");
  }
};

export const deleteNairaAccount = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.id;
    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!userId) {
      res.status(401).json({ success: false, error: "Unauthorized" });
      return;
    }

    const existing = await prisma.nairaBankDetail.findFirst({
      where: { id, userId },
    });

    if (!existing) {
      res.status(404).json({ success: false, error: "Naira bank detail not found" });
      return;
    }

    await prisma.nairaBankDetail.delete({ where: { id: existing.id } });
    res.json({ success: true, message: "Bank account removed" });
  } catch (error) {
    handlePaymentError(res, error, "Failed to delete Naira bank account");
  }
};

export const getWalletSummary = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, error: "Unauthorized" });
      return;
    }

    const [user, transactions, accounts] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, email: true, name: true, nairaBalance: true },
      }),
      prisma.transaction.findMany({
        where: { userId },
        include: { bankDetail: true },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.nairaBankDetail.findMany({
        where: { userId },
        orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
      }),
    ]);

    if (!user) {
      res.status(404).json({ success: false, error: "User not found" });
      return;
    }

    res.json({
      success: true,
      wallet: {
        currency: "NGN",
        balance: Number(user.nairaBalance),
        payoutFeeNgn: env.bachsNgnPayoutFee,
        usdToNgnRate: env.usdToNgnRate,
      },
      accounts,
      transactions: transactions.map((t) => ({
        ...t,
        amount: Number(t.amount),
        fee: Number(t.fee),
      })),
    });
  } catch (error) {
    handlePaymentError(res, error, "Failed to load Naira wallet summary");
  }
};

export const initializeWalletTopup = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.id;
    const userEmail = req.user?.email;
    if (!userId || !userEmail) {
      res.status(401).json({ success: false, error: "Unauthorized" });
      return;
    }

    const { amountNgn } = req.body as { amountNgn?: number | string };
    const parsedAmount = Number(amountNgn || 0);
    if (!Number.isFinite(parsedAmount) || parsedAmount < 100) {
      res.status(400).json({
        success: false,
        error: "Top-up amount must be at least ₦100",
      });
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      res.status(404).json({ success: false, error: "User not found" });
      return;
    }

    const reference = `TOP-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const transaction = await prisma.transaction.create({
      data: {
        userId,
        type: "wallet_topup",
        status: "pending",
        amount: new Prisma.Decimal(parsedAmount.toFixed(2)),
        currency: "NGN",
        provider: "bachs",
        providerTransactionId: reference,
        narration: `Naira wallet top-up of ₦${parsedAmount.toLocaleString()}`,
      },
    });

    const frontendBase = env.frontendUrl.replace(/\/$/, "");
    const callbackUrl = `${frontendBase}/phone-numbers/payment/callback?topup_tx=${encodeURIComponent(
      transaction.id
    )}`;

    try {
      const session = await bachsService.createCheckoutSession({
        amountNgn: parsedAmount,
        customerEmail: userEmail,
        customerName: user.name || "OxidLabs User",
        successUrl: callbackUrl,
        cancelUrl: `${callbackUrl}&status=cancelled`,
        metadata: {
          type: "wallet_topup",
          user_id: userId,
          transaction_id: transaction.id,
          reference,
        },
      });

      await prisma.transaction.update({
        where: { id: transaction.id },
        data: { providerCheckoutId: session.checkoutId },
      });

      res.json({
        success: true,
        data: {
          transactionId: transaction.id,
          reference,
          checkoutId: session.checkoutId,
          authorizationUrl: session.checkoutUrl,
          amountNgn: parsedAmount,
        },
      });
    } catch (bachsErr) {
      const msg =
        bachsErr instanceof Error ? bachsErr.message : "Failed to initialize topup";
      await prisma.transaction.update({
        where: { id: transaction.id },
        data: { status: "failed", failureReason: msg },
      });
      handlePaymentError(res, bachsErr, "Failed to initialize Bachs wallet top-up");
    }
  } catch (error) {
    handlePaymentError(res, error, "Failed to initialize Naira wallet top-up");
  }
};

export const verifyWalletTopup = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, error: "Unauthorized" });
      return;
    }

    const { transactionId, checkoutId } = req.body as {
      transactionId?: string;
      checkoutId?: string;
    };

    const txn = await prisma.transaction.findFirst({
      where: {
        userId,
        type: "wallet_topup",
        ...(transactionId ? { id: transactionId } : {}),
        ...(checkoutId ? { providerCheckoutId: checkoutId } : {}),
      },
    });

    if (!txn) {
      res.status(404).json({ success: false, error: "Top-up transaction not found" });
      return;
    }

    if (txn.status === "successful") {
      const user = await prisma.user.findUnique({ where: { id: userId } });
      res.json({
        success: true,
        alreadyProcessed: true,
        nairaBalance: Number(user?.nairaBalance || 0),
        transaction: { ...txn, amount: Number(txn.amount), fee: Number(txn.fee) },
      });
      return;
    }

    const targetCheckoutId = checkoutId || txn.providerCheckoutId;
    if (!targetCheckoutId) {
      res.status(400).json({ success: false, error: "Missing checkout ID" });
      return;
    }

    const session = await bachsService.getCheckoutSession(targetCheckoutId);
    const paidStates = new Set(["succeeded", "completed", "paid", "complete"]);
    if (!paidStates.has(session.status)) {
      res.status(202).json({
        success: false,
        pending: true,
        paymentStatus: session.status,
      });
      return;
    }

    const result = await creditWalletTopupIdempotently(txn.id, session.chargeId);
    const user = await prisma.user.findUnique({ where: { id: userId } });

    res.json({
      success: true,
      alreadyProcessed: result.alreadyProcessed,
      nairaBalance: Number(user?.nairaBalance || 0),
      message: "Naira wallet topped up successfully.",
    });
  } catch (error) {
    handlePaymentError(res, error, "Failed to verify wallet top-up");
  }
};

export const createNairaPayout = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, error: "Unauthorized" });
      return;
    }

    const { bankDetailId, amountNgn, narration } = req.body as {
      bankDetailId?: string;
      amountNgn?: number | string;
      narration?: string;
    };

    const amount = Number(amountNgn || 0);
    if (!Number.isFinite(amount) || amount < 100) {
      res.status(400).json({
        success: false,
        error: "Payout amount must be at least ₦100",
      });
      return;
    }

    if (!bankDetailId) {
      res.status(400).json({
        success: false,
        error: "Select a verified Naira bank detail for payout",
      });
      return;
    }

    const bankDetail = await prisma.nairaBankDetail.findFirst({
      where: { id: bankDetailId, userId },
    });

    if (!bankDetail || !bankDetail.bachsDestinationId) {
      res.status(404).json({
        success: false,
        error: "Verified Bachs Naira payout destination not found",
      });
      return;
    }

    const fee = env.bachsNgnPayoutFee;
    const totalDebit = amount + fee;
    const reference = `PAYOUT-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;

    // Atomically check & debit Naira balance BEFORE calling Bachs Payouts API
    const payoutTx = await prisma.$transaction(async (tx) => {
      const debited = await tx.user.updateMany({
        where: {
          id: userId,
          nairaBalance: {
            gte: new Prisma.Decimal(totalDebit.toFixed(2)),
          },
        },
        data: {
          nairaBalance: {
            decrement: new Prisma.Decimal(totalDebit.toFixed(2)),
          },
        },
      });

      if (debited.count === 0) {
        throw new Error("INSUFFICIENT_BALANCE");
      }

      return tx.transaction.create({
        data: {
          userId,
          bankDetailId: bankDetail.id,
          type: "naira_payout",
          status: "pending",
          amount: new Prisma.Decimal(amount.toFixed(2)),
          fee: new Prisma.Decimal(fee.toFixed(2)),
          currency: "NGN",
          provider: "bachs",
          providerTransactionId: reference,
          narration:
            narration?.trim() ||
            `Payout to ${bankDetail.bankName} (${bankDetail.accountNumber})`,
        },
      });
    }).catch((err) => {
      if (err instanceof Error && err.message === "INSUFFICIENT_BALANCE") {
        return null;
      }
      throw err;
    });

    if (!payoutTx) {
      res.status(400).json({
        success: false,
        error: `Insufficient Naira balance. Total required including ₦${fee} fee is ₦${totalDebit.toLocaleString()}.`,
      });
      return;
    }

    try {
      const payout = await bachsService.createPayout({
        destinationId: bankDetail.bachsDestinationId,
        amountNgn: amount,
        reference,
        narration: payoutTx.narration || undefined,
        idempotencyKey: payoutTx.id,
      });

      const mappedStatus =
        payout.status === "completed" || payout.status === "paid"
          ? "successful"
          : payout.status === "failed"
          ? "failed"
          : "processing";

      const updatedTx = await prisma.transaction.update({
        where: { id: payoutTx.id },
        data: {
          providerPayoutId: payout.payoutId,
          status: mappedStatus,
          metadata: payout.raw as Prisma.InputJsonValue,
          ...(mappedStatus === "successful" ? { paidAt: new Date() } : {}),
        },
      });

      const updatedUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { nairaBalance: true },
      });

      res.json({
        success: true,
        payout: {
          ...updatedTx,
          amount: Number(updatedTx.amount),
          fee: Number(updatedTx.fee),
        },
        nairaBalance: Number(updatedUser?.nairaBalance || 0),
        message: "Naira payout initiated via Bachs.",
      });
    } catch (bachsErr) {
      const failureReason =
        bachsErr instanceof Error ? bachsErr.message : "Bachs payout failed";

      // Roll back debited balance if synchronous API call failed
      await prisma.$transaction(async (tx) => {
        await tx.transaction.update({
          where: { id: payoutTx.id },
          data: { status: "failed", failureReason },
        });
        await tx.user.update({
          where: { id: userId },
          data: {
            nairaBalance: {
              increment: new Prisma.Decimal(totalDebit.toFixed(2)),
            },
          },
        });
      });

      handlePaymentError(res, bachsErr, "Failed to initiate Naira payout");
    }
  } catch (error) {
    handlePaymentError(res, error, "Failed to process Naira payout");
  }
};

export const handleBachsWebhook = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const rawBody =
      (req as Request & { rawBody?: string }).rawBody ||
      JSON.stringify(req.body || {});
    const signatureHeader =
      (req.headers["x-bachs-signature-v2"] as string | undefined) ||
      (req.headers["x-bachs-signature"] as string | undefined);

    if (
      env.bachsWebhookSecret &&
      !bachsService.verifyWebhookSignature(rawBody, signatureHeader)
    ) {
      res.status(401).json({ success: false, error: "Invalid webhook signature" });
      return;
    }

    const event = (
      typeof req.body === "object" && req.body !== null
        ? req.body
        : JSON.parse(rawBody)
    ) as {
      id?: string;
      type?: string;
      data?: {
        checkout_id?: string;
        charge_id?: string;
        payout_id?: string;
        id?: string;
        destination_id?: string;
        failure_reason?: string;
      };
    };

    const eventType = event.type || "";
    const data = event.data || {};

    if (eventType === "collection.succeeded") {
      const checkoutId = data.checkout_id;
      const chargeId = data.charge_id;
      if (checkoutId) {
        const order = await prisma.phoneNumberOrder.findUnique({
          where: { bachsCheckoutId: checkoutId },
        });
        if (order) {
          await fulfillPaidPhoneOrder(order.id, chargeId);
        } else {
          const topupTx = await prisma.transaction.findFirst({
            where: {
              providerCheckoutId: checkoutId,
              type: "wallet_topup",
            },
          });
          if (topupTx) {
            await creditWalletTopupIdempotently(topupTx.id, chargeId);
          }
        }
      }
    } else if (eventType === "payout.paid" || eventType === "payout.completed") {
      const payoutId = data.payout_id || data.id;
      if (payoutId) {
        await prisma.transaction.updateMany({
          where: {
            providerPayoutId: payoutId,
            type: "naira_payout",
            status: { in: ["pending", "processing"] },
          },
          data: {
            status: "successful",
            paidAt: new Date(),
          },
        });
      }
    } else if (eventType === "payout.failed") {
      const payoutId = data.payout_id || data.id;
      if (payoutId) {
        await prisma.$transaction(async (tx) => {
          const txn = await tx.transaction.findUnique({
            where: { providerPayoutId: payoutId },
          });
          if (!txn || txn.status === "failed" || txn.status === "refunded") {
            return;
          }
          const claimed = await tx.transaction.updateMany({
            where: {
              id: txn.id,
              status: { in: ["pending", "processing"] },
            },
            data: {
              status: "failed",
              failureReason: data.failure_reason || "Payout failed at bank rail",
            },
          });
          if (claimed.count > 0) {
            const refundTotal = Number(txn.amount) + Number(txn.fee);
            await tx.user.update({
              where: { id: txn.userId },
              data: {
                nairaBalance: {
                  increment: new Prisma.Decimal(refundTotal.toFixed(2)),
                },
              },
            });
          }
        });
      }
    } else if (
      eventType === "payout_destination.approved" ||
      eventType === "payout_destination.rejected"
    ) {
      const destId = data.destination_id || data.id;
      if (destId) {
        await prisma.nairaBankDetail.updateMany({
          where: { bachsDestinationId: destId },
          data: {
            destinationStatus:
              eventType === "payout_destination.approved" ? "approved" : "rejected",
          },
        });
      }
    }

    res.status(200).send("OK");
  } catch (error) {
    console.error("Bachs webhook error:", error);
    res.status(500).json({ success: false, error: "Webhook processing error" });
  }
};
