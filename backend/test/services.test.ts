import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { calculateNumberNairaPrice } from "../src/utils/pricing.js";
import { bachsService } from "../src/services/bachsService.js";

test("calculateNumberNairaPrice converts upfront + monthly USD into NGN with markup", () => {
  const quote = calculateNumberNairaPrice("3.21", "6.54", "USD", 1600, 500);
  assert.equal(quote.upfrontCostUsd, 3.21);
  assert.equal(quote.monthlyCostUsd, 6.54);
  assert.equal(quote.totalUsd, 9.75);
  assert.equal(quote.amountNgn, 16100);
  assert.equal(quote.telnyxCurrency, "USD");
});

test("calculateNumberNairaPrice handles missing or NGN values safely", () => {
  const zeroQuote = calculateNumberNairaPrice(null, undefined, "USD", 1500, 500);
  assert.equal(zeroQuote.totalUsd, 0);
  assert.equal(zeroQuote.amountNgn, 500);

  const ngnQuote = calculateNumberNairaPrice("1000", "500", "NGN", 1600, 250);
  assert.equal(ngnQuote.amountNgn, 1750);
});

test("bachsService.verifyWebhookSignature validates X-Bachs-Signature-V2 HMAC", () => {
  const secret = "whsec_test_secret_123";
  const rawBody = JSON.stringify({
    type: "collection.succeeded",
    data: { checkout_id: "cs_123", status: "succeeded" },
  });
  const ts = "1760000000";
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`${ts}.${rawBody}`)
    .digest("hex");

  assert.equal(
    bachsService.verifyWebhookSignature(rawBody, `t=${ts},v1=${sig}`, secret),
    true
  );

  // Tampered payload fails
  assert.equal(
    bachsService.verifyWebhookSignature(rawBody + " ", `t=${ts},v1=${sig}`, secret),
    false
  );

  // Wrong signature fails
  const wrongSig = "a".repeat(sig.length);
  assert.equal(
    bachsService.verifyWebhookSignature(rawBody, `t=${ts},v1=${wrongSig}`, secret),
    false
  );

  // Missing header when secret is configured fails
  assert.equal(bachsService.verifyWebhookSignature(rawBody, undefined, secret), false);
});
