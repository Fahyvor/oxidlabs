import { OAuth2Client } from "google-auth-library";
import { env } from "./env.js";

const client = new OAuth2Client(
  env.googleClientId,
  env.googleClientSecret,
  env.googleRedirectUri
);

export default client;
