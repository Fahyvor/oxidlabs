import axios from "axios";
import { env } from "../config/env.js";

export class TelnyxApiError extends Error {
  status: number;
  details?: unknown;

  constructor(message: string, status = 502, details?: unknown) {
    super(message);
    this.name = "TelnyxApiError";
    this.status = status;
    this.details = details;
  }
}

export interface TelnyxSearchFilters {
  countryCode: string;
  phoneNumberType?: string;
  locality?: string;
  administrativeArea?: string;
  nationalDestinationCode?: string;
  startsWith?: string;
  contains?: string;
  endsWith?: string;
  features?: string[];
  quickship?: boolean;
  reservable?: boolean;
  bestEffort?: boolean;
  limit?: number;
}

export interface TelnyxAvailableNumber {
  phone_number: string;
  record_type?: string;
  vanity_format?: string | null;
  best_effort?: boolean;
  quickship?: boolean;
  reservable?: boolean;
  region_information?: Array<{
    region_type: string;
    region_name: string;
  }>;
  cost_information?: {
    upfront_cost?: string;
    monthly_cost?: string;
    currency?: string;
  };
  features?: Array<{ name: string } | string>;
}

export interface TelnyxCountryCoverage {
  country_code: string;
  country_name?: string;
  features?: string[];
  inventory_coverage?: boolean;
  international_sms?: boolean;
  p2p?: boolean;
  quickship?: boolean;
  reservable?: boolean;
  number_types?: Record<string, unknown>;
}

export interface TelnyxRegulatoryRequirementItem {
  id?: string;
  field_type?: string;
  name?: string;
  description?: string;
  example?: string;
  acceptance_criteria?: Record<string, unknown>;
}

export interface TelnyxNumberRegulatoryResult {
  phone_number?: string;
  country_code?: string;
  phone_number_type?: string;
  regulatory_requirements?: TelnyxRegulatoryRequirementItem[];
}

function getClient() {
  if (!env.telnyxApiKey) {
    throw new TelnyxApiError(
      "TELNYX_API_KEY is not configured. Add TELNYX_API_KEY to backend/.env.",
      503
    );
  }

  return axios.create({
    baseURL: env.telnyxApiUrl.replace(/\/$/, ""),
    headers: {
      Authorization: `Bearer ${env.telnyxApiKey}`,
      "Content-Type": "application/json",
    },
    timeout: 30000,
  });
}

function extractTelnyxError(err: unknown, fallback: string): {
  message: string;
  status: number;
  details?: unknown;
} {
  if (err instanceof TelnyxApiError) {
    return { message: err.message, status: err.status, details: err.details };
  }
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as
      | {
          errors?: Array<{ detail?: string; title?: string; code?: string }>;
          message?: string;
        }
      | undefined;
    const first = data?.errors?.[0];
    const message =
      first?.detail || first?.title || data?.message || err.message || fallback;
    return {
      message,
      status: err.response?.status || 502,
      details: data,
    };
  }
  return {
    message: err instanceof Error ? err.message : fallback,
    status: 500,
  };
}

export const telnyxService = {
  isConfigured(): boolean {
    return Boolean(env.telnyxApiKey);
  },

  async getCountryCoverage(countryCode?: string): Promise<TelnyxCountryCoverage[]> {
    try {
      const client = getClient();
      const url = countryCode
        ? `/country_coverage/countries/${encodeURIComponent(countryCode.toUpperCase())}`
        : "/country_coverage";
      const response = await client.get(url);
      const data = (response.data as { data?: unknown })?.data;

      if (Array.isArray(data)) {
        return data as TelnyxCountryCoverage[];
      }
      if (data && typeof data === "object") {
        // /country_coverage returns an object keyed by ISO country code or single object
        const record = data as Record<string, unknown>;
        if (typeof record.code === "string" || typeof record.country_code === "string") {
          return [
            {
              ...(record as unknown as TelnyxCountryCoverage),
              country_code: String(record.country_code || record.code),
            },
          ];
        }
        return Object.entries(record).map(([code, val]) => ({
          country_code: code,
          ...((val as Record<string, unknown>) || {}),
        })) as TelnyxCountryCoverage[];
      }
      return [];
    } catch (err) {
      const parsed = extractTelnyxError(err, "Failed to fetch Telnyx country coverage");
      throw new TelnyxApiError(parsed.message, parsed.status, parsed.details);
    }
  },

  async searchAvailablePhoneNumbers(
    filters: TelnyxSearchFilters
  ): Promise<{ data: TelnyxAvailableNumber[]; meta?: Record<string, unknown> }> {
    try {
      const client = getClient();
      const params = new URLSearchParams();

      params.append("filter[country_code]", filters.countryCode.toUpperCase());

      if (filters.phoneNumberType) {
        params.append("filter[phone_number_type]", filters.phoneNumberType);
      }
      if (filters.locality) {
        params.append("filter[locality]", filters.locality);
      }
      if (filters.administrativeArea) {
        params.append("filter[administrative_area]", filters.administrativeArea);
      }
      if (filters.nationalDestinationCode) {
        params.append(
          "filter[national_destination_code]",
          filters.nationalDestinationCode
        );
      }
      if (filters.startsWith) {
        params.append("filter[starts_with]", filters.startsWith);
      }
      if (filters.contains) {
        params.append("filter[contains]", filters.contains);
      }
      if (filters.endsWith) {
        params.append("filter[ends_with]", filters.endsWith);
      }
      if (filters.features && filters.features.length > 0) {
        for (const feat of filters.features) {
          if (feat.trim()) params.append("filter[features][]", feat.trim());
        }
      }
      if (typeof filters.quickship === "boolean") {
        params.append("filter[quickship]", String(filters.quickship));
      }
      if (typeof filters.reservable === "boolean") {
        params.append("filter[reservable]", String(filters.reservable));
      }
      if (typeof filters.bestEffort === "boolean") {
        params.append("filter[best_effort]", String(filters.bestEffort));
      }
      params.append("filter[limit]", String(Math.min(Math.max(filters.limit || 20, 1), 50)));

      const response = await client.get(`/available_phone_numbers?${params.toString()}`);
      const body = response.data as {
        data?: TelnyxAvailableNumber[];
        meta?: Record<string, unknown>;
      };
      return {
        data: body.data || [],
        meta: body.meta,
      };
    } catch (err) {
      const parsed = extractTelnyxError(err, "Failed to search available phone numbers");
      throw new TelnyxApiError(parsed.message, parsed.status, parsed.details);
    }
  },

  async getRegulatoryRequirements(input: {
    phoneNumbers?: string[];
    countryCode?: string;
    phoneNumberType?: string;
    action?: string;
  }): Promise<TelnyxNumberRegulatoryResult[]> {
    try {
      const client = getClient();
      if (input.phoneNumbers && input.phoneNumbers.length > 0) {
        const params = new URLSearchParams();
        params.append("filter[phone_number]", input.phoneNumbers.join(","));
        const response = await client.get(
          `/phone_numbers/regulatory_requirements?${params.toString()}`
        );
        return ((response.data as { data?: TelnyxNumberRegulatoryResult[] })?.data ||
          []) as TelnyxNumberRegulatoryResult[];
      }

      const params = new URLSearchParams();
      if (input.countryCode) {
        params.append("filter[country_code]", input.countryCode.toUpperCase());
      }
      if (input.phoneNumberType) {
        params.append("filter[phone_number_type]", input.phoneNumberType);
      }
      if (input.action) {
        params.append("filter[action]", input.action);
      }

      const response = await client.get(
        `/regulatory_requirements?${params.toString()}`
      );
      return ((response.data as { data?: TelnyxNumberRegulatoryResult[] })?.data ||
        []) as TelnyxNumberRegulatoryResult[];
    } catch (err) {
      const parsed = extractTelnyxError(
        err,
        "Failed to retrieve regulatory requirements"
      );
      throw new TelnyxApiError(parsed.message, parsed.status, parsed.details);
    }
  },

  async createAddress(input: {
    firstName: string;
    lastName: string;
    businessName?: string;
    streetAddress: string;
    extendedAddress?: string;
    locality: string;
    administrativeArea?: string;
    postalCode: string;
    countryCode: string;
    customerReference?: string;
  }): Promise<Record<string, unknown>> {
    try {
      const client = getClient();
      const response = await client.post("/addresses", {
        first_name: input.firstName,
        last_name: input.lastName,
        ...(input.businessName ? { business_name: input.businessName } : {}),
        street_address: input.streetAddress,
        ...(input.extendedAddress ? { extended_address: input.extendedAddress } : {}),
        locality: input.locality,
        ...(input.administrativeArea
          ? { administrative_area: input.administrativeArea }
          : {}),
        postal_code: input.postalCode,
        country_code: input.countryCode.toUpperCase(),
        ...(input.customerReference
          ? { customer_reference: input.customerReference }
          : {}),
      });
      return ((response.data as { data?: Record<string, unknown> })?.data ||
        response.data) as Record<string, unknown>;
    } catch (err) {
      const parsed = extractTelnyxError(err, "Failed to create Telnyx address");
      throw new TelnyxApiError(parsed.message, parsed.status, parsed.details);
    }
  },

  async createRequirementGroup(input: {
    countryCode: string;
    phoneNumberType: string;
    action?: "ordering" | "porting";
    customerReference?: string;
    regulatoryRequirements?: Array<{
      requirement_id: string;
      field_value: string;
    }>;
  }): Promise<Record<string, unknown>> {
    try {
      const client = getClient();
      const response = await client.post("/requirement_groups", {
        country_code: input.countryCode.toUpperCase(),
        phone_number_type: input.phoneNumberType,
        action: input.action || "ordering",
        ...(input.customerReference
          ? { customer_reference: input.customerReference }
          : {}),
        ...(input.regulatoryRequirements && input.regulatoryRequirements.length > 0
          ? { regulatory_requirements: input.regulatoryRequirements }
          : {}),
      });
      return ((response.data as { data?: Record<string, unknown> })?.data ||
        response.data) as Record<string, unknown>;
    } catch (err) {
      const parsed = extractTelnyxError(
        err,
        "Failed to create Telnyx requirement group"
      );
      throw new TelnyxApiError(parsed.message, parsed.status, parsed.details);
    }
  },

  async listRequirementGroups(
    countryCode?: string,
    phoneNumberType?: string
  ): Promise<Record<string, unknown>[]> {
    try {
      const client = getClient();
      const params = new URLSearchParams();
      if (countryCode) {
        params.append("filter[country_code]", countryCode.toUpperCase());
      }
      if (phoneNumberType) {
        params.append("filter[phone_number_type]", phoneNumberType);
      }
      const query = params.toString();
      const response = await client.get(
        `/requirement_groups${query ? `?${query}` : ""}`
      );
      return ((response.data as { data?: Record<string, unknown>[] })?.data ||
        []) as Record<string, unknown>[];
    } catch (err) {
      const parsed = extractTelnyxError(err, "Failed to list requirement groups");
      throw new TelnyxApiError(parsed.message, parsed.status, parsed.details);
    }
  },

  async createNumberReservation(
    phoneNumbers: string[],
    customerReference?: string
  ): Promise<Record<string, unknown>> {
    try {
      const client = getClient();
      const response = await client.post("/number_reservations", {
        phone_numbers: phoneNumbers.map((phone_number) => ({ phone_number })),
        ...(customerReference ? { customer_reference: customerReference } : {}),
      });
      return ((response.data as { data?: Record<string, unknown> })?.data ||
        response.data) as Record<string, unknown>;
    } catch (err) {
      const parsed = extractTelnyxError(
        err,
        "Failed to create Telnyx number reservation"
      );
      throw new TelnyxApiError(parsed.message, parsed.status, parsed.details);
    }
  },

  async createNumberOrder(input: {
    phoneNumbers: Array<{
      phone_number: string;
      requirement_group_id?: string;
      bundle_id?: string;
    }>;
    connectionId?: string;
    messagingProfileId?: string;
    billingGroupId?: string;
    customerReference?: string;
  }): Promise<Record<string, unknown>> {
    try {
      const client = getClient();
      const payload: Record<string, unknown> = {
        phone_numbers: input.phoneNumbers,
      };

      const connectionId = input.connectionId || env.telnyxConnectionId;
      const messagingProfileId =
        input.messagingProfileId || env.telnyxMessagingProfileId;
      const billingGroupId = input.billingGroupId || env.telnyxBillingGroupId;

      if (connectionId) payload.connection_id = connectionId;
      if (messagingProfileId) payload.messaging_profile_id = messagingProfileId;
      if (billingGroupId) payload.billing_group_id = billingGroupId;
      if (input.customerReference) payload.customer_reference = input.customerReference;

      const response = await client.post("/number_orders", payload);
      return ((response.data as { data?: Record<string, unknown> })?.data ||
        response.data) as Record<string, unknown>;
    } catch (err) {
      const parsed = extractTelnyxError(err, "Failed to create Telnyx number order");
      throw new TelnyxApiError(parsed.message, parsed.status, parsed.details);
    }
  },

  async getNumberOrder(orderId: string): Promise<Record<string, unknown>> {
    try {
      const client = getClient();
      const response = await client.get(`/number_orders/${encodeURIComponent(orderId)}`);
      return ((response.data as { data?: Record<string, unknown> })?.data ||
        response.data) as Record<string, unknown>;
    } catch (err) {
      const parsed = extractTelnyxError(err, "Failed to fetch Telnyx number order");
      throw new TelnyxApiError(parsed.message, parsed.status, parsed.details);
    }
  },

  async getSubNumberOrder(subOrderId: string): Promise<Record<string, unknown>> {
    try {
      const client = getClient();
      const response = await client.get(
        `/sub_number_orders/${encodeURIComponent(subOrderId)}`
      );
      return ((response.data as { data?: Record<string, unknown> })?.data ||
        response.data) as Record<string, unknown>;
    } catch (err) {
      const parsed = extractTelnyxError(
        err,
        "Failed to fetch Telnyx sub number order"
      );
      throw new TelnyxApiError(parsed.message, parsed.status, parsed.details);
    }
  },

  async updateSubNumberOrder(
    subOrderId: string,
    requirementGroupId: string
  ): Promise<Record<string, unknown>> {
    try {
      const client = getClient();
      const response = await client.patch(
        `/sub_number_orders/${encodeURIComponent(subOrderId)}`,
        { requirement_group_id: requirementGroupId }
      );
      return ((response.data as { data?: Record<string, unknown> })?.data ||
        response.data) as Record<string, unknown>;
    } catch (err) {
      const parsed = extractTelnyxError(
        err,
        "Failed to update Telnyx sub number order"
      );
      throw new TelnyxApiError(parsed.message, parsed.status, parsed.details);
    }
  },

  async listOwnedPhoneNumbers(): Promise<Record<string, unknown>[]> {
    try {
      const client = getClient();
      const response = await client.get("/phone_numbers");
      return ((response.data as { data?: Record<string, unknown>[] })?.data ||
        []) as Record<string, unknown>[];
    } catch (err) {
      const parsed = extractTelnyxError(err, "Failed to list Telnyx phone numbers");
      throw new TelnyxApiError(parsed.message, parsed.status, parsed.details);
    }
  },

  async updatePhoneNumber(
    telnyxPhoneNumberId: string,
    payload: {
      connection_id?: string | null;
      messaging_profile_id?: string | null;
      customer_reference?: string | null;
    }
  ): Promise<Record<string, unknown>> {
    try {
      const client = getClient();
      const response = await client.patch(
        `/phone_numbers/${encodeURIComponent(telnyxPhoneNumberId)}`,
        payload
      );
      return ((response.data as { data?: Record<string, unknown> })?.data ||
        response.data) as Record<string, unknown>;
    } catch (err) {
      const parsed = extractTelnyxError(
        err,
        "Failed to update Telnyx phone number settings"
      );
      throw new TelnyxApiError(parsed.message, parsed.status, parsed.details);
    }
  },
};
