import { NextResponse } from "next/server";
import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/cookies/route";
import { rememberSignIn } from "@/lib/auth/auth";
import { optionalCookiesAllowed, readCookieChoice } from "@/lib/cookie-choice";

const choose = (choice: unknown) =>
  POST(new Request("https://app.example.com/api/cookies", { method: "POST", body: JSON.stringify({ choice }) }));

describe("cookie choice", () => {
  it("allows optional cookies only after a clear yes", () => {
    for (const none of [null, "", "ja_session=x", "ja_cookie_choice=", "ja_cookie_choice=yes", "x_ja_cookie_choice=all"]) {
      expect(readCookieChoice(none)).toBeNull();
      expect(optionalCookiesAllowed(none)).toBe(false);
    }
    expect(optionalCookiesAllowed("ja_session=x; ja_cookie_choice=needed")).toBe(false);
    expect(optionalCookiesAllowed("ja_session=x; ja_cookie_choice=all")).toBe(true);
  });

  it("saves the choice, and declining removes what was remembered", async () => {
    const yes = await choose("all");
    expect(yes.cookies.get("ja_cookie_choice")?.value).toBe("all");
    expect(yes.cookies.get("ja_last_signin")).toBeUndefined();
    const no = await choose("needed");
    expect(no.cookies.get("ja_cookie_choice")?.value).toBe("needed");
    expect(no.headers.get("set-cookie")).toMatch(/ja_last_signin=;[^,]*Expires=Thu, 01 Jan 1970/i);
    expect((await choose("anything")).status).toBe(400);
  });

  it("remembers how someone signed in only with permission", () => {
    const after = (cookie: string) => {
      const res = NextResponse.json({});
      rememberSignIn(new Request("https://app.example.com/", { headers: { cookie } }), res, "google");
      return res.cookies.get("ja_last_signin")?.value;
    };
    expect(after("")).toBeUndefined();
    expect(after("ja_cookie_choice=needed")).toBeUndefined();
    expect(after("ja_cookie_choice=all")).toBe("google");
  });
});
