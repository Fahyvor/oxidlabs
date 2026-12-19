import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load backend/.env first, then project root .env if present
dotenv.config({ path: path.resolve(__dirname, "../../.env") });
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

export const env = {
  port: Number(process.env.PORT || 9000),
  nodeEnv: process.env.NODE_ENV || "development",
  isProd: process.env.NODE_ENV === "production",
  baseUrl: process.env.BASE_URL || `http://localhost:${process.env.PORT || 9000}`,
  frontendUrl: process.env.FRONTEND_URL || process.env.BASE_URL || "http://localhost:5173",
  jwtSecret: process.env.JWT_SECRET || "",
  googleClientId: process.env.GOOGLE_CLIENT_ID || "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
  googleRedirectUri: process.env.GOOGLE_REDIRECT_URI || "",
  youtubeCookies: process.env.YOUTUBE_COOKIES || "",
  ytDlpPath: process.env.YT_DLP_PATH || "",
  telnyxApiKey: process.env.TELNYX_API_KEY || "",
  telnyxApiUrl: process.env.TELNYX_API_URL || "https://api.telnyx.com/v2",
  telnyxConnectionId: process.env.TELNYX_CONNECTION_ID || "",
  telnyxMessagingProfileId: process.env.TELNYX_MESSAGING_PROFILE_ID || "",
  telnyxBillingGroupId: process.env.TELNYX_BILLING_GROUP_ID || "",
  bachsApiKey: process.env.BACHS_API_KEY || "",
  bachsApiUrl: process.env.BACHS_API_URL || "https://sandbox-api.bachs.io",
  bachsWebhookSecret: process.env.BACHS_WEBHOOK_SECRET || "",
  usdToNgnRate: Number(process.env.USD_TO_NGN_RATE || 1600),
  numberMarkupNgn: Number(process.env.OXIDLABS_NUMBER_MARKUP_NGN || 500),
  bachsNgnPayoutFee: Number(process.env.BACHS_NGN_PAYOUT_FEE || 50),
};
