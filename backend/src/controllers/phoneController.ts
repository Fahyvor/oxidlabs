import type { Request, Response } from "express";
import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import { env } from "../config/env.js";
import prisma from "../models/prismaClient.js";
import {
  TelnyxApiError,
  telnyxService,
  type TelnyxAvailableNumber,
} from "../services/telnyxService.js";
import { BachsApiError, bachsService } from "../services/bachsService.js";
import { calculateNumberNairaPrice } from "../utils/pricing.js";

const FALLBACK_COUNTRIES = [
  { country_code: "US", country_name: "United States", features: ["voice", "sms", "mms"] },
  { country_code: "GB", country_name: "United Kingdom", features: ["voice", "sms"] },
  { country_code: "CA", country_name: "Canada", features: ["voice", "sms", "mms"] },
  { country_code: "DE", country_name: "Germany", features: ["voice", "sms"] },
  { country_code: "FR", country_name: "France", features: ["voice", "sms"] },
  { country_code: "NL", country_name: "Netherlands", features: ["voice", "sms"] },
  { country_code: "AU", country_name: "Australia", features: ["voice", "sms"] },
  { country_code: "NG", country_name: "Nigeria", features: ["voice"] },
  { country_code: "IE", country_name: "Ireland", features: ["voice", "sms"] },
  { country_code: "ES", country_name: "Spain", features: ["voice"] },
  { country_code: "IT", country_name: "Italy", features: ["voice"] },
  { country_code: "SG", country_name: "Singapore", features: ["voice"] },
  { country_code: "JP", country_name: "Japan", features: ["voice"] },
  { country_code: "BR", country_name: "Brazil", features: ["voice"] },
  { country_code: "ZA", country_name: "South Africa", features: ["voice"] },
];

function extractRegion(
  regions: TelnyxAvailableNumber["region_information"],
  type: string
): string | null {
  if (!Array.isArray(regions)) return null;
  const match = regions.find((r) => r.region_type === type);
  return match?.region_name || null;
}

function normalizeFeatures(
  features?: TelnyxAvailableNumber["features"]
): string[] {
  if (!Array.isArray(features)) return [];
  return features
    .map((f) => (typeof f === "string" ? f : f.name))
    .filter((f): f is string => Boolean(f));
}

function handleControllerError(res: Response, error: unknown, fallback: string): void {
  if (error instanceof TelnyxApiError || error instanceof BachsApiError) {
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

/**
 * Atomically transition an order from awaiting_payment -> provisioning
 * and execute the Telnyx POST /v2/number_orders purchase.
 * If Telnyx fails after payment was captured, refunds the user's Naira balance automatically.
 */
export async function fulfillPaidPhoneOrder(
  orderId: string,
  chargeId?: string
): Promise<{
  alreadyProcessed: boolean;
  order: Awaited<ReturnType<typeof prisma.phoneNumberOrder.findUnique>>;
}> {
  const existing = await prisma.phoneNumberOrder.findUnique({
    where: { id: orderId },
  });

  if (!existing) {
    throw new Error("Phone number order not found");
  }

  if (existing.status === "active" || existing.status === "pending_requirements") {
    return { alreadyProcessed: true, order: existing };
  }

  // Claim the order atomically so concurrent callback + webhook never double-order
  const claimed = await prisma.phoneNumberOrder.updateMany({
    where: {
      id: orderId,
      status: "awaiting_payment",
    },
    data: {
      status: "provisioning",
      bachsChargeId: chargeId || existing.bachsChargeId,
      paidAt: existing.paidAt || new Date(),
    },
  });

  if (claimed.count === 0) {
    const latest = await prisma.phoneNumberOrder.findUnique({
      where: { id: orderId },
    });
    return { alreadyProcessed: true, order: latest };
  }

  try {
    const telnyxOrder = await telnyxService.createNumberOrder({
      phoneNumbers: [
        {
          phone_number: existing.phoneNumber,
          ...(existing.requirementGroupId
            ? { requirement_group_id: existing.requirementGroupId }
            : {}),
        },
      ],
      connectionId: existing.connectionId || undefined,
      messagingProfileId: existing.messagingProfileId || undefined,
      billingGroupId: existing.billingGroupId || undefined,
      customerReference: existing.customerReference || existing.id,
    });

    const telnyxOrderId = String(telnyxOrder.id || "");
    const telnyxStatus = String(telnyxOrder.status || "success").toLowerCase();
    const subOrderIds = Array.isArray(telnyxOrder.sub_number_orders_ids)
      ? (telnyxOrder.sub_number_orders_ids as string[])
      : [];
    const telnyxPhones = Array.isArray(telnyxOrder.phone_numbers)
      ? (telnyxOrder.phone_numbers as Array<Record<string, unknown>>)
      : [];
    const firstPhone = telnyxPhones[0];

    const needsRequirements =
      telnyxStatus === "pending" ||
      firstPhone?.requirements_met === false;

    const finalOrderStatus = needsRequirements ? "pending_requirements" : "active";

    const updatedOrder = await prisma.$transaction(async (tx) => {
      const orderRecord = await tx.phoneNumberOrder.update({
        where: { id: existing.id },
        data: {
          status: finalOrderStatus,
          telnyxOrderId: telnyxOrderId || null,
          telnyxSubOrderId: subOrderIds[0] || null,
          telnyxResponse: telnyxOrder as Prisma.InputJsonValue,
          provisionedAt: new Date(),
        },
      });

      await tx.phoneNumber.upsert({
        where: { phoneNumber: existing.phoneNumber },
        update: {
          userId: existing.userId,
          orderId: existing.id,
          telnyxPhoneNumberId: firstPhone?.id ? String(firstPhone.id) : null,
          status: finalOrderStatus,
          connectionId: existing.connectionId,
          messagingProfileId: existing.messagingProfileId,
          billingGroupId: existing.billingGroupId,
          customerReference: existing.customerReference || existing.id,
        },
        create: {
          userId: existing.userId,
          orderId: existing.id,
          telnyxPhoneNumberId: firstPhone?.id ? String(firstPhone.id) : null,
          phoneNumber: existing.phoneNumber,
          countryCode: existing.countryCode,
          phoneNumberType: existing.phoneNumberType,
          locality: existing.locality,
          administrativeArea: existing.administrativeArea,
          features: existing.features ?? Prisma.JsonNull,
          upfrontCostUsd: existing.upfrontCostUsd,
          monthlyCostUsd: existing.monthlyCostUsd,
          status: finalOrderStatus,
          connectionId: existing.connectionId,
          messagingProfileId: existing.messagingProfileId,
          billingGroupId: existing.billingGroupId,
          customerReference: existing.customerReference || existing.id,
        },
      });

      await tx.transaction.updateMany({
        where: {
          orderId: existing.id,
          type: "phone_number_purchase",
          status: "pending",
        },
        data: {
          status: "successful",
          providerChargeId: chargeId || undefined,
          paidAt: new Date(),
        },
      });

      return orderRecord;
    });

    return { alreadyProcessed: false, order: updatedOrder };
  } catch (telnyxErr) {
    const failureReason =
      telnyxErr instanceof Error ? telnyxErr.message : "Telnyx provisioning failed";

    const failedOrder = await prisma.$transaction(async (tx) => {
      const orderRecord = await tx.phoneNumberOrder.update({
        where: { id: existing.id },
        data: {
          status: "failed",
          failureReason,
        },
      });

      // Mark purchase tx failed/refunded and credit Naira wallet so user keeps funds
      await tx.transaction.updateMany({
        where: {
          orderId: existing.id,
          type: "phone_number_purchase",
          status: "pending",
        },
        data: {
          status: "refunded",
          failureReason,
          paidAt: new Date(),
        },
      });

      await tx.user.update({
        where: { id: existing.userId },
        data: {
          nairaBalance: {
            increment: existing.amountNgn,
          },
        },
      });

      await tx.transaction.create({
        data: {
          userId: existing.userId,
          orderId: existing.id,
          type: "order_refund",
          status: "successful",
          amount: existing.amountNgn,
          currency: "NGN",
          provider: "bachs",
          providerTransactionId: `REF-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
          narration: `Auto-refund to Naira wallet after failed provisioning of ${existing.phoneNumber}`,
          paidAt: new Date(),
        },
      });

      return orderRecord;
    });

    return { alreadyProcessed: false, order: failedOrder };
  }
}

export const getCountries = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const country = typeof req.query.country === "string" ? req.query.country : undefined;

    if (!telnyxService.isConfigured()) {
      res.json({
        success: true,
        configured: false,
        fxRate: env.usdToNgnRate,
        markupNgn: env.numberMarkupNgn,
        countries: FALLBACK_COUNTRIES,
      });
      return;
    }

    const coverage = await telnyxService.getCountryCoverage(country);
    res.json({
      success: true,
      configured: true,
      fxRate: env.usdToNgnRate,
      markupNgn: env.numberMarkupNgn,
      countries: coverage.length > 0 ? coverage : FALLBACK_COUNTRIES,
    });
  } catch (error) {
    handleControllerError(res, error, "Failed to load global country coverage");
  }
};

export const searchNumbers = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const countryCode = String(req.query.country_code || "US").toUpperCase();
    const phoneNumberType =
      typeof req.query.phone_number_type === "string"
        ? req.query.phone_number_type
        : undefined;
    const locality =
      typeof req.query.locality === "string" ? req.query.locality : undefined;
    const administrativeArea =
      typeof req.query.administrative_area === "string"
        ? req.query.administrative_area
        : undefined;
    const nationalDestinationCode =
      typeof req.query.national_destination_code === "string"
        ? req.query.national_destination_code
        : undefined;
    const startsWith =
      typeof req.query.starts_with === "string" ? req.query.starts_with : undefined;
    const contains =
      typeof req.query.contains === "string" ? req.query.contains : undefined;
    const endsWith =
      typeof req.query.ends_with === "string" ? req.query.ends_with : undefined;

    const rawFeatures = req.query.features;
    const features = Array.isArray(rawFeatures)
      ? rawFeatures.map(String)
      : typeof rawFeatures === "string" && rawFeatures.trim()
      ? rawFeatures.split(",").map((s) => s.trim())
      : undefined;

    const parseOptionalBool = (v: unknown): boolean | undefined => {
      if (v === "true" || v === true) return true;
      if (v === "false" || v === false) return false;
      return undefined;
    };

    const limit = req.query.limit ? Number(req.query.limit) : 20;

    const result = await telnyxService.searchAvailablePhoneNumbers({
      countryCode,
      phoneNumberType,
      locality,
      administrativeArea,
      nationalDestinationCode,
      startsWith,
      contains,
      endsWith,
      features,
      quickship: parseOptionalBool(req.query.quickship),
      reservable: parseOptionalBool(req.query.reservable),
      bestEffort: parseOptionalBool(req.query.best_effort),
      limit,
    });

    const numbers = result.data.map((item) => {
      const pricing = calculateNumberNairaPrice(
        item.cost_information?.upfront_cost,
        item.cost_information?.monthly_cost,
        item.cost_information?.currency || "USD"
      );

      return {
        phoneNumber: item.phone_number,
        countryCode: extractRegion(item.region_information, "country_code") || countryCode,
        administrativeArea: extractRegion(item.region_information, "administrative_area"),
        locality: extractRegion(item.region_information, "locality"),
        rateCenter: extractRegion(item.region_information, "rate_center"),
        bestEffort: Boolean(item.best_effort),
        quickship: Boolean(item.quickship),
        reservable: Boolean(item.reservable),
        vanityFormat: item.vanity_format || null,
        features: normalizeFeatures(item.features),
        regionInformation: item.region_information || [],
        costInformation: item.cost_information || null,
        pricing,
      };
    });

    res.json({
      success: true,
      count: numbers.length,
      fxRate: env.usdToNgnRate,
      markupNgn: env.numberMarkupNgn,
      numbers,
      meta: result.meta || null,
    });
  } catch (error) {
    handleControllerError(res, error, "Failed to search phone numbers");
  }
};

export const checkRequirements = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const phoneNumber =
      typeof req.query.phone_number === "string" ? req.query.phone_number : "";
    const countryCode =
      typeof req.query.country_code === "string" ? req.query.country_code : "";
    const phoneNumberType =
      typeof req.query.phone_number_type === "string"
        ? req.query.phone_number_type
        : "";

    if (!phoneNumber && !countryCode) {
      res.status(400).json({
        success: false,
        error: "Provide phone_number or country_code",
      });
      return;
    }

    const requirements = await telnyxService.getRegulatoryRequirements({
      phoneNumbers: phoneNumber ? phoneNumber.split(",").map((p) => p.trim()) : undefined,
      countryCode: countryCode || undefined,
      phoneNumberType: phoneNumberType || undefined,
      action: "ordering",
    });

    const userId = req.user?.id;
    const savedProfiles = userId
      ? await prisma.regulatoryProfile.findMany({
          where: {
            userId,
            ...(countryCode ? { countryCode: countryCode.toUpperCase() } : {}),
          },
          orderBy: { createdAt: "desc" },
        })
      : [];

    res.json({
      success: true,
      requirements,
      requiresDocumentation: requirements.some(
        (r) =>
          Array.isArray(r.regulatory_requirements) &&
          r.regulatory_requirements.length > 0
      ),
      savedProfiles,
    });
  } catch (error) {
    handleControllerError(res, error, "Failed to fetch regulatory requirements");
  }
};

export const getRegulatoryProfiles = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, error: "Unauthorized" });
      return;
    }

    const profiles = await prisma.regulatoryProfile.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
    });

    res.json({ success: true, profiles });
  } catch (error) {
    handleControllerError(res, error, "Failed to load regulatory profiles");
  }
};

export const createRegulatoryProfile = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, error: "Unauthorized" });
      return;
    }

    const body = req.body as {
      countryCode?: string;
      phoneNumberType?: string;
      firstName?: string;
      lastName?: string;
      businessName?: string;
      streetAddress?: string;
      extendedAddress?: string;
      locality?: string;
      administrativeArea?: string;
      postalCode?: string;
      requirementValues?: Array<{ requirement_id: string; field_value: string }>;
    };

    if (
      !body.countryCode ||
      !body.firstName ||
      !body.lastName ||
      !body.streetAddress ||
      !body.locality ||
      !body.postalCode
    ) {
      res.status(400).json({
        success: false,
        error:
          "countryCode, firstName, lastName, streetAddress, locality, and postalCode are required",
      });
      return;
    }

    const countryCode = body.countryCode.toUpperCase();
    const phoneNumberType = body.phoneNumberType || "local";

    const address = await telnyxService.createAddress({
      firstName: body.firstName,
      lastName: body.lastName,
      businessName: body.businessName,
      streetAddress: body.streetAddress,
      extendedAddress: body.extendedAddress,
      locality: body.locality,
      administrativeArea: body.administrativeArea,
      postalCode: body.postalCode,
      countryCode,
      customerReference: `oxidlabs-${userId}`,
    });

    const addressId = address.id ? String(address.id) : null;

    let requirementGroupId: string | null = null;
    try {
      const regReqs = await telnyxService.getRegulatoryRequirements({
        countryCode,
        phoneNumberType,
        action: "ordering",
      });

      const flattenedReqs = regReqs.flatMap(
        (r) => r.regulatory_requirements || []
      );
      const mappedRequirements = [...(body.requirementValues || [])];

      if (addressId) {
        for (const reqItem of flattenedReqs) {
          if (
            reqItem.id &&
            reqItem.field_type === "address" &&
            !mappedRequirements.some((m) => m.requirement_id === reqItem.id)
          ) {
            mappedRequirements.push({
              requirement_id: reqItem.id,
              field_value: addressId,
            });
          }
        }
      }

      const group = await telnyxService.createRequirementGroup({
        countryCode,
        phoneNumberType,
        action: "ordering",
        customerReference: `oxidlabs-${userId}`,
        regulatoryRequirements: mappedRequirements,
      });
      requirementGroupId = group.id ? String(group.id) : null;
    } catch (groupErr) {
      console.warn("Requirement group creation note:", groupErr);
    }

    const profile = await prisma.regulatoryProfile.create({
      data: {
        userId,
        countryCode,
        phoneNumberType,
        firstName: body.firstName,
        lastName: body.lastName,
        businessName: body.businessName || null,
        streetAddress: body.streetAddress,
        extendedAddress: body.extendedAddress || null,
        locality: body.locality,
        administrativeArea: body.administrativeArea || null,
        postalCode: body.postalCode,
        telnyxAddressId: addressId,
        telnyxRequirementGroupId: requirementGroupId,
        status: requirementGroupId ? "ready" : "address_only",
      },
    });

    res.status(201).json({
      success: true,
      profile,
    });
  } catch (error) {
    handleControllerError(res, error, "Failed to create regulatory profile");
  }
};

export const reserveNumber = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, error: "Unauthorized" });
      return;
    }

    const { phoneNumber } = req.body as { phoneNumber?: string };
    if (!phoneNumber) {
      res.status(400).json({ success: false, error: "phoneNumber is required" });
      return;
    }

    const reservation = await telnyxService.createNumberReservation(
      [phoneNumber],
      `oxidlabs-${userId}`
    );

    res.json({
      success: true,
      reservationId: reservation.id ? String(reservation.id) : null,
      reservation,
    });
  } catch (error) {
    handleControllerError(res, error, "Failed to reserve phone number");
  }
};

export const initializeNumberCheckout = async (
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

    const body = req.body as {
      phoneNumber?: string;
      countryCode?: string;
      phoneNumberType?: string;
      locality?: string;
      administrativeArea?: string;
      features?: string[];
      upfrontCostUsd?: number | string;
      monthlyCostUsd?: number | string;
      reservable?: boolean;
      reserveFirst?: boolean;
      requirementGroupId?: string;
      connectionId?: string;
      messagingProfileId?: string;
      customerReference?: string;
      paymentMethod?: "bachs_checkout" | "naira_wallet";
      payerName?: string;
      payerEmail?: string;
      payerPhone?: string;
      refundBankDetailId?: string;
    };

    if (!body.phoneNumber || !body.countryCode) {
      res.status(400).json({
        success: false,
        error: "phoneNumber and countryCode are required",
      });
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      res.status(404).json({ success: false, error: "User not found" });
      return;
    }

    // Re-verify live Telnyx inventory pricing for the exact number when possible
    let upfront = body.upfrontCostUsd;
    let monthly = body.monthlyCostUsd;
    let currency = "USD";
    let isReservable = Boolean(body.reservable);

    if (telnyxService.isConfigured()) {
      try {
        const strippedDigits = body.phoneNumber.replace(/^\+/, "");
        const liveCheck = await telnyxService.searchAvailablePhoneNumbers({
          countryCode: body.countryCode,
          contains: strippedDigits.slice(-7),
          limit: 20,
        });
        const matched = liveCheck.data.find(
          (n) => n.phone_number === body.phoneNumber
        );
        if (matched) {
          upfront = matched.cost_information?.upfront_cost ?? upfront;
          monthly = matched.cost_information?.monthly_cost ?? monthly;
          currency = matched.cost_information?.currency || "USD";
          isReservable = Boolean(matched.reservable);
        }
      } catch (lookupErr) {
        console.warn("Live pricing verification fallback:", lookupErr);
      }
    }

    const pricing = calculateNumberNairaPrice(upfront, monthly, currency);
    if (pricing.amountNgn <= 0) {
      res.status(400).json({
        success: false,
        error: "Unable to calculate Naira price for selected number",
      });
      return;
    }

    // Optionally reserve the phone number for 30 minutes before payment
    let reservationId: string | null = null;
    if (body.reserveFirst !== false && isReservable && telnyxService.isConfigured()) {
      try {
        const reservation = await telnyxService.createNumberReservation(
          [body.phoneNumber],
          `oxidlabs-${userId}`
        );
        reservationId = reservation.id ? String(reservation.id) : null;
      } catch (reserveErr) {
        console.warn("Optional Telnyx reservation skipped:", reserveErr);
      }
    }

    const paymentMethod = body.paymentMethod || "bachs_checkout";
    const reference = `NUM-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;

    // ---------------------------------------------------------
    // PATH A: Pay immediately from Naira Wallet balance
    // ---------------------------------------------------------
    if (paymentMethod === "naira_wallet") {
      const orderAndTx = await prisma.$transaction(async (tx) => {
        const debited = await tx.user.updateMany({
          where: {
            id: userId,
            nairaBalance: {
              gte: new Prisma.Decimal(pricing.amountNgn),
            },
          },
          data: {
            nairaBalance: {
              decrement: new Prisma.Decimal(pricing.amountNgn),
            },
          },
        });

        if (debited.count === 0) {
          throw new Error("INSUFFICIENT_NAIRA_BALANCE");
        }

        const order = await tx.phoneNumberOrder.create({
          data: {
            userId,
            phoneNumber: body.phoneNumber!,
            countryCode: body.countryCode!.toUpperCase(),
            phoneNumberType: body.phoneNumberType || "local",
            locality: body.locality || null,
            administrativeArea: body.administrativeArea || null,
            features: body.features ? (body.features as Prisma.InputJsonValue) : Prisma.JsonNull,
            upfrontCostUsd: new Prisma.Decimal(pricing.upfrontCostUsd),
            monthlyCostUsd: new Prisma.Decimal(pricing.monthlyCostUsd),
            totalUsd: new Prisma.Decimal(pricing.totalUsd),
            fxRate: new Prisma.Decimal(pricing.fxRate),
            markupNgn: new Prisma.Decimal(pricing.markupNgn),
            amountNgn: new Prisma.Decimal(pricing.amountNgn),
            paymentMethod: "naira_wallet",
            status: "awaiting_payment",
            telnyxReservationId: reservationId,
            requirementGroupId: body.requirementGroupId || null,
            connectionId: body.connectionId || null,
            messagingProfileId: body.messagingProfileId || null,
            customerReference: body.customerReference || reference,
            bachsReference: reference,
            payerName: body.payerName || user.name || "OxidLabs User",
            payerEmail: body.payerEmail || user.email,
            payerPhone: body.payerPhone || null,
            refundBankDetailId: body.refundBankDetailId || null,
            paidAt: new Date(),
          },
        });

        await tx.transaction.create({
          data: {
            userId,
            orderId: order.id,
            bankDetailId: body.refundBankDetailId || null,
            type: "phone_number_purchase",
            status: "pending",
            amount: new Prisma.Decimal(pricing.amountNgn),
            currency: "NGN",
            provider: "naira_wallet",
            providerTransactionId: reference,
            narration: `Purchase global phone number ${body.phoneNumber}`,
            paidAt: new Date(),
          },
        });

        return order;
      }).catch((err) => {
        if (err instanceof Error && err.message === "INSUFFICIENT_NAIRA_BALANCE") {
          return null;
        }
        throw err;
      });

      if (!orderAndTx) {
        res.status(400).json({
          success: false,
          error: `Insufficient Naira wallet balance. Required ₦${pricing.amountNgn.toLocaleString()}.`,
        });
        return;
      }

      const fulfilled = await fulfillPaidPhoneOrder(orderAndTx.id);
      res.status(fulfilled.order?.status === "failed" ? 422 : 200).json({
        success: fulfilled.order?.status !== "failed",
        paymentMethod: "naira_wallet",
        order: fulfilled.order,
        pricing,
        message:
          fulfilled.order?.status === "failed"
            ? fulfilled.order.failureReason ||
              "Telnyx provisioning failed; Naira funds were refunded to your wallet."
            : "Phone number purchased and provisioned successfully.",
      });
      return;
    }

    // ---------------------------------------------------------
    // PATH B: Create Order + Transaction FIRST, then Bachs Checkout
    // ---------------------------------------------------------
    const order = await prisma.$transaction(async (tx) => {
      const createdOrder = await tx.phoneNumberOrder.create({
        data: {
          userId,
          phoneNumber: body.phoneNumber!,
          countryCode: body.countryCode!.toUpperCase(),
          phoneNumberType: body.phoneNumberType || "local",
          locality: body.locality || null,
          administrativeArea: body.administrativeArea || null,
          features: body.features ? (body.features as Prisma.InputJsonValue) : Prisma.JsonNull,
          upfrontCostUsd: new Prisma.Decimal(pricing.upfrontCostUsd),
          monthlyCostUsd: new Prisma.Decimal(pricing.monthlyCostUsd),
          totalUsd: new Prisma.Decimal(pricing.totalUsd),
          fxRate: new Prisma.Decimal(pricing.fxRate),
          markupNgn: new Prisma.Decimal(pricing.markupNgn),
          amountNgn: new Prisma.Decimal(pricing.amountNgn),
          paymentMethod: "bachs_checkout",
          status: "awaiting_payment",
          telnyxReservationId: reservationId,
          requirementGroupId: body.requirementGroupId || null,
          connectionId: body.connectionId || null,
          messagingProfileId: body.messagingProfileId || null,
          customerReference: body.customerReference || reference,
          bachsReference: reference,
          payerName: body.payerName || user.name || "OxidLabs User",
          payerEmail: body.payerEmail || user.email,
          payerPhone: body.payerPhone || null,
          refundBankDetailId: body.refundBankDetailId || null,
        },
      });

      await tx.transaction.create({
        data: {
          userId,
          orderId: createdOrder.id,
          bankDetailId: body.refundBankDetailId || null,
          type: "phone_number_purchase",
          status: "pending",
          amount: new Prisma.Decimal(pricing.amountNgn),
          currency: "NGN",
          provider: "bachs",
          providerTransactionId: reference,
          narration: `Purchase global phone number ${body.phoneNumber}`,
          metadata: {
            phoneNumber: body.phoneNumber,
            countryCode: body.countryCode,
            totalUsd: pricing.totalUsd,
            fxRate: pricing.fxRate,
          },
        },
      });

      return createdOrder;
    });

    const frontendBase = env.frontendUrl.replace(/\/$/, "");
    const callbackUrl = `${frontendBase}/phone-numbers/payment/callback?order_id=${encodeURIComponent(
      order.id
    )}`;

    try {
      const session = await bachsService.createCheckoutSession({
        amountUsd: pricing.totalUsd > 0 ? pricing.totalUsd : undefined,
        amountNgn: pricing.amountNgn,
        customerEmail: body.payerEmail || userEmail,
        customerName: body.payerName || user.name || "OxidLabs User",
        successUrl: callbackUrl,
        cancelUrl: `${callbackUrl}&status=cancelled`,
        metadata: {
          type: "phone_number_purchase",
          user_id: userId,
          order_id: order.id,
          phone_number: body.phoneNumber,
          reference,
        },
      });

      await prisma.$transaction(async (tx) => {
        await tx.phoneNumberOrder.update({
          where: { id: order.id },
          data: { bachsCheckoutId: session.checkoutId },
        });
        await tx.transaction.updateMany({
          where: { orderId: order.id, providerTransactionId: reference },
          data: { providerCheckoutId: session.checkoutId },
        });
      });

      res.status(200).json({
        success: true,
        paymentMethod: "bachs_checkout",
        data: {
          orderId: order.id,
          reference,
          checkoutId: session.checkoutId,
          authorizationUrl: session.checkoutUrl,
          amountNgn: pricing.amountNgn,
          totalUsd: pricing.totalUsd,
          reservationId,
        },
      });
    } catch (bachsErr) {
      const errMsg =
        bachsErr instanceof Error ? bachsErr.message : "Bachs checkout initialization failed";

      await prisma.$transaction(async (tx) => {
        await tx.phoneNumberOrder.update({
          where: { id: order.id },
          data: { status: "failed", failureReason: errMsg },
        });
        await tx.transaction.updateMany({
          where: { orderId: order.id, providerTransactionId: reference },
          data: { status: "failed", failureReason: errMsg },
        });
      });

      handleControllerError(res, bachsErr, "Failed to initialize Bachs payment");
    }
  } catch (error) {
    handleControllerError(res, error, "Failed to initialize phone number checkout");
  }
};

export const verifyNumberOrderPayment = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, error: "Unauthorized" });
      return;
    }

    const { orderId, checkoutId, chargeId } = req.body as {
      orderId?: string;
      checkoutId?: string;
      chargeId?: string;
    };

    if (!orderId && !checkoutId) {
      res.status(400).json({
        success: false,
        error: "orderId or checkoutId is required",
      });
      return;
    }

    const order = await prisma.phoneNumberOrder.findFirst({
      where: {
        userId,
        ...(orderId ? { id: orderId } : {}),
        ...(checkoutId ? { bachsCheckoutId: checkoutId } : {}),
      },
      include: { ownedPhoneNumber: true },
    });

    if (!order) {
      res.status(404).json({ success: false, error: "Order not found" });
      return;
    }

    if (order.status === "active" || order.status === "pending_requirements") {
      res.json({
        success: true,
        alreadyProcessed: true,
        order,
      });
      return;
    }

    if (order.status === "failed") {
      res.status(422).json({
        success: false,
        error: order.failureReason || "Provisioning failed",
        order,
      });
      return;
    }

    const targetCheckoutId = checkoutId || order.bachsCheckoutId;
    if (!targetCheckoutId) {
      res.status(400).json({
        success: false,
        error: "No Bachs checkout ID associated with this order",
      });
      return;
    }

    const session = await bachsService.getCheckoutSession(targetCheckoutId);
    const paidStates = new Set(["succeeded", "completed", "paid", "complete"]);

    if (!paidStates.has(session.status)) {
      res.status(202).json({
        success: false,
        pending: true,
        paymentStatus: session.status,
        message: `Payment status is currently "${session.status}". Please wait for confirmation.`,
      });
      return;
    }

    const result = await fulfillPaidPhoneOrder(
      order.id,
      chargeId || session.chargeId
    );

    const refreshed = await prisma.phoneNumberOrder.findUnique({
      where: { id: order.id },
      include: { ownedPhoneNumber: true },
    });

    if (refreshed?.status === "failed") {
      res.status(422).json({
        success: false,
        error:
          refreshed.failureReason ||
          "Telnyx provisioning failed; funds were credited to your Naira wallet.",
        order: refreshed,
      });
      return;
    }

    res.json({
      success: true,
      alreadyProcessed: result.alreadyProcessed,
      order: refreshed,
      message: "Payment verified and phone number provisioned via Telnyx.",
    });
  } catch (error) {
    handleControllerError(res, error, "Failed to verify phone number payment");
  }
};

export const listOrders = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, error: "Unauthorized" });
      return;
    }

    const orders = await prisma.phoneNumberOrder.findMany({
      where: { userId },
      include: { ownedPhoneNumber: true },
      orderBy: { createdAt: "desc" },
    });

    res.json({ success: true, orders });
  } catch (error) {
    handleControllerError(res, error, "Failed to fetch phone number orders");
  }
};

export const syncOrderStatus = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.id;
    const orderId = typeof req.params.orderId === "string" ? req.params.orderId : "";
    if (!userId) {
      res.status(401).json({ success: false, error: "Unauthorized" });
      return;
    }

    const order = await prisma.phoneNumberOrder.findFirst({
      where: { id: orderId, userId },
    });

    if (!order || !order.telnyxOrderId) {
      res.status(404).json({
        success: false,
        error: "Telnyx order not found for this purchase",
      });
      return;
    }

    const remoteOrder = await telnyxService.getNumberOrder(order.telnyxOrderId);
    const remoteStatus = String(remoteOrder.status || "").toLowerCase();
    const mappedStatus =
      remoteStatus === "success"
        ? "active"
        : remoteStatus === "failure"
        ? "failed"
        : "pending_requirements";

    const updated = await prisma.$transaction(async (tx) => {
      const o = await tx.phoneNumberOrder.update({
        where: { id: order.id },
        data: {
          status: mappedStatus,
          telnyxResponse: remoteOrder as Prisma.InputJsonValue,
        },
      });
      await tx.phoneNumber.updateMany({
        where: { orderId: order.id },
        data: { status: mappedStatus },
      });
      return o;
    });

    res.json({ success: true, order: updated, telnyxOrder: remoteOrder });
  } catch (error) {
    handleControllerError(res, error, "Failed to sync Telnyx order status");
  }
};

export const listOwnedNumbers = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, error: "Unauthorized" });
      return;
    }

    const numbers = await prisma.phoneNumber.findMany({
      where: { userId },
      orderBy: { purchasedAt: "desc" },
    });

    res.json({ success: true, numbers });
  } catch (error) {
    handleControllerError(res, error, "Failed to fetch owned phone numbers");
  }
};

export const updateOwnedNumber = async (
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

    const existing = await prisma.phoneNumber.findFirst({
      where: { id, userId },
    });

    if (!existing) {
      res.status(404).json({ success: false, error: "Phone number not found" });
      return;
    }

    const { connectionId, messagingProfileId, customerReference } = req.body as {
      connectionId?: string | null;
      messagingProfileId?: string | null;
      customerReference?: string | null;
    };

    if (existing.telnyxPhoneNumberId && telnyxService.isConfigured()) {
      await telnyxService.updatePhoneNumber(existing.telnyxPhoneNumberId, {
        ...(connectionId !== undefined ? { connection_id: connectionId } : {}),
        ...(messagingProfileId !== undefined
          ? { messaging_profile_id: messagingProfileId }
          : {}),
        ...(customerReference !== undefined
          ? { customer_reference: customerReference }
          : {}),
      });
    }

    const updated = await prisma.phoneNumber.update({
      where: { id: existing.id },
      data: {
        ...(connectionId !== undefined ? { connectionId } : {}),
        ...(messagingProfileId !== undefined ? { messagingProfileId } : {}),
        ...(customerReference !== undefined ? { customerReference } : {}),
      },
    });

    res.json({ success: true, number: updated });
  } catch (error) {
    handleControllerError(res, error, "Failed to update phone number configuration");
  }
};
