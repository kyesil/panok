export type ErrorCode =
  | "unauthorized" | "forbidden" | "not_found" | "invalid" | "conflict" | "rate_limited"
  | "bad_credentials" | "email_taken" | "invite_invalid" | "token_invalid" | "signup_closed"
  | "last_owner" | "last_column" | "column_not_empty" | "file_too_large" | "upload_incomplete"
  | "ai_not_configured" | "ai_key_rejected" | "ai_failed" | "ai_daily_limit" | "ai_signin" | "ai_plan_limit" | "signin_off" | "signin_expired" | "plan_signin" | "plan_limit" | "plan_denied" | "plan_other" | "read_only_key" | "account_disabled";

const STATUS: Partial<Record<ErrorCode, number>> = {
  unauthorized: 401, bad_credentials: 401, forbidden: 403, signup_closed: 403, read_only_key: 403, account_disabled: 403,
  not_found: 404, conflict: 409, email_taken: 409, file_too_large: 413, rate_limited: 429, ai_daily_limit: 429, ai_plan_limit: 429, ai_failed: 502,
};

export class AppError extends Error {
  readonly status: number;
  constructor(readonly code: ErrorCode, message?: string, readonly details?: unknown) {
    super(message ?? code);
    this.status = STATUS[code] ?? 400;
  }
}

export function found<T>(row: T | undefined | null): T {
  if (row === undefined || row === null) throw new AppError("not_found");
  return row;
}
