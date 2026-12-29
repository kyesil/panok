import { existsSync } from "node:fs";

if (!process.env.VERCEL && existsSync(".env")) process.loadEnvFile(".env");

const read = (key: string, fallback = "") => process.env[key]?.trim() || fallback;

function required(key: string) {
  const value = read(key);
  if (!value) throw new Error(`${key} is not set. See .env.example.`);
  return value;
}

/** Getters, so a missing optional value never breaks a build that does not use it. */
export const env = {
  get pgUrl() { return required("PGURL"); },
  get appSecret() { return required("APP_SECRET"); },
  get appUrl() { return read("APP_URL", "http://localhost:4321").replace(/\/+$/, ""); },
  /** Who runs this server and where to write to them, for the privacy page. */
  get operatorName() { return read("OPERATOR_NAME"); },
  get operatorEmail() { return read("OPERATOR_EMAIL"); },
  get allowSignup() { return read("ALLOW_SIGNUP") === "true"; },
  get adminEmail() { return read("ADMIN_EMAIL").toLowerCase(); },
  /** The address the administrator had so far, when ADMIN_EMAIL is a new one for the same account. */
  get adminEmailBefore() { return read("ADMIN_EMAIL_BEFORE").toLowerCase(); },
  get adminPassword() { return read("ADMIN_PASSWORD"); },
  get adminName() { return read("ADMIN_NAME", "Admin"); },
  get testEmail() { return read("TEST_EMAIL").toLowerCase(); },
  get testPassword() { return read("TEST_PASSWORD"); },
  get resendKey() { return read("RESEND_API_KEY"); },
  get mailFrom() { return read("MAIL_FROM", "Panok <panok@ewaverim.com>"); },
  get storageDriver(): "s3" | "local" { return read("STORAGE_DRIVER", "local") === "s3" ? "s3" : "local"; },
  get uploadDir() { return read("UPLOAD_DIR", "../../data/uploads"); },
  get maxUploadBytes() { return Number(read("MAX_UPLOAD_MB", "50")) * 1024 * 1024; },
  s3: {
    get bucket() { return required("S3_BUCKET"); },
    get region() { return read("S3_REGION", "auto"); },
    get endpoint() { return read("S3_ENDPOINT"); },
    get accessKeyId() { return required("S3_ACCESS_KEY_ID"); },
    get secretAccessKey() { return required("S3_SECRET_ACCESS_KEY"); },
  },
  /** Who may ask with their own ChatGPT plan: "all", or the addresses of the accounts that may. OpenAI offers this to open-source apps people run themselves, so away from one's own machine it has to be turned on. */
  get chatgptPlan(): "all" | string[] {
    const value = read("CHATGPT_PLAN", /^https?:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(this.appUrl) ? "true" : "false").toLowerCase();
    return value === "true" ? "all" : value.split(/[\s,;]+/).filter((item) => item.includes("@"));
  },
  get cronSecret() { return read("CRON_SECRET"); },
  get fcmServiceAccount() { return read("FCM_SERVICE_ACCOUNT"); },
};
