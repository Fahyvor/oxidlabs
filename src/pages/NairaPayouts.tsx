import React, { useEffect, useState, useCallback } from "react";
import { AxiosError } from "axios";
import { toast } from "sleek-toast";
import {
  paymentApi,
  type BachsBankItem,
  type NairaBankAccountItem,
  type TransactionItem,
} from "../api/api";
import { useAuth } from "../context/AuthContext";

function getErrMsg(err: unknown, fallback: string): string {
  const axiosErr = err as AxiosError<{ error?: string; message?: string }>;
  return axiosErr.response?.data?.error || axiosErr.response?.data?.message || fallback;
}

const NairaPayouts: React.FC = () => {
  const { refreshProfile } = useAuth();

  const [balance, setBalance] = useState(0);
  const [payoutFee, setPayoutFee] = useState(50);
  const [accounts, setAccounts] = useState<NairaBankAccountItem[]>([]);
  const [transactions, setTransactions] = useState<TransactionItem[]>([]);
  const [banks, setBanks] = useState<BachsBankItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Top-up Naira Wallet
  const [topupAmount, setTopupAmount] = useState("5000");
  const [topupLoading, setTopupLoading] = useState(false);

  // Add / Verify Naira Bank Account
  const [selectedBankCode, setSelectedBankCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [resolvedName, setResolvedName] = useState("");
  const [resolving, setResolving] = useState(false);
  const [savingBank, setSavingBank] = useState(false);

  // Initiate Payout
  const [payoutBankId, setPayoutBankId] = useState("");
  const [payoutAmount, setPayoutAmount] = useState("");
  const [payoutNarration, setPayoutNarration] = useState("");
  const [sendingPayout, setSendingPayout] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [walletRes, banksRes] = await Promise.allSettled([
        paymentApi.getWallet(),
        paymentApi.getBanks("NG"),
      ]);

      if (walletRes.status === "fulfilled") {
        setBalance(walletRes.value.wallet.balance);
        setPayoutFee(walletRes.value.wallet.payoutFeeNgn);
        setAccounts(walletRes.value.accounts || []);
        setTransactions(walletRes.value.transactions || []);
        const firstAcc = walletRes.value.accounts?.[0];
        if (firstAcc && !payoutBankId) setPayoutBankId(firstAcc.id);
      }

      if (banksRes.status === "fulfilled") {
        setBanks(banksRes.value.banks || []);
      }
    } finally {
      setLoading(false);
    }
  }, [payoutBankId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleResolveAccount = async () => {
    if (!selectedBankCode || accountNumber.trim().length !== 10) {
      toast.error("Select a bank and enter a 10-digit NUBAN account number");
      return;
    }

    setResolving(true);
    setResolvedName("");
    try {
      const res = await paymentApi.resolveAccount(
        accountNumber.trim(),
        selectedBankCode
      );
      setResolvedName(res.account.accountName);
      toast.success(`Verified: ${res.account.accountName}`);
    } catch (err) {
      toast.error(getErrMsg(err, "Could not resolve Nigerian bank account"));
    } finally {
      setResolving(false);
    }
  };

  const handleSaveBankAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const bank = banks.find((b) => b.code === selectedBankCode);
    if (!bank) {
      toast.error("Please select a valid Nigerian bank");
      return;
    }

    setSavingBank(true);
    try {
      const res = await paymentApi.saveNairaAccount({
        bankCode: bank.code,
        bankName: bank.name,
        accountNumber: accountNumber.trim(),
        accountName: resolvedName || undefined,
        isDefault: accounts.length === 0,
      });
      toast.success("Naira payout bank account saved & linked with Bachs");
      setAccountNumber("");
      setResolvedName("");
      setPayoutBankId(res.account.id);
      await loadData();
    } catch (err) {
      toast.error(getErrMsg(err, "Failed to save Naira bank account"));
    } finally {
      setSavingBank(false);
    }
  };

  const handleDeleteBank = async (id: string) => {
    try {
      await paymentApi.deleteNairaAccount(id);
      toast.success("Bank account removed");
      await loadData();
    } catch (err) {
      toast.error(getErrMsg(err, "Failed to remove bank account"));
    }
  };

  const handleTopup = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(topupAmount);
    if (!Number.isFinite(amt) || amt < 100) {
      toast.error("Enter at least ₦100");
      return;
    }

    setTopupLoading(true);
    try {
      const res = await paymentApi.initializeWalletTopup(amt);
      if (res.data?.authorizationUrl) {
        window.location.href = res.data.authorizationUrl;
      }
    } catch (err) {
      toast.error(getErrMsg(err, "Failed to initialize Bachs Naira top-up"));
    } finally {
      setTopupLoading(false);
    }
  };

  const handlePayout = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(payoutAmount);
    if (!payoutBankId) {
      toast.error("Select a saved Naira bank account first");
      return;
    }
    if (!Number.isFinite(amt) || amt < 100) {
      toast.error("Minimum Naira payout is ₦100");
      return;
    }

    setSendingPayout(true);
    try {
      const res = await paymentApi.createPayout({
        bankDetailId: payoutBankId,
        amountNgn: amt,
        narration: payoutNarration.trim() || undefined,
      });
      toast.success(res.message || "Naira payout initiated via Bachs");
      setPayoutAmount("");
      setPayoutNarration("");
      await Promise.all([loadData(), refreshProfile()]);
    } catch (err) {
      toast.error(getErrMsg(err, "Failed to execute Naira payout"));
    } finally {
      setSendingPayout(false);
    }
  };

  const parsedPayout = Number(payoutAmount || 0);
  const totalDebit = parsedPayout > 0 ? parsedPayout + payoutFee : 0;

  return (
    <div className="w-full mx-auto px-6 py-12 space-y-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-stone-200 pb-6">
        <div>
          <p className="text-[10px] font-mono uppercase tracking-[0.25em] text-elrey-accent font-bold">
            // NAIRA SETTLEMENT · BACHS PAYMENTS & PAYOUTS
          </p>
          <h1 className="text-3xl font-light text-stone-900 mt-1">
            Naira Wallet & <span className="font-semibold">Bank Payouts</span>
          </h1>
          <p className="text-xs text-stone-500 mt-1">
            Fund your NGN balance via Bachs Checkout, verify Nigerian bank
            details, and make payouts directly to your account.
          </p>
        </div>

        <div className="bg-[#F5F2EB] border border-stone-200 rounded-sm px-6 py-4">
          <p className="text-[10px] font-mono uppercase tracking-widest text-stone-500">
            Available Naira Balance
          </p>
          <p className="text-2xl font-mono font-bold text-stone-900 mt-0.5">
            ₦{balance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </p>
        </div>
      </div>

      {/* Top Row: Fund Wallet & Make Payout */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Fund Wallet via Bachs */}
        <form
          onSubmit={handleTopup}
          className="bg-white border border-stone-200 rounded-sm p-6 space-y-5 shadow-sm"
        >
          <div>
            <h2 className="text-xs font-mono font-bold uppercase tracking-widest text-elrey-accent">
              01 // Fund Naira Wallet (Bachs Checkout)
            </h2>
            <p className="text-xs text-stone-500 mt-1">
              Deposit Naira to buy global Telnyx phone numbers or hold funds for payouts.
            </p>
          </div>

          <div>
            <label className="block text-[10px] font-mono uppercase text-stone-500 mb-1.5">
              Amount (NGN)
            </label>
            <input
              type="number"
              min={100}
              step="100"
              value={topupAmount}
              onChange={(e) => setTopupAmount(e.target.value)}
              className="w-full border border-stone-200 rounded-sm px-3 py-2.5 text-sm font-mono bg-[#FDFBF7] focus:border-elrey-accent outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={topupLoading}
            className="w-full py-3 bg-elrey-primary text-white text-[11px] font-mono font-bold uppercase tracking-[0.25em] rounded-sm hover:bg-elrey-accent transition cursor-pointer disabled:opacity-50"
          >
            {topupLoading ? "Opening Bachs Checkout..." : "Fund Naira Wallet"}
          </button>
        </form>

        {/* Make Payout with Naira Details */}
        <form
          onSubmit={handlePayout}
          className="bg-white border border-stone-200 rounded-sm p-6 space-y-5 shadow-sm"
        >
          <div>
            <h2 className="text-xs font-mono font-bold uppercase tracking-widest text-elrey-accent">
              02 // Send Naira Payout (Bachs Payouts)
            </h2>
            <p className="text-xs text-stone-500 mt-1">
              Withdraw NGN to your verified Nigerian bank account (₦{payoutFee} Bachs transfer fee).
            </p>
          </div>

          <div>
            <label className="block text-[10px] font-mono uppercase text-stone-500 mb-1.5">
              Destination Naira Bank Account
            </label>
            <select
              value={payoutBankId}
              onChange={(e) => setPayoutBankId(e.target.value)}
              className="w-full border border-stone-200 rounded-sm px-3 py-2.5 text-xs font-mono bg-[#FDFBF7] focus:border-elrey-accent outline-none"
            >
              <option value="">-- Select saved Naira account --</option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.bankName} · {acc.accountNumber} ({acc.accountName})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-mono uppercase text-stone-500 mb-1.5">
                Payout Amount (NGN)
              </label>
              <input
                type="number"
                min={100}
                step="50"
                value={payoutAmount}
                onChange={(e) => setPayoutAmount(e.target.value)}
                placeholder="5000"
                className="w-full border border-stone-200 rounded-sm px-3 py-2 text-xs font-mono bg-[#FDFBF7]"
              />
            </div>

            <div>
              <label className="block text-[10px] font-mono uppercase text-stone-500 mb-1.5">
                Narration (Optional)
              </label>
              <input
                type="text"
                value={payoutNarration}
                onChange={(e) => setPayoutNarration(e.target.value)}
                placeholder="OxidLabs payout"
                className="w-full border border-stone-200 rounded-sm px-3 py-2 text-xs font-mono bg-[#FDFBF7]"
              />
            </div>
          </div>

          {totalDebit > 0 && (
            <div className="text-[11px] font-mono text-stone-600 bg-[#F5F2EB] px-3 py-2 rounded">
              Total debit: ₦{parsedPayout.toLocaleString()} + ₦{payoutFee} fee ={" "}
              <strong className="text-stone-900">
                ₦{totalDebit.toLocaleString()}
              </strong>
            </div>
          )}

          <button
            type="submit"
            disabled={sendingPayout || accounts.length === 0}
            className="w-full py-3 bg-elrey-accent text-white text-[11px] font-mono font-bold uppercase tracking-[0.25em] rounded-sm hover:bg-elrey-primary transition cursor-pointer disabled:opacity-40"
          >
            {sendingPayout ? "Sending Payout..." : "Send Naira Payout"}
          </button>
        </form>
      </div>

      {/* Add & Manage Naira Bank Details */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleSaveBankAccount}
          className="bg-white border border-stone-200 rounded-sm p-6 space-y-4 shadow-sm"
        >
          <h2 className="text-xs font-mono font-bold uppercase tracking-widest text-stone-800">
            Add Naira Bank Details
          </h2>

          <div>
            <label className="block text-[10px] font-mono uppercase text-stone-500 mb-1.5">
              Nigerian Bank (from Bachs)
            </label>
            <select
              value={selectedBankCode}
              onChange={(e) => {
                setSelectedBankCode(e.target.value);
                setResolvedName("");
              }}
              className="w-full border border-stone-200 rounded-sm px-3 py-2 text-xs font-mono bg-[#FDFBF7]"
            >
              <option value="">
                {banks.length > 0
                  ? "-- Choose a Nigerian Bank --"
                  : "Configure BACHS_API_KEY to load Nigerian banks"}
              </option>
              {banks.map((b) => (
                <option key={b.code} value={b.code}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-mono uppercase text-stone-500 mb-1.5">
              10-Digit Account Number (NUBAN)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={10}
                value={accountNumber}
                onChange={(e) => {
                  setAccountNumber(e.target.value.replace(/\D/g, ""));
                  setResolvedName("");
                }}
                placeholder="0123456789"
                className="flex-1 border border-stone-200 rounded-sm px-3 py-2 text-xs font-mono bg-[#FDFBF7]"
              />
              <button
                type="button"
                onClick={handleResolveAccount}
                disabled={resolving || !selectedBankCode || accountNumber.length !== 10}
                className="px-4 py-2 border border-elrey-accent text-elrey-accent text-[10px] font-mono font-bold uppercase tracking-widest rounded-sm hover:bg-elrey-accent hover:text-white transition cursor-pointer disabled:opacity-40"
              >
                {resolving ? "Checking..." : "Verify"}
              </button>
            </div>
          </div>

          {resolvedName && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-sm px-3 py-2 text-xs font-mono text-emerald-800">
              Verified Account Holder: <strong>{resolvedName}</strong>
            </div>
          )}

          <button
            type="submit"
            disabled={savingBank || !selectedBankCode || accountNumber.length !== 10}
            className="w-full py-3 bg-stone-900 text-white text-[10px] font-mono font-bold uppercase tracking-widest rounded-sm hover:bg-elrey-accent transition cursor-pointer disabled:opacity-40"
          >
            {savingBank ? "Registering with Bachs..." : "Save Naira Bank Account"}
          </button>
        </form>

        {/* Saved Naira Accounts */}
        <div className="bg-white border border-stone-200 rounded-sm p-6 space-y-4 shadow-sm">
          <h2 className="text-xs font-mono font-bold uppercase tracking-widest text-stone-800">
            Saved Naira Destinations ({accounts.length})
          </h2>

          {loading ? (
            <p className="text-xs font-mono text-stone-400">Loading...</p>
          ) : accounts.length === 0 ? (
            <p className="text-xs font-mono text-stone-500">
              No Naira bank accounts saved yet.
            </p>
          ) : (
            <div className="space-y-3">
              {accounts.map((acc) => (
                <div
                  key={acc.id}
                  className="border border-stone-200 rounded-sm p-3.5 flex items-center justify-between bg-[#FDFBF7]"
                >
                  <div>
                    <p className="text-xs font-mono font-bold text-stone-900">
                      {acc.accountName}
                    </p>
                    <p className="text-[11px] font-mono text-stone-500">
                      {acc.bankName} · {acc.accountNumber} ·{" "}
                      <span className="uppercase">{acc.destinationStatus}</span>
                    </p>
                  </div>
                  <button
                    onClick={() => void handleDeleteBank(acc.id)}
                    className="text-[10px] font-mono uppercase text-rose-600 hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Transaction & Payout Ledger */}
      <div className="bg-white border border-stone-200 rounded-sm p-6 space-y-4 shadow-sm">
        <h2 className="text-xs font-mono font-bold uppercase tracking-widest text-stone-800">
          Naira Transaction & Payout History ({transactions.length})
        </h2>

        {transactions.length === 0 ? (
          <p className="text-xs font-mono text-stone-500">No transactions yet.</p>
        ) : (
          <div className="divide-y divide-stone-100">
            {transactions.map((tx) => (
              <div
                key={tx.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-mono"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-stone-900 uppercase">
                      {tx.type.replace(/_/g, " ")}
                    </span>
                    <span
                      className={`text-[10px] uppercase px-2 py-0.5 rounded font-bold ${tx.status === "successful"
                          ? "bg-emerald-50 text-emerald-700"
                          : tx.status === "failed"
                            ? "bg-rose-50 text-rose-700"
                            : "bg-amber-50 text-amber-700"
                        }`}
                    >
                      {tx.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-stone-500 mt-0.5">
                    {tx.narration || tx.providerTransactionId || tx.id}
                  </p>
                  {tx.failureReason && (
                    <p className="text-[11px] text-rose-600">{tx.failureReason}</p>
                  )}
                </div>

                <div className="text-right">
                  <p className="font-bold text-stone-900">
                    ₦{tx.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    {tx.fee > 0 && (
                      <span className="text-[10px] text-stone-400 font-normal">
                        {" "}
                        (+₦{tx.fee} fee)
                      </span>
                    )}
                  </p>
                  <p className="text-[10px] text-stone-400">
                    {new Date(tx.createdAt).toLocaleString()}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default NairaPayouts;
