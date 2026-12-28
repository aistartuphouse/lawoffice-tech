/*
 * Postal addresses. They are kept as the lines written on an envelope, so
 * anything that shows an address can print it as it is.
 */

export interface PostalAddress {
  line1: string;
  line2: string;
  city: string;
  state: string;
  zip: string;
}

export const EMPTY_ADDRESS: PostalAddress = { line1: "", line2: "", city: "", state: "", zip: "" };

/** Every state and territory the U.S. Postal Service delivers to. */
export const US_STATES: ReadonlyArray<readonly [code: string, name: string]> = [
  ["AL", "Alabama"], ["AK", "Alaska"], ["AZ", "Arizona"], ["AR", "Arkansas"],
  ["CA", "California"], ["CO", "Colorado"], ["CT", "Connecticut"], ["DE", "Delaware"],
  ["DC", "District of Columbia"], ["FL", "Florida"], ["GA", "Georgia"], ["HI", "Hawaii"],
  ["ID", "Idaho"], ["IL", "Illinois"], ["IN", "Indiana"], ["IA", "Iowa"],
  ["KS", "Kansas"], ["KY", "Kentucky"], ["LA", "Louisiana"], ["ME", "Maine"],
  ["MD", "Maryland"], ["MA", "Massachusetts"], ["MI", "Michigan"], ["MN", "Minnesota"],
  ["MS", "Mississippi"], ["MO", "Missouri"], ["MT", "Montana"], ["NE", "Nebraska"],
  ["NV", "Nevada"], ["NH", "New Hampshire"], ["NJ", "New Jersey"], ["NM", "New Mexico"],
  ["NY", "New York"], ["NC", "North Carolina"], ["ND", "North Dakota"], ["OH", "Ohio"],
  ["OK", "Oklahoma"], ["OR", "Oregon"], ["PA", "Pennsylvania"], ["RI", "Rhode Island"],
  ["SC", "South Carolina"], ["SD", "South Dakota"], ["TN", "Tennessee"], ["TX", "Texas"],
  ["UT", "Utah"], ["VT", "Vermont"], ["VA", "Virginia"], ["WA", "Washington"],
  ["WV", "West Virginia"], ["WI", "Wisconsin"], ["WY", "Wyoming"],
  ["AS", "American Samoa"], ["GU", "Guam"], ["MP", "Northern Mariana Islands"],
  ["PR", "Puerto Rico"], ["VI", "U.S. Virgin Islands"],
  ["AA", "Armed Forces Americas"], ["AE", "Armed Forces Europe"], ["AP", "Armed Forces Pacific"],
];

const CODES = new Set(US_STATES.map(([code]) => code));
const ZIP = /^\d{5}(?:-\d{4})?$/;
const LAST_LINE = /^(.+?),?\s+([A-Z]{2})\s+(\d{5}(?:-\d{4})?)$/;

const tidy = (v: string) => v.replace(/\s+/g, " ").trim();

export function isEmptyAddress(a: PostalAddress): boolean {
  return Object.values(a).every((v) => !v.trim());
}

/** The first thing wrong with an address, or null. An empty one is fine. */
export function addressProblem(a: PostalAddress): string | null {
  if (isEmptyAddress(a)) return null;
  if (!tidy(a.line1)) return "Enter the street address.";
  if (!tidy(a.city)) return "Enter the city.";
  if (!CODES.has(a.state)) return "Choose a state.";
  if (!ZIP.test(a.zip.trim())) return "Enter a 5-digit ZIP code, such as 94105.";
  return null;
}

export function formatAddress(a: PostalAddress): string {
  if (isEmptyAddress(a)) return "";
  return [tidy(a.line1), tidy(a.line2), `${tidy(a.city)}, ${a.state} ${a.zip.trim()}`]
    .filter(Boolean)
    .join("\n");
}

/** Null when a saved address isn't in this form, so it can be shown and re-entered. */
export function parseAddress(saved: string | undefined): PostalAddress | null {
  if (!saved?.trim()) return { ...EMPTY_ADDRESS };
  const lines = saved.split("\n").map(tidy).filter(Boolean);
  const last = LAST_LINE.exec(lines.at(-1) ?? "");
  if (!last || lines.length < 2 || lines.length > 3 || !CODES.has(last[2])) return null;
  return { line1: lines[0], line2: lines[2] ? lines[1] : "", city: last[1], state: last[2], zip: last[3] };
}

/** Reads an address sent by a form. Anything that isn't text counts as empty. */
export function readAddress(value: unknown): PostalAddress | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const text = (key: keyof PostalAddress, max: number) =>
    typeof v[key] === "string" ? tidy(v[key]).slice(0, max) : "";
  return {
    line1: text("line1", 100),
    line2: text("line2", 100),
    city: text("city", 60),
    state: text("state", 2).toUpperCase(),
    zip: text("zip", 10),
  };
}
