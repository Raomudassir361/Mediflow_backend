import { env } from "../config/env.js";

export function refreshCookieName(client) {
  return client === "website" ? "mf_refresh_website" : "mf_refresh_dashboard";
}

export function refreshCookieOptions() {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: env.COOKIE_SAMESITE,
    path: "/api/v1/auth"
  };
}
