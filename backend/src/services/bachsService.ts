import axios from "axios";
import crypto from "node:crypto";
import { env } from "../config/env.js";

export class BachsApiError extends Error {
  status: number;
  details?: unknown;

  constructor(message: string, status = 502, details?: unknown) {
    super(message);
    this.name = "BachsApiError";
    this.status = status;
    this.details = details;
  }
}

export interface BachsBank {
  name: string;
  code: string;
  country?: string;
  currency?: string;
}

export interface BachsResolvedAccount {
  accountNumber: string;
  accountName: string;
  bankCode: string;
}

export interface BachsCheckoutSessionInput {
  amountUsd?: number;
  amountNgn: number;
  customerEmail: string;
  customerName: string;
  successUrl: string;
  cancelUrl: string;
  metadata?: Record<string, string | number | boolean | undefined>;
}

export interface BachsCheckoutSessionResult {
  checkoutId: string;
  checkoutUrl: string;
  raw: Record<string, unknown>;
}

function getClient() {
  if (!env.bachsApiKey) {
    throw new BachsApiError(
      "BACHS_API_KEY is not configured. Add BACHS_API_KEY to backend/.env.",
      503
    );
  }

  return axios.create({
    baseURL: env.bachsApiUrl.replace(/\/$/, ""),
    headers: {
      Authorization: `Bearer ${env.bachsApiKey}`,
      "Content-Type": "application/json",
    },
    timeout: 30000,
  });
}

function extractErrorMessage(err: unknown, fallback: string): {
  message: string;
  status: number;
  details?: unknown;
} {
  if (err instanceof BachsApiError) {
    return { message: err.message, status: err.status, details: err.details };
  }
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as
      | { detail?: string; message?: string; error?: string | { message?: string } }
      | undefined;
    const msg =
      data?.detail ||
      data?.message ||
      (typeof data?.error === "string" ? data.error : data?.error?.message) ||
      err.message ||
      fallback;
    return {
      message: msg,
      status: err.response?.status || 502,
      details: data,
    };
  }
  return {
    message: err instanceof Error ? err.message : fallback,
    status: 500,
  };
}

export const bachsService = {
  isConfigured(): boolean {
    return Boolean(env.bachsApiKey);
  },

  async createCheckoutSession(
    input: BachsCheckoutSessionInput
  ): Promise<BachsCheckoutSessionResult> {
    try {
      const client = getClient();
      const pricing: Record<string, unknown> =
        input.amountUsd && input.amountUsd > 0
          ? {
              currency: "USD",
              amount: input.amountUsd.toFixed(2),
              currency_options: {
                NGN: input.amountNgn.toFixed(2),
              },
            }
          : {
              currency: "NGN",
              amount: input.amountNgn.toFixed(2),
            };

      const payload = {
        pricing,
        customer: {
          email: input.customerEmail,
          name: input.customerName,
        },
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        metadata: input.metadata || {},
      };

      const response = await client.post("/v1/checkout-sessions", payload);
      const data = response.data as Record<string, unknown>;
      const nested = (data?.data as Record<string, unknown> | undefined) || {};

      const checkoutId = String(
        nested.checkout_id || nested.id || data.checkout_id || data.id || ""
      );
      const checkoutUrl = String(
        nested.checkout_url ||
          nested.url ||
          data.checkout_url ||
          data.url ||
          ""
      );

      if (!checkoutId || !checkoutUrl) {
        throw new BachsApiError(
          "Bachs did not return checkout_id and checkout_url",
          502,
          data
        );
      }

      return { checkoutId, checkoutUrl, raw: data };
    } catch (err) {
      const parsed = extractErrorMessage(err, "Failed to create Bachs checkout session");
      throw new BachsApiError(parsed.message, parsed.status, parsed.details);
    }
  },

  async getCheckoutSession(checkoutId: string): Promise<{
    id: string;
    status: string;
    chargeId?: string;
    amount?: string | number;
    currency?: string;
    raw: Record<string, unknown>;
  }> {
    try {
      const client = getClient();
      const response = await client.get(`/v1/checkout-sessions/${encodeURIComponent(checkoutId)}`);
      const raw = response.data as Record<string, unknown>;
      const inner = (raw?.data as Record<string, unknown> | undefined) || raw;

      const status = String(inner.status || raw.status || "").toLowerCase();
      const chargeId =
        (inner.charge_id as string | undefined) ||
        (inner.payment_id as string | undefined) ||
        (raw.charge_id as string | undefined);

      return {
        id: String(inner.id || inner.checkout_id || checkoutId),
        status,
        chargeId,
        amount: (inner.amount as string | number | undefined) ?? undefined,
        currency: (inner.currency as string | undefined) ?? undefined,
        raw,
      };
    } catch (err) {
      const parsed = extractErrorMessage(err, "Failed to verify Bachs checkout session");
      throw new BachsApiError(parsed.message, parsed.status, parsed.details);
    }
  },

  async listBanks(country = "NG"): Promise<BachsBank[]> {
    try {
      const client = getClient();
      const response = await client.get("/v1/reference/banks", {
        params: { country },
      });
      const raw = response.data as { data?: unknown[] } | unknown[];
      const list = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : [];

      return list
        .map((item) => {
          const b = item as Record<string, unknown>;
          return {
            name: String(b.name || b.bank_name || ""),
            code: String(b.code || b.bank_code || ""),
            country: b.country ? String(b.country) : country,
            currency: b.currency ? String(b.currency) : "NGN",
          };
        })
        .filter((b) => b.name && b.code);
    } catch (err) {
      const parsed = extractErrorMessage(err, "Failed to fetch banks from Bachs");
      throw new BachsApiError(parsed.message, parsed.status, parsed.details);
    }
  },

  async resolveBankAccount(
    accountNumber: string,
    bankCode: string,
    country = "NG"
  ): Promise<BachsResolvedAccount> {
    try {
      const client = getClient();
      const response = await client.post("/v1/misc/bank-accounts/resolve", {
        account_number: accountNumber,
        bank_code: bankCode,
        country,
      });
      const raw = response.data as Record<string, unknown>;
      const inner = (raw?.data as Record<string, unknown> | undefined) || raw;

      const accountName = String(
        inner.account_name || inner.accountName || inner.name || ""
      );
      if (!accountName) {
        throw new BachsApiError("Could not resolve account name", 400, raw);
      }

      return {
        accountNumber: String(inner.account_number || accountNumber),
        accountName,
        bankCode: String(inner.bank_code || bankCode),
      };
    } catch (err) {
      const parsed = extractErrorMessage(err, "Failed to resolve Nigerian bank account");
      throw new BachsApiError(parsed.message, parsed.status, parsed.details);
    }
  },

  async createPayoutDestination(input: {
    bankCode: string;
    accountNumber: string;
    accountName?: string;
    currency?: string;
  }): Promise<{ destinationId: string; status: string; raw: Record<string, unknown> }> {
    try {
      const client = getClient();
      const response = await client.post("/v1/payouts/destinations", {
        type: "bank_account",
        currency: input.currency || "NGN",
        bank_code: input.bankCode,
        account_number: input.accountNumber,
        ...(input.accountName ? { account_name: input.accountName } : {}),
      });
      const raw = response.data as Record<string, unknown>;
      const inner = (raw?.data as Record<string, unknown> | undefined) || raw;
      const destinationId = String(inner.id || inner.destination_id || raw.id || "");
      if (!destinationId) {
        throw new BachsApiError(
          "Bachs did not return a payout destination id",
          502,
          raw
        );
      }

      return {
        destinationId,
        status: String(inner.status || "active").toLowerCase(),
        raw,
      };
    } catch (err) {
      const parsed = extractErrorMessage(err, "Failed to register Naira payout destination");
      throw new BachsApiError(parsed.message, parsed.status, parsed.details);
    }
  },

  async createPayout(input: {
    destinationId: string;
    amountNgn: number;
    reference: string;
    narration?: string;
    idempotencyKey: string;
  }): Promise<{ payoutId: string; status: string; raw: Record<string, unknown> }> {
    try {
      const client = getClient();
      const response = await client.post(
        "/v1/payouts",
        {
          destination: input.destinationId,
          amount: input.amountNgn.toFixed(2),
          reference: input.reference,
          narration: input.narration || "OxidLabs Naira payout",
        },
        {
          headers: {
            "Idempotency-Key": input.idempotencyKey,
          },
        }
      );

      const raw = response.data as Record<string, unknown>;
      const inner = (raw?.data as Record<string, unknown> | undefined) || raw;
      const payoutId = String(inner.id || inner.payout_id || raw.id || "");
      if (!payoutId) {
        throw new BachsApiError("Bachs did not return a payout id", 502, raw);
      }

      return {
        payoutId,
        status: String(inner.status || "pending").toLowerCase(),
        raw,
      };
    } catch (err) {
      const parsed = extractErrorMessage(err, "Failed to initiate Naira payout");
      throw new BachsApiError(parsed.message, parsed.status, parsed.details);
    }
  },

  verifyWebhookSignature(
    rawBody: string,
    signatureHeader?: string,
    secret = env.bachsWebhookSecret
  ): boolean {
    if (!secret) return true;
    if (!signatureHeader) return false;

    // Supports X-Bachs-Signature-V2: "t=1760000000,v1=abc..."
    if (signatureHeader.includes("t=") && signatureHeader.includes("v1=")) {
      const parts = signatureHeader.split(",").map((p) => p.trim());
      const timestampPart = parts.find((p) => p.startsWith("t="));
      const signatures = parts
        .filter((p) => p.startsWith("v1="))
        .map((p) => p.slice(3));

      if (!timestampPart || signatures.length === 0) return false;
      const timestamp = timestampPart.slice(2);
      const signedPayload = `${timestamp}.${rawBody}`;
      const expected = crypto
        .createHmac("sha256", secret)
        .update(signedPayload)
        .digest("hex");

      return signatures.some((sig) => {
        if (sig.length !== expected.length) return false;
        return crypto.timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(expected, "hex"));
      });
    }

    // Fallback plain hex HMAC header
    const expectedPlain = crypto
      .createHmac("sha256", secret)
      .update(rawBody)
      .digest("hex");
    if (signatureHeader.length !== expectedPlain.length) return false;
    return crypto.timingSafeEqual(
      Buffer.from(signatureHeader, "hex"),
      Buffer.from(expectedPlain, "hex")
    );
  },
};
