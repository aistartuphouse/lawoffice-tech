/*
 * Cookies come in two groups. Needed ones keep people signed in and are always
 * set. Optional ones are set only after someone accepts them, and are removed
 * when they decline. Anything new that isn't needed must check
 * optionalCookiesAllowed first and be listed in the Cookie Policy. If its purpose
 * is new too, such as visitor statistics, rename CHOICE_COOKIE so people are asked again.
 */
export type CookieChoice = "all" | "needed";

/** Remembers the answer. The browser reads it to know whether to ask. */
export const CHOICE_COOKIE = "ja_cookie_choice";
export const CHOICE_DAYS = 180;

/** Optional: how someone signed in last time, such as "google" or "email". */
export const LAST_SIGN_IN_COOKIE = "ja_last_signin";
export const LAST_SIGN_IN_DAYS = 90;

/** Optional, and kept in the browser's own storage. */
export const CALENDAR_STORAGE_KEY = "ja_calendar_prefs_v1";

/** Takes a Cookie header or document.cookie. */
export function readCookieChoice(cookies: string | null | undefined): CookieChoice | null {
  const value = cookies
    ?.split(/;\s*/)
    .find((c) => c.startsWith(`${CHOICE_COOKIE}=`))
    ?.slice(CHOICE_COOKIE.length + 1);
  return value === "all" || value === "needed" ? value : null;
}

export const optionalCookiesAllowed = (cookies: string | null | undefined) =>
  readCookieChoice(cookies) === "all";
