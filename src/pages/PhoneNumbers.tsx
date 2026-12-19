import React, { useEffect, useState, useCallback } from "react";
import { AxiosError } from "axios";
import { toast } from "sleek-toast";
import {
  phoneApi,
  paymentApi,
  type AvailablePhoneNumber,
  type CountryCoverageItem,
  type OwnedPhoneNumber,
  type PhoneNumberOrderItem,
  type RegulatoryProfileItem,
  type NairaBankAccountItem,
} from "../api/api";
import { useAuth } from "../context/AuthContext";

type TabId = "search" | "mine" | "orders";

const POPULAR_COUNTRIES = [
  { code: "US", label: "US" },
  { code: "GB", label: "UK (GB)" },
  { code: "CA", label: "Canada" },
  { code: "DE", label: "Germany" },
  { code: "FR", label: "France" },
  { code: "NL", label: "Netherlands" },
  { code: "AU", label: "Australia" },
  { code: "NG", label: "Nigeria" },
];

const FEATURE_OPTIONS = ["voice", "sms", "mms", "fax"];

function getErrorMessage(err: unknown, fallback: string): string {
  const axiosErr = err as AxiosError<{ error?: string; message?: string }>;
  return axiosErr.response?.data?.error || axiosErr.response?.data?.message || fallback;
}

const PhoneNumbers: React.FC = () => {
  const { user, refreshProfile } = useAuth();
  const [activeTab, setActiveTab] = useState<TabId>("search");

  // Countries & Pricing Metadata
  const [countries, setCountries] = useState<CountryCoverageItem[]>([]);
  const [telnyxConfigured, setTelnyxConfigured] = useState(true);
  const [fxRate, setFxRate] = useState<number>(1600);

  // Search Filters
  const [countryCode, setCountryCode] = useState("US");
  const [numberType, setNumberType] = useState("local");
  const [locality, setLocality] = useState("");
  const [administrativeArea, setAdministrativeArea] = useState("");
  const [areaCode, setAreaCode] = useState("");
  const [startsWith, setStartsWith] = useState("");
  const [contains, setContains] = useState("");
  const [endsWith, setEndsWith] = useState("");
  const [selectedFeatures, setSelectedFeatures] = useState<string[]>(["voice", "sms"]);
  const [quickshipOnly, setQuickshipOnly] = useState(false);

  // Search Results
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<AvailablePhoneNumber[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  // Owned Numbers & Orders
  const [ownedNumbers, setOwnedNumbers] = useState<OwnedPhoneNumber[]>([]);
  const [orders, setOrders] = useState<PhoneNumberOrderItem[]>([]);
  const [loadingMine, setLoadingMine] = useState(false);
  const [syncingOrderId, setSyncingOrderId] = useState<string | null>(null);

  // Inline Routing Edit State
  const [editingNumberId, setEditingNumberId] = useState<string | null>(null);
  const [editConnId, setEditConnId] = useState("");
  const [editMsgProfileId, setEditMsgProfileId] = useState("");
  const [editCustRef, setEditCustRef] = useState("");
  const [savingRouting, setSavingRouting] = useState(false);

  // Purchase / Checkout Drawer State
  const [selectedNum, setSelectedNum] = useState<AvailablePhoneNumber | null>(null);
  const [checkingReq, setCheckingReq] = useState(false);
  const [requiresDocs, setRequiresDocs] = useState(false);
  const [reqDetails, setReqDetails] = useState<Array<{ name?: string; description?: string; field_type?: string }>>([]);
  const [savedRegProfiles, setSavedRegProfiles] = useState<RegulatoryProfileItem[]>([]);
  const [selectedRegGroupId, setSelectedRegGroupId] = useState("");
  const [showNewRegForm, setShowNewRegForm] = useState(false);
  const [creatingReg, setCreatingReg] = useState(false);
  const [regForm, setRegForm] = useState({
    firstName: "",
    lastName: "",
    businessName: "",
    streetAddress: "",
    locality: "",
    administrativeArea: "",
    postalCode: "",
  });

  // Checkout Form
  const [paymentMethod, setPaymentMethod] = useState<"bachs_checkout" | "naira_wallet">("bachs_checkout");
  const [reserveFirst, setReserveFirst] = useState(true);
  const [payerName, setPayerName] = useState(user?.name || "");
  const [payerEmail, setPayerEmail] = useState(user?.email || "");
  const [payerPhone, setPayerPhone] = useState("");
  const [nairaAccounts, setNairaAccounts] = useState<NairaBankAccountItem[]>([]);
  const [refundBankDetailId, setRefundBankDetailId] = useState("");
  const [customConnectionId, setCustomConnectionId] = useState("");
  const [customMessagingProfileId, setCustomMessagingProfileId] = useState("");
  const [submittingCheckout, setSubmittingCheckout] = useState(false);

  const loadInitialData = useCallback(async () => {
    try {
      const [countryRes, bankRes] = await Promise.allSettled([
        phoneApi.getCountries(),
        paymentApi.listNairaAccounts(),
      ]);
      if (countryRes.status === "fulfilled") {
        setCountries(countryRes.value.countries || []);
        setTelnyxConfigured(countryRes.value.configured);
        setFxRate(countryRes.value.fxRate || 1600);
      }
      if (bankRes.status === "fulfilled") {
        setNairaAccounts(bankRes.value.accounts || []);
        const def = bankRes.value.accounts?.find((a) => a.isDefault) || bankRes.value.accounts?.[0];
        if (def) setRefundBankDetailId(def.id);
      }
    } catch {
      // ignore initial metadata errors
    }
  }, []);

  const loadOwnedAndOrders = useCallback(async () => {
    setLoadingMine(true);
    try {
      const [mineRes, orderRes] = await Promise.all([
        phoneApi.listMine(),
        phoneApi.listOrders(),
      ]);
      setOwnedNumbers(mineRes.numbers || []);
      setOrders(orderRes.orders || []);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to load your numbers and orders"));
    } finally {
      setLoadingMine(false);
    }
  }, []);

  useEffect(() => {
    void loadInitialData();
    void loadOwnedAndOrders();
  }, [loadInitialData, loadOwnedAndOrders]);

  useEffect(() => {
    if (user?.name && !payerName) setPayerName(user.name);
    if (user?.email && !payerEmail) setPayerEmail(user.email);
  }, [user, payerName, payerEmail]);

  const toggleFeature = (feat: string) => {
    setSelectedFeatures((prev) =>
      prev.includes(feat) ? prev.filter((f) => f !== feat) : [...prev, feat]
    );
  };

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSearching(true);
    setHasSearched(true);
    try {
      const res = await phoneApi.search({
        country_code: countryCode,
        phone_number_type: numberType || undefined,
        locality: locality.trim() || undefined,
        administrative_area: administrativeArea.trim() || undefined,
        national_destination_code: areaCode.trim() || undefined,
        starts_with: startsWith.trim() || undefined,
        contains: contains.trim() || undefined,
        ends_with: endsWith.trim() || undefined,
        features: selectedFeatures,
        quickship: quickshipOnly || undefined,
        limit: 24,
      });
      setResults(res.numbers || []);
      if ((res.numbers || []).length === 0) {
        toast.info("No phone numbers matched your filters. Try broadening your search.");
      }
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to search Telnyx inventory"));
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const openAcquireModal = async (num: AvailablePhoneNumber) => {
    setSelectedNum(num);
    setCheckingReq(true);
    setRequiresDocs(false);
    setReqDetails([]);
    setSelectedRegGroupId("");
    setShowNewRegForm(false);

    try {
      const reqRes = await phoneApi.checkRequirements(
        num.phoneNumber,
        num.countryCode,
        numberType
      );
      setRequiresDocs(reqRes.requiresDocumentation);
      const flattened = (reqRes.requirements || []).flatMap(
        (r) => r.regulatory_requirements || []
      );
      setReqDetails(flattened);
      setSavedRegProfiles(reqRes.savedProfiles || []);
      const readyProfile = reqRes.savedProfiles?.find(
        (p) => p.telnyxRequirementGroupId
      );
      if (readyProfile?.telnyxRequirementGroupId) {
        setSelectedRegGroupId(readyProfile.telnyxRequirementGroupId);
      }
    } catch {
      // Non-blocking if requirements endpoint unavailable
    } finally {
      setCheckingReq(false);
    }
  };

  const handleCreateRegProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNum) return;
    setCreatingReg(true);
    try {
      const res = await phoneApi.createRegulatoryProfile({
        countryCode: selectedNum.countryCode,
        phoneNumberType: numberType || "local",
        ...regForm,
      });
      setSavedRegProfiles((prev) => [res.profile, ...prev]);
      if (res.profile.telnyxRequirementGroupId) {
        setSelectedRegGroupId(res.profile.telnyxRequirementGroupId);
      }
      setShowNewRegForm(false);
      toast.success("Regulatory profile & address created on Telnyx");
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not create regulatory profile"));
    } finally {
      setCreatingReg(false);
    }
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNum) return;

    setSubmittingCheckout(true);
    try {
      const res = await phoneApi.initializeCheckout({
        phoneNumber: selectedNum.phoneNumber,
        countryCode: selectedNum.countryCode,
        phoneNumberType: numberType || "local",
        locality: selectedNum.locality,
        administrativeArea: selectedNum.administrativeArea,
        features: selectedNum.features,
        upfrontCostUsd: selectedNum.pricing.upfrontCostUsd,
        monthlyCostUsd: selectedNum.pricing.monthlyCostUsd,
        reservable: selectedNum.reservable,
        reserveFirst,
        requirementGroupId: selectedRegGroupId || undefined,
        connectionId: customConnectionId.trim() || undefined,
        messagingProfileId: customMessagingProfileId.trim() || undefined,
        paymentMethod,
        payerName: payerName.trim() || undefined,
        payerEmail: payerEmail.trim() || undefined,
        payerPhone: payerPhone.trim() || undefined,
        refundBankDetailId: refundBankDetailId || undefined,
      });

      if (paymentMethod === "naira_wallet") {
        toast.success(res.message || "Phone number provisioned!");
        setSelectedNum(null);
        await Promise.all([refreshProfile(), loadOwnedAndOrders()]);
        setActiveTab("mine");
        return;
      }

      if (res.data?.authorizationUrl) {
        toast.success("Redirecting to Bachs Naira Checkout...");
        window.location.href = res.data.authorizationUrl;
      } else {
        toast.error("No Bachs checkout URL returned");
      }
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to initiate phone number purchase"));
    } finally {
      setSubmittingCheckout(false);
    }
  };

  const handleSyncOrder = async (orderId: string) => {
    setSyncingOrderId(orderId);
    try {
      await phoneApi.syncOrderStatus(orderId);
      await loadOwnedAndOrders();
      toast.success("Telnyx order status refreshed");
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to sync Telnyx order"));
    } finally {
      setSyncingOrderId(null);
    }
  };

  const handleSaveRouting = async (id: string) => {
    setSavingRouting(true);
    try {
      await phoneApi.updateMine(id, {
        connectionId: editConnId.trim() || null,
        messagingProfileId: editMsgProfileId.trim() || null,
        customerReference: editCustRef.trim() || null,
      });
      toast.success("Telnyx number routing updated");
      setEditingNumberId(null);
      await loadOwnedAndOrders();
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to update routing"));
    } finally {
      setSavingRouting(false);
    }
  };

  return (
    <div className="w-full mx-auto px-6 py-12 space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-stone-200 pb-6">
        <div>
          <p className="text-[10px] font-mono uppercase tracking-[0.25em] text-elrey-accent font-bold">
            // GLOBAL TELEPHONY · TELNYX + BACHS
          </p>
          <h1 className="text-3xl font-light text-stone-900 mt-1">
            Acquire Global <span className="font-semibold">Phone Numbers</span>
          </h1>
          <p className="text-xs text-stone-500 mt-1">
            Search live Telnyx inventory worldwide and settle in Nigerian Naira
            (₦{fxRate.toLocaleString()}/USD).
          </p>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 bg-[#F5F2EB] p-1 rounded border border-stone-200">
          {[
            { id: "search" as TabId, label: "Search & Buy" },
            { id: "mine" as TabId, label: `My Numbers (${ownedNumbers.length})` },
            { id: "orders" as TabId, label: `Orders (${orders.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 text-[11px] font-mono font-bold uppercase tracking-wider rounded-sm transition cursor-pointer ${activeTab === tab.id
                  ? "bg-elrey-accent text-white"
                  : "text-stone-600 hover:text-stone-900"
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {!telnyxConfigured && (
        <div className="bg-amber-50 border border-amber-200 rounded p-4 text-xs text-amber-900 font-mono">
          Notice: <strong>TELNYX_API_KEY</strong> is not set in{" "}
          <code>backend/.env</code> yet. Country list shows defaults; configure{" "}
          <code>TELNYX_API_KEY</code> and <code>BACHS_API_KEY</code> to query
          live numbers and execute real orders.
        </div>
      )}

      {/* TAB 1: SEARCH & BUY */}
      {activeTab === "search" && (
        <div className="space-y-8">
          <form
            onSubmit={handleSearch}
            className="bg-white border border-stone-200 rounded-sm p-6 shadow-sm space-y-6"
          >
            {/* Popular Country Quick Picks */}
            <div>
              <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-stone-400 mb-2">
                Quick Countries
              </label>
              <div className="flex flex-wrap gap-2">
                {POPULAR_COUNTRIES.map((c) => (
                  <button
                    type="button"
                    key={c.code}
                    onClick={() => setCountryCode(c.code)}
                    className={`px-3 py-1 text-[11px] font-mono rounded-sm border transition cursor-pointer ${countryCode === c.code
                        ? "border-elrey-accent bg-elrey-accent text-white"
                        : "border-stone-200 bg-[#FDFBF7] text-stone-700 hover:border-elrey-accent"
                      }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              <div>
                <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-stone-500 mb-1.5">
                  Country Code (ISO)
                </label>
                <select
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  className="w-full border border-stone-200 rounded-sm px-3 py-2 text-xs font-mono bg-[#FDFBF7] focus:border-elrey-accent outline-none"
                >
                  {countries.length > 0 ? (
                    countries.map((c) => (
                      <option key={c.country_code} value={c.country_code}>
                        {c.country_code}
                        {c.country_name ? ` — ${c.country_name}` : ""}
                      </option>
                    ))
                  ) : (
                    POPULAR_COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} — {c.label}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-stone-500 mb-1.5">
                  Number Type
                </label>
                <select
                  value={numberType}
                  onChange={(e) => setNumberType(e.target.value)}
                  className="w-full border border-stone-200 rounded-sm px-3 py-2 text-xs font-mono bg-[#FDFBF7] focus:border-elrey-accent outline-none"
                >
                  <option value="local">Local</option>
                  <option value="toll_free">Toll Free</option>
                  <option value="mobile">Mobile</option>
                  <option value="national">National</option>
                  <option value="shared_cost">Shared Cost</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-stone-500 mb-1.5">
                  City / Locality
                </label>
                <input
                  type="text"
                  value={locality}
                  onChange={(e) => setLocality(e.target.value)}
                  placeholder="e.g. Chicago, London"
                  className="w-full border border-stone-200 rounded-sm px-3 py-2 text-xs font-mono bg-[#FDFBF7] focus:border-elrey-accent outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-stone-500 mb-1.5">
                  State / Area Code
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={administrativeArea}
                    onChange={(e) => setAdministrativeArea(e.target.value)}
                    placeholder="NY, TX"
                    className="w-full border border-stone-200 rounded-sm px-2.5 py-2 text-xs font-mono bg-[#FDFBF7] focus:border-elrey-accent outline-none"
                  />
                  <input
                    type="text"
                    value={areaCode}
                    onChange={(e) => setAreaCode(e.target.value)}
                    placeholder="NDC/Area"
                    className="w-full border border-stone-200 rounded-sm px-2.5 py-2 text-xs font-mono bg-[#FDFBF7] focus:border-elrey-accent outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Pattern & Capabilities */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-5 pt-2 border-t border-stone-100">
              <div>
                <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-stone-500 mb-1.5">
                  Starts With
                </label>
                <input
                  type="text"
                  value={startsWith}
                  onChange={(e) => setStartsWith(e.target.value)}
                  placeholder="e.g. 312"
                  className="w-full border border-stone-200 rounded-sm px-3 py-2 text-xs font-mono bg-[#FDFBF7] focus:border-elrey-accent outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-stone-500 mb-1.5">
                  Contains Digits
                </label>
                <input
                  type="text"
                  value={contains}
                  onChange={(e) => setContains(e.target.value)}
                  placeholder="e.g. 777"
                  className="w-full border border-stone-200 rounded-sm px-3 py-2 text-xs font-mono bg-[#FDFBF7] focus:border-elrey-accent outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-stone-500 mb-1.5">
                  Ends With
                </label>
                <input
                  type="text"
                  value={endsWith}
                  onChange={(e) => setEndsWith(e.target.value)}
                  placeholder="e.g. 2026"
                  className="w-full border border-stone-200 rounded-sm px-3 py-2 text-xs font-mono bg-[#FDFBF7] focus:border-elrey-accent outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-stone-500 mb-1.5">
                  Features
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {FEATURE_OPTIONS.map((feat) => (
                    <button
                      type="button"
                      key={feat}
                      onClick={() => toggleFeature(feat)}
                      className={`px-2.5 py-1 text-[10px] font-mono uppercase rounded-sm border cursor-pointer ${selectedFeatures.includes(feat)
                          ? "border-elrey-primary bg-elrey-primary text-white"
                          : "border-stone-200 text-stone-500"
                        }`}
                    >
                      {feat}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
              <label className="inline-flex items-center gap-2 text-xs font-mono text-stone-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={quickshipOnly}
                  onChange={(e) => setQuickshipOnly(e.target.checked)}
                />
                Quickship instant activation only
              </label>

              <button
                type="submit"
                disabled={searching}
                className="px-8 py-3 bg-elrey-accent text-white text-[11px] font-mono font-bold uppercase tracking-[0.25em] rounded-sm hover:bg-elrey-primary transition cursor-pointer disabled:opacity-50"
              >
                {searching ? "Searching Telnyx..." : "Search Global Numbers"}
              </button>
            </div>
          </form>

          {/* Search Results */}
          {hasSearched && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-mono font-bold uppercase tracking-widest text-stone-600">
                  Available Inventory ({results.length})
                </h2>
              </div>

              {results.length === 0 && !searching ? (
                <div className="bg-[#F5F2EB]/60 border border-stone-200 rounded p-10 text-center text-xs text-stone-500 font-mono">
                  No numbers found for those filters. Try another city, area code, or number type.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {results.map((item) => (
                    <div
                      key={item.phoneNumber}
                      className="bg-white border border-stone-200 rounded-sm p-5 flex flex-col justify-between hover:border-elrey-accent transition shadow-sm"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-mono text-lg font-bold text-stone-900 tracking-tight">
                            {item.phoneNumber}
                          </span>
                          <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-[#F5F2EB] text-elrey-accent font-bold">
                            {item.countryCode}
                          </span>
                        </div>

                        <p className="text-xs text-stone-500 mt-1">
                          {[item.locality, item.administrativeArea, numberType]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>

                        <div className="flex flex-wrap gap-1.5 mt-3">
                          {item.features.map((f) => (
                            <span
                              key={f}
                              className="text-[9px] font-mono uppercase px-2 py-0.5 bg-stone-100 text-stone-700 rounded-sm"
                            >
                              {f}
                            </span>
                          ))}
                          {item.quickship && (
                            <span className="text-[9px] font-mono uppercase px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-sm">
                              Quickship
                            </span>
                          )}
                          {item.reservable && (
                            <span className="text-[9px] font-mono uppercase px-2 py-0.5 bg-sky-50 text-sky-700 border border-sky-200 rounded-sm">
                              Reservable
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-5 pt-4 border-t border-stone-100 flex items-end justify-between gap-3">
                        <div>
                          <p className="text-[10px] font-mono text-stone-400 uppercase">
                            ${item.pricing.upfrontCostUsd.toFixed(2)} upfront · $
                            {item.pricing.monthlyCostUsd.toFixed(2)}/mo
                          </p>
                          <p className="text-base font-mono font-bold text-stone-900 mt-0.5">
                            ₦{item.pricing.amountNgn.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                          </p>
                        </div>

                        <button
                          onClick={() => void openAcquireModal(item)}
                          className="px-4 py-2 bg-elrey-accent text-white text-[10px] font-mono font-bold uppercase tracking-widest rounded-sm hover:bg-elrey-primary transition cursor-pointer"
                        >
                          Buy Number
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: OWNED NUMBERS */}
      {activeTab === "mine" && (
        <div className="space-y-4">
          {loadingMine ? (
            <p className="text-xs font-mono text-stone-500">Loading your numbers...</p>
          ) : ownedNumbers.length === 0 ? (
            <div className="bg-[#F5F2EB]/60 border border-stone-200 rounded p-10 text-center space-y-3">
              <p className="text-xs font-mono text-stone-600">
                You have not purchased any global phone numbers yet.
              </p>
              <button
                onClick={() => setActiveTab("search")}
                className="px-5 py-2 bg-elrey-accent text-white text-[10px] font-mono uppercase tracking-widest rounded-sm cursor-pointer"
              >
                Search Numbers
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {ownedNumbers.map((num) => (
                <div
                  key={num.id}
                  className="bg-white border border-stone-200 rounded-sm p-6 space-y-4 shadow-sm"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-mono text-xl font-bold text-stone-900">
                        {num.phoneNumber}
                      </p>
                      <p className="text-xs text-stone-500 mt-0.5">
                        {[num.countryCode, num.locality, num.phoneNumberType]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <span
                      className={`text-[10px] font-mono uppercase px-2.5 py-1 rounded-sm font-bold ${num.status === "active"
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : "bg-amber-50 text-amber-700 border border-amber-200"
                        }`}
                    >
                      {num.status}
                    </span>
                  </div>

                  <div className="text-[11px] font-mono text-stone-500 space-y-1 bg-[#FDFBF7] p-3 rounded border border-stone-100">
                    <div>Connection ID: {num.connectionId || "—"}</div>
                    <div>Messaging Profile ID: {num.messagingProfileId || "—"}</div>
                    <div>Reference: {num.customerReference || "—"}</div>
                  </div>

                  {editingNumberId === num.id ? (
                    <div className="space-y-3 pt-2 border-t border-stone-100">
                      <input
                        type="text"
                        placeholder="Telnyx Connection ID"
                        value={editConnId}
                        onChange={(e) => setEditConnId(e.target.value)}
                        className="w-full border border-stone-200 rounded-sm px-3 py-2 text-xs font-mono"
                      />
                      <input
                        type="text"
                        placeholder="Telnyx Messaging Profile ID"
                        value={editMsgProfileId}
                        onChange={(e) => setEditMsgProfileId(e.target.value)}
                        className="w-full border border-stone-200 rounded-sm px-3 py-2 text-xs font-mono"
                      />
                      <input
                        type="text"
                        placeholder="Customer Reference"
                        value={editCustRef}
                        onChange={(e) => setEditCustRef(e.target.value)}
                        className="w-full border border-stone-200 rounded-sm px-3 py-2 text-xs font-mono"
                      />
                      <div className="flex gap-2">
                        <button
                          onClick={() => void handleSaveRouting(num.id)}
                          disabled={savingRouting}
                          className="px-4 py-2 bg-elrey-accent text-white text-[10px] font-mono uppercase tracking-widest rounded-sm cursor-pointer"
                        >
                          {savingRouting ? "Saving..." : "Save Routing"}
                        </button>
                        <button
                          onClick={() => setEditingNumberId(null)}
                          className="px-4 py-2 border border-stone-200 text-stone-600 text-[10px] font-mono uppercase rounded-sm cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => {
                        setEditingNumberId(num.id);
                        setEditConnId(num.connectionId || "");
                        setEditMsgProfileId(num.messagingProfileId || "");
                        setEditCustRef(num.customerReference || "");
                      }}
                      className="text-[10px] font-mono uppercase font-bold tracking-widest text-elrey-accent hover:text-elrey-primary cursor-pointer"
                    >
                      [ Configure Routing ]
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: ORDERS */}
      {activeTab === "orders" && (
        <div className="space-y-4">
          {orders.length === 0 ? (
            <div className="bg-[#F5F2EB]/60 border border-stone-200 rounded p-10 text-center text-xs font-mono text-stone-500">
              No phone number orders placed yet.
            </div>
          ) : (
            <div className="space-y-3">
              {orders.map((ord) => (
                <div
                  key={ord.id}
                  className="bg-white border border-stone-200 rounded-sm p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-base font-bold text-stone-900">
                        {ord.phoneNumber}
                      </span>
                      <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-[#F5F2EB] text-stone-700">
                        {ord.countryCode} · {ord.phoneNumberType}
                      </span>
                      <span
                        className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded font-bold ${ord.status === "active"
                            ? "bg-emerald-50 text-emerald-700"
                            : ord.status === "failed"
                              ? "bg-rose-50 text-rose-700"
                              : "bg-amber-50 text-amber-700"
                          }`}
                      >
                        {ord.status}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-stone-500">
                      Amount: ₦{Number(ord.amountNgn).toLocaleString()} (${Number(ord.totalUsd).toFixed(2)}) · Method:{" "}
                      {ord.paymentMethod} · Telnyx Order: {ord.telnyxOrderId || "pending"}
                    </p>
                    {ord.failureReason && (
                      <p className="text-[11px] font-mono text-rose-600">
                        Reason: {ord.failureReason}
                      </p>
                    )}
                  </div>

                  {ord.telnyxOrderId && (
                    <button
                      onClick={() => void handleSyncOrder(ord.id)}
                      disabled={syncingOrderId === ord.id}
                      className="px-4 py-2 border border-stone-200 hover:border-elrey-accent text-[10px] font-mono uppercase font-bold tracking-widest rounded-sm cursor-pointer"
                    >
                      {syncingOrderId === ord.id ? "Syncing..." : "Sync Telnyx Status"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ACQUISITION / CHECKOUT MODAL */}
      {selectedNum && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-stone-200 rounded-sm max-w-xl w-full p-6 sm:p-8 space-y-6 my-8 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b border-stone-100 pb-4">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-widest text-elrey-accent font-bold">
                  TELNYX ORDER & BACHS NAIRA SETTLEMENT
                </p>
                <h3 className="text-2xl font-mono font-bold text-stone-900 mt-1">
                  {selectedNum.phoneNumber}
                </h3>
                <p className="text-xs text-stone-500">
                  {[selectedNum.countryCode, selectedNum.locality, numberType]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <button
                onClick={() => setSelectedNum(null)}
                className="text-stone-400 hover:text-stone-800 font-mono text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Pricing Breakdown */}
            <div className="bg-[#F5F2EB] border border-stone-200 rounded-sm p-4 space-y-1.5 text-xs font-mono">
              <div className="flex justify-between text-stone-600">
                <span>Telnyx Upfront + 1st Month (USD):</span>
                <span>
                  ${selectedNum.pricing.upfrontCostUsd.toFixed(2)} + $
                  {selectedNum.pricing.monthlyCostUsd.toFixed(2)} = $
                  {selectedNum.pricing.totalUsd.toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between text-stone-600">
                <span>FX Rate + Service Fee:</span>
                <span>
                  ₦{selectedNum.pricing.fxRate.toLocaleString()}/$ + ₦
                  {selectedNum.pricing.markupNgn.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between text-stone-900 font-bold text-sm pt-2 border-t border-stone-200">
                <span>Total Naira Settlement:</span>
                <span>
                  ₦
                  {selectedNum.pricing.amountNgn.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                  })}
                </span>
              </div>
            </div>

            {/* Regulatory Requirements Check */}
            <div className="border border-stone-200 rounded-sm p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-stone-600">
                  Telnyx Regulatory Compliance
                </span>
                {checkingReq ? (
                  <span className="text-[10px] font-mono text-stone-400">
                    Checking...
                  </span>
                ) : requiresDocs ? (
                  <span className="text-[10px] font-mono text-amber-700 font-bold">
                    Documentation Required
                  </span>
                ) : (
                  <span className="text-[10px] font-mono text-emerald-700 font-bold">
                    Instant Provisioning Ready
                  </span>
                )}
              </div>

              {requiresDocs && (
                <div className="space-y-3 text-xs">
                  {reqDetails.length > 0 && (
                    <ul className="list-disc pl-4 text-stone-600 space-y-0.5 text-[11px]">
                      {reqDetails.map((r, i) => (
                        <li key={i}>
                          <strong>{r.name || r.field_type}:</strong>{" "}
                          {r.description || "Required by local carrier"}
                        </li>
                      ))}
                    </ul>
                  )}

                  {savedRegProfiles.length > 0 && (
                    <div>
                      <label className="block text-[10px] font-mono uppercase text-stone-500 mb-1">
                        Select Saved Requirement Group
                      </label>
                      <select
                        value={selectedRegGroupId}
                        onChange={(e) => setSelectedRegGroupId(e.target.value)}
                        className="w-full border border-stone-200 rounded-sm px-3 py-2 text-xs font-mono"
                      >
                        <option value="">-- Optional / Fulfill after order --</option>
                        {savedRegProfiles.map((p) => (
                          <option
                            key={p.id}
                            value={p.telnyxRequirementGroupId || ""}
                          >
                            {p.firstName} {p.lastName} · {p.locality} (
                            {p.telnyxRequirementGroupId ? "Ready" : "Address only"})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowNewRegForm((v) => !v)}
                    className="text-[10px] font-mono uppercase font-bold text-elrey-accent cursor-pointer"
                  >
                    {showNewRegForm
                      ? "Hide Address Form"
                      : "+ Add Local Regulatory Address"}
                  </button>

                  {showNewRegForm && (
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-stone-100">
                      <input
                        placeholder="First Name"
                        value={regForm.firstName}
                        onChange={(e) =>
                          setRegForm((f) => ({ ...f, firstName: e.target.value }))
                        }
                        className="border border-stone-200 rounded-sm px-2.5 py-1.5 text-xs"
                      />
                      <input
                        placeholder="Last Name"
                        value={regForm.lastName}
                        onChange={(e) =>
                          setRegForm((f) => ({ ...f, lastName: e.target.value }))
                        }
                        className="border border-stone-200 rounded-sm px-2.5 py-1.5 text-xs"
                      />
                      <input
                        placeholder="Business Name (optional)"
                        value={regForm.businessName}
                        onChange={(e) =>
                          setRegForm((f) => ({ ...f, businessName: e.target.value }))
                        }
                        className="col-span-2 border border-stone-200 rounded-sm px-2.5 py-1.5 text-xs"
                      />
                      <input
                        placeholder="Street Address"
                        value={regForm.streetAddress}
                        onChange={(e) =>
                          setRegForm((f) => ({ ...f, streetAddress: e.target.value }))
                        }
                        className="col-span-2 border border-stone-200 rounded-sm px-2.5 py-1.5 text-xs"
                      />
                      <input
                        placeholder="City"
                        value={regForm.locality}
                        onChange={(e) =>
                          setRegForm((f) => ({ ...f, locality: e.target.value }))
                        }
                        className="border border-stone-200 rounded-sm px-2.5 py-1.5 text-xs"
                      />
                      <input
                        placeholder="Postal Code"
                        value={regForm.postalCode}
                        onChange={(e) =>
                          setRegForm((f) => ({ ...f, postalCode: e.target.value }))
                        }
                        className="border border-stone-200 rounded-sm px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleCreateRegProfile}
                        disabled={creatingReg}
                        className="col-span-2 py-2 bg-stone-900 text-white text-[10px] font-mono uppercase tracking-widest rounded-sm cursor-pointer"
                      >
                        {creatingReg
                          ? "Registering on Telnyx..."
                          : "Save Telnyx Regulatory Address"}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Checkout Form */}
            <form onSubmit={handleCheckout} className="space-y-4">
              <div>
                <label className="block text-[10px] font-mono font-bold uppercase tracking-widest text-stone-500 mb-2">
                  Payment Method
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod("bachs_checkout")}
                    className={`p-3 border rounded-sm text-left cursor-pointer ${paymentMethod === "bachs_checkout"
                        ? "border-elrey-accent bg-elrey-accent/5"
                        : "border-stone-200"
                      }`}
                  >
                    <p className="text-xs font-mono font-bold text-stone-900">
                      Bachs Naira Checkout
                    </p>
                    <p className="text-[10px] text-stone-500 mt-0.5">
                      Pay with Nigerian card or bank transfer
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod("naira_wallet")}
                    className={`p-3 border rounded-sm text-left cursor-pointer ${paymentMethod === "naira_wallet"
                        ? "border-elrey-accent bg-elrey-accent/5"
                        : "border-stone-200"
                      }`}
                  >
                    <p className="text-xs font-mono font-bold text-stone-900">
                      Naira Wallet
                    </p>
                    <p className="text-[10px] text-stone-500 mt-0.5">
                      Balance: ₦{(user?.nairaBalance ?? 0).toLocaleString()}
                    </p>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-mono uppercase text-stone-500 mb-1">
                    Naira Payer Name
                  </label>
                  <input
                    type="text"
                    required
                    value={payerName}
                    onChange={(e) => setPayerName(e.target.value)}
                    className="w-full border border-stone-200 rounded-sm px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase text-stone-500 mb-1">
                    Receipt Email
                  </label>
                  <input
                    type="email"
                    required
                    value={payerEmail}
                    onChange={(e) => setPayerEmail(e.target.value)}
                    className="w-full border border-stone-200 rounded-sm px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-mono uppercase text-stone-500 mb-1">
                    Phone Number (Optional)
                  </label>
                  <input
                    type="tel"
                    value={payerPhone}
                    onChange={(e) => setPayerPhone(e.target.value)}
                    placeholder="+234..."
                    className="w-full border border-stone-200 rounded-sm px-3 py-2 text-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-mono uppercase text-stone-500 mb-1">
                    Refund / Payout Bank Account
                  </label>
                  <select
                    value={refundBankDetailId}
                    onChange={(e) => setRefundBankDetailId(e.target.value)}
                    className="w-full border border-stone-200 rounded-sm px-3 py-2 text-xs font-mono"
                  >
                    <option value="">-- Optional --</option>
                    {nairaAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.bankName} · {acc.accountNumber} ({acc.accountName})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  placeholder="Optional Telnyx Connection ID"
                  value={customConnectionId}
                  onChange={(e) => setCustomConnectionId(e.target.value)}
                  className="border border-stone-200 rounded-sm px-3 py-2 text-xs font-mono"
                />
                <input
                  type="text"
                  placeholder="Optional Messaging Profile ID"
                  value={customMessagingProfileId}
                  onChange={(e) => setCustomMessagingProfileId(e.target.value)}
                  className="border border-stone-200 rounded-sm px-3 py-2 text-xs font-mono"
                />
              </div>

              {selectedNum.reservable && (
                <label className="inline-flex items-center gap-2 text-xs text-stone-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={reserveFirst}
                    onChange={(e) => setReserveFirst(e.target.checked)}
                  />
                  Hold number via Telnyx 30-minute reservation during checkout
                </label>
              )}

              <button
                type="submit"
                disabled={submittingCheckout}
                className="w-full py-3.5 bg-elrey-accent text-white text-[11px] font-mono font-bold uppercase tracking-[0.25em] rounded-sm hover:bg-elrey-primary transition cursor-pointer disabled:opacity-50"
              >
                {submittingCheckout
                  ? "Processing..."
                  : paymentMethod === "naira_wallet"
                    ? `Pay ₦${selectedNum.pricing.amountNgn.toLocaleString()} from Wallet & Provision`
                    : `Continue to Bachs Checkout (₦${selectedNum.pricing.amountNgn.toLocaleString()})`}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default PhoneNumbers;
