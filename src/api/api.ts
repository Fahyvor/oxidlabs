import axios from "axios";

export interface ShortenResponse {
  message: string;
  shortUrl: string;
  shortCode?: string;
  originalUrl: string;
}

export interface ApiError {
  error: string;
  message?: string;
}

export interface RedirectResponse {
  originalUrl: string;
}

export interface VideoFormat {
  formatId: string;
  ext: string;
  resolution: string | null;
  filesize: number | null;
  note?: string;
}

export interface VideoInfoResponse {
  title: string;
  thumbnail: string;
  duration: number;
  uploader: string;
  platform: string;
  formats: VideoFormat[];
}

export interface NumberPriceQuote {
  upfrontCostUsd: number;
  monthlyCostUsd: number;
  totalUsd: number;
  fxRate: number;
  markupNgn: number;
  amountNgn: number;
  telnyxCurrency: string;
}

export interface AvailablePhoneNumber {
  phoneNumber: string;
  countryCode: string;
  administrativeArea: string | null;
  locality: string | null;
  rateCenter: string | null;
  bestEffort: boolean;
  quickship: boolean;
  reservable: boolean;
  vanityFormat: string | null;
  features: string[];
  pricing: NumberPriceQuote;
}

export interface CountryCoverageItem {
  country_code: string;
  country_name?: string;
  features?: string[];
}

export interface RegulatoryProfileItem {
  id: string;
  countryCode: string;
  phoneNumberType: string;
  firstName: string;
  lastName: string;
  businessName?: string | null;
  streetAddress: string;
  locality: string;
  postalCode: string;
  telnyxAddressId?: string | null;
  telnyxRequirementGroupId?: string | null;
  status: string;
}

export interface OwnedPhoneNumber {
  id: string;
  telnyxPhoneNumberId?: string | null;
  phoneNumber: string;
  countryCode: string;
  phoneNumberType?: string | null;
  locality?: string | null;
  administrativeArea?: string | null;
  features?: string[] | null;
  upfrontCostUsd?: string | number | null;
  monthlyCostUsd?: string | number | null;
  status: string;
  connectionId?: string | null;
  messagingProfileId?: string | null;
  customerReference?: string | null;
  purchasedAt: string;
}

export interface PhoneNumberOrderItem {
  id: string;
  phoneNumber: string;
  countryCode: string;
  phoneNumberType: string;
  locality?: string | null;
  amountNgn: string | number;
  totalUsd: string | number;
  paymentMethod: string;
  status: string;
  telnyxOrderId?: string | null;
  bachsCheckoutId?: string | null;
  failureReason?: string | null;
  createdAt: string;
  provisionedAt?: string | null;
  ownedPhoneNumber?: OwnedPhoneNumber | null;
}

export interface BachsBankItem {
  name: string;
  code: string;
}

export interface NairaBankAccountItem {
  id: string;
  bankCode: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  currency: string;
  bachsDestinationId?: string | null;
  destinationStatus: string;
  verified: boolean;
  isDefault: boolean;
}

export interface TransactionItem {
  id: string;
  type: string;
  status: string;
  amount: number;
  fee: number;
  currency: string;
  provider: string;
  providerTransactionId?: string | null;
  providerPayoutId?: string | null;
  narration?: string | null;
  failureReason?: string | null;
  createdAt: string;
  paidAt?: string | null;
  bankDetail?: NairaBankAccountItem | null;
}

// Dual-mode nub-stack API root: proxied to Express in dev, same-origin in prod
const BASE_URL = "/api";

const api = axios.create({
  baseURL: BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

export const getStoredToken = (): string | null => {
  const auth = sessionStorage.getItem("auth");
  if (!auth) return null;
  try {
    const parsed = JSON.parse(auth) as { token?: string };
    return parsed.token || null;
  } catch {
    return null;
  }
};

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      sessionStorage.removeItem("auth");
      if (window.location.pathname !== "/login") {
        window.location.href = "/login";
      }
    }
    return Promise.reject(err);
  }
);

export const getGoogleLoginUrl = (returnTo?: string) => {
  const params = new URLSearchParams();
  if (returnTo) {
    params.append("returnTo", returnTo);
  }
  return `${BASE_URL}/auth/google?${params.toString()}`;
};

// ==============================
// URL SHORTENER
// ==============================
export const getRedirectUrl = async (slug: string) => {
  return api.get<RedirectResponse>(`/url/${encodeURIComponent(slug)}`);
};

export const shortenUrl = async (url: string, shortenedUrl?: string) => {
  const res = await api.post<ShortenResponse>("/url/shorten", {
    url,
    shortenedUrl,
  });
  return res.data;
};

// ==============================
// VIDEO DOWNLOADER
// ==============================
export const buildDownloadUrl = (
  videoUrl: string,
  format: string = "best"
): string => {
  const params = new URLSearchParams({ url: videoUrl, format });
  const token = getStoredToken();
  if (token) params.set("token", token);
  return `${BASE_URL}/video/download?${params.toString()}`;
};

export const getVideoInfo = async (videoUrl: string) => {
  const res = await api.get<VideoInfoResponse>("/video/info", {
    params: { url: videoUrl },
  });
  return res.data;
};

// ==============================
// TELNYX GLOBAL PHONE NUMBERS
// ==============================
export const phoneApi = {
  getCountries: async () => {
    const res = await api.get<{
      success: boolean;
      configured: boolean;
      fxRate: number;
      markupNgn: number;
      countries: CountryCoverageItem[];
    }>("/numbers/countries");
    return res.data;
  },

  search: async (params: {
    country_code: string;
    phone_number_type?: string;
    locality?: string;
    administrative_area?: string;
    national_destination_code?: string;
    starts_with?: string;
    contains?: string;
    ends_with?: string;
    features?: string[];
    quickship?: boolean;
    reservable?: boolean;
    limit?: number;
  }) => {
    const query: Record<string, string | number | boolean> = {
      country_code: params.country_code,
    };
    if (params.phone_number_type) query.phone_number_type = params.phone_number_type;
    if (params.locality) query.locality = params.locality;
    if (params.administrative_area) query.administrative_area = params.administrative_area;
    if (params.national_destination_code) {
      query.national_destination_code = params.national_destination_code;
    }
    if (params.starts_with) query.starts_with = params.starts_with;
    if (params.contains) query.contains = params.contains;
    if (params.ends_with) query.ends_with = params.ends_with;
    if (params.features && params.features.length > 0) {
      query.features = params.features.join(",");
    }
    if (params.quickship) query.quickship = true;
    if (params.reservable) query.reservable = true;
    if (params.limit) query.limit = params.limit;

    const res = await api.get<{
      success: boolean;
      count: number;
      fxRate: number;
      markupNgn: number;
      numbers: AvailablePhoneNumber[];
    }>("/numbers/search", { params: query });
    return res.data;
  },

  checkRequirements: async (phoneNumber: string, countryCode?: string, phoneNumberType?: string) => {
    const res = await api.get<{
      success: boolean;
      requiresDocumentation: boolean;
      requirements: Array<{
        phone_number?: string;
        regulatory_requirements?: Array<{
          id?: string;
          field_type?: string;
          name?: string;
          description?: string;
        }>;
      }>;
      savedProfiles: RegulatoryProfileItem[];
    }>("/numbers/requirements", {
      params: {
        phone_number: phoneNumber,
        country_code: countryCode,
        phone_number_type: phoneNumberType,
      },
    });
    return res.data;
  },

  createRegulatoryProfile: async (payload: {
    countryCode: string;
    phoneNumberType: string;
    firstName: string;
    lastName: string;
    businessName?: string;
    streetAddress: string;
    extendedAddress?: string;
    locality: string;
    administrativeArea?: string;
    postalCode: string;
  }) => {
    const res = await api.post<{ success: boolean; profile: RegulatoryProfileItem }>(
      "/numbers/regulatory-profiles",
      payload
    );
    return res.data;
  },

  reserveNumber: async (phoneNumber: string) => {
    const res = await api.post<{ success: boolean; reservationId: string | null }>(
      "/numbers/reserve",
      { phoneNumber }
    );
    return res.data;
  },

  initializeCheckout: async (payload: {
    phoneNumber: string;
    countryCode: string;
    phoneNumberType: string;
    locality?: string | null;
    administrativeArea?: string | null;
    features?: string[];
    upfrontCostUsd: number;
    monthlyCostUsd: number;
    reservable: boolean;
    reserveFirst: boolean;
    requirementGroupId?: string;
    connectionId?: string;
    messagingProfileId?: string;
    customerReference?: string;
    paymentMethod: "bachs_checkout" | "naira_wallet";
    payerName?: string;
    payerEmail?: string;
    payerPhone?: string;
    refundBankDetailId?: string;
  }) => {
    const res = await api.post<{
      success: boolean;
      paymentMethod: string;
      message?: string;
      order?: PhoneNumberOrderItem;
      data?: {
        orderId: string;
        reference: string;
        checkoutId: string;
        authorizationUrl: string;
        amountNgn: number;
        totalUsd: number;
      };
    }>("/numbers/orders/checkout", payload);
    return res.data;
  },

  verifyOrderPayment: async (payload: {
    orderId?: string;
    checkoutId?: string;
    chargeId?: string;
  }) => {
    const res = await api.post<{
      success: boolean;
      pending?: boolean;
      alreadyProcessed?: boolean;
      message?: string;
      order?: PhoneNumberOrderItem;
    }>("/numbers/orders/verify", payload);
    return res.data;
  },

  listOrders: async () => {
    const res = await api.get<{ success: boolean; orders: PhoneNumberOrderItem[] }>(
      "/numbers/orders"
    );
    return res.data;
  },

  syncOrderStatus: async (orderId: string) => {
    const res = await api.post<{ success: boolean; order: PhoneNumberOrderItem }>(
      `/numbers/orders/${encodeURIComponent(orderId)}/sync`
    );
    return res.data;
  },

  listMine: async () => {
    const res = await api.get<{ success: boolean; numbers: OwnedPhoneNumber[] }>(
      "/numbers/mine"
    );
    return res.data;
  },

  updateMine: async (
    id: string,
    payload: {
      connectionId?: string | null;
      messagingProfileId?: string | null;
      customerReference?: string | null;
    }
  ) => {
    const res = await api.patch<{ success: boolean; number: OwnedPhoneNumber }>(
      `/numbers/mine/${encodeURIComponent(id)}`,
      payload
    );
    return res.data;
  },
};

// ==============================
// BACHS NAIRA PAYMENTS & PAYOUTS
// ==============================
export const paymentApi = {
  getBanks: async (country = "NG") => {
    const res = await api.get<{ success: boolean; banks: BachsBankItem[] }>(
      "/payments/banks",
      { params: { country } }
    );
    return res.data;
  },

  resolveAccount: async (accountNumber: string, bankCode: string) => {
    const res = await api.post<{
      success: boolean;
      account: { accountNumber: string; accountName: string; bankCode: string };
    }>("/payments/resolve-account", { accountNumber, bankCode, country: "NG" });
    return res.data;
  },

  listNairaAccounts: async () => {
    const res = await api.get<{ success: boolean; accounts: NairaBankAccountItem[] }>(
      "/payments/naira-accounts"
    );
    return res.data;
  },

  saveNairaAccount: async (payload: {
    bankCode: string;
    bankName: string;
    accountNumber: string;
    accountName?: string;
    isDefault?: boolean;
  }) => {
    const res = await api.post<{ success: boolean; account: NairaBankAccountItem }>(
      "/payments/naira-accounts",
      payload
    );
    return res.data;
  },

  deleteNairaAccount: async (id: string) => {
    const res = await api.delete<{ success: boolean }>(`/payments/naira-accounts/${encodeURIComponent(id)}`);
    return res.data;
  },

  getWallet: async () => {
    const res = await api.get<{
      success: boolean;
      wallet: {
        currency: string;
        balance: number;
        payoutFeeNgn: number;
        usdToNgnRate: number;
      };
      accounts: NairaBankAccountItem[];
      transactions: TransactionItem[];
    }>("/payments/wallet");
    return res.data;
  },

  initializeWalletTopup: async (amountNgn: number) => {
    const res = await api.post<{
      success: boolean;
      data: {
        transactionId: string;
        reference: string;
        checkoutId: string;
        authorizationUrl: string;
        amountNgn: number;
      };
    }>("/payments/wallet/topup", { amountNgn });
    return res.data;
  },

  verifyWalletTopup: async (payload: {
    transactionId?: string;
    checkoutId?: string;
  }) => {
    const res = await api.post<{
      success: boolean;
      pending?: boolean;
      nairaBalance?: number;
      message?: string;
    }>("/payments/wallet/verify", payload);
    return res.data;
  },

  createPayout: async (payload: {
    bankDetailId: string;
    amountNgn: number;
    narration?: string;
  }) => {
    const res = await api.post<{
      success: boolean;
      payout: TransactionItem;
      nairaBalance: number;
      message: string;
    }>("/payments/payouts", payload);
    return res.data;
  },
};

export default api;
