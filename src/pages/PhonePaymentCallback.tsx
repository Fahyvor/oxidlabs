import React, { useEffect, useState, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AxiosError } from "axios";
import { toast } from "sleek-toast";
import { phoneApi, paymentApi, type PhoneNumberOrderItem } from "../api/api";
import { useAuth } from "../context/AuthContext";

const PhonePaymentCallback: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { refreshProfile } = useAuth();

  const orderId = searchParams.get("order_id");
  const topupTx = searchParams.get("topup_tx");
  const checkoutId = searchParams.get("checkout_id");
  const chargeId = searchParams.get("charge_id");
  const statusParam = searchParams.get("status");

  const [state, setState] = useState<"loading" | "success" | "pending" | "failed">(
    "loading"
  );
  const [message, setMessage] = useState("Verifying Bachs Naira payment...");
  const [order, setOrder] = useState<PhoneNumberOrderItem | null>(null);

  const verify = useCallback(async () => {
    setState("loading");

    if (statusParam === "cancelled" || statusParam === "failed") {
      setState("failed");
      setMessage("Payment was cancelled before completion.");
      return;
    }

    try {
      if (topupTx) {
        const res = await paymentApi.verifyWalletTopup({
          transactionId: topupTx,
          checkoutId: checkoutId || undefined,
        });

        if (res.pending) {
          setState("pending");
          setMessage("Awaiting Bachs confirmation for your Naira wallet top-up.");
          return;
        }

        await refreshProfile();
        setState("success");
        setMessage(res.message || "Naira wallet credited successfully.");
        toast.success("Wallet credited!");
        return;
      }

      if (orderId || checkoutId) {
        const res = await phoneApi.verifyOrderPayment({
          orderId: orderId || undefined,
          checkoutId: checkoutId || undefined,
          chargeId: chargeId || undefined,
        });

        if (res.pending) {
          setState("pending");
          setMessage(
            res.message || "Payment is still processing at Bachs. Retry verification shortly."
          );
          return;
        }

        if (res.order) setOrder(res.order);
        await refreshProfile();
        setState("success");
        setMessage(
          res.message || "Payment verified and Telnyx phone number provisioned!"
        );
        toast.success("Phone number provisioned!");
        return;
      }

      setState("failed");
      setMessage("Missing order or checkout reference in callback URL.");
    } catch (err) {
      const axiosErr = err as AxiosError<{ error?: string; order?: PhoneNumberOrderItem }>;
      if (axiosErr.response?.data?.order) {
        setOrder(axiosErr.response.data.order);
      }
      await refreshProfile();
      setState("failed");
      setMessage(
        axiosErr.response?.data?.error ||
          "Could not verify payment or provision number."
      );
      toast.error("Verification failed");
    }
  }, [chargeId, checkoutId, orderId, refreshProfile, statusParam, topupTx]);

  useEffect(() => {
    void verify();
  }, [verify]);

  return (
    <div className="max-w-lg mx-auto px-6 py-24">
      <div className="bg-white border border-stone-200 rounded-sm p-10 text-center space-y-6 shadow-sm">
        <div className="inline-block px-3 py-1 rounded-full bg-[#F5F2EB] border border-stone-200 text-[10px] font-mono uppercase tracking-widest text-elrey-accent font-bold">
          {state === "loading" && "VERIFYING BACHS SETTLEMENT"}
          {state === "success" && "SETTLEMENT & PROVISIONING COMPLETE"}
          {state === "pending" && "PAYMENT PENDING"}
          {state === "failed" && "SETTLEMENT NOTICE"}
        </div>

        <h1 className="text-2xl font-light text-stone-900">
          {state === "loading" && "Confirming your payment..."}
          {state === "success" && (order ? order.phoneNumber : "Payment Confirmed")}
          {state === "pending" && "Awaiting Confirmation"}
          {state === "failed" && "Action Needed"}
        </h1>

        <p className="text-xs text-stone-600 leading-relaxed">{message}</p>

        {order && (
          <div className="bg-[#FDFBF7] border border-stone-200 rounded-sm p-4 text-left text-xs font-mono space-y-1">
            <div>Number: {order.phoneNumber}</div>
            <div>Status: {order.status}</div>
            <div>Amount: ₦{Number(order.amountNgn).toLocaleString()}</div>
            {order.telnyxOrderId && <div>Telnyx Order: {order.telnyxOrderId}</div>}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          {state === "pending" && (
            <button
              onClick={() => void verify()}
              className="flex-1 py-3 bg-elrey-accent text-white text-[11px] font-mono font-bold uppercase tracking-widest rounded-sm cursor-pointer"
            >
              Re-check Payment
            </button>
          )}
          <button
            onClick={() => navigate(topupTx ? "/payouts" : "/phone-numbers")}
            className="flex-1 py-3 bg-elrey-primary text-white text-[11px] font-mono font-bold uppercase tracking-widest rounded-sm cursor-pointer"
          >
            {topupTx ? "Go to Naira Wallet" : "View My Numbers"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default PhonePaymentCallback;
