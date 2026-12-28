/** Where links back to this site should point. */
export function siteOrigin(req: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  return configured || new URL(req.url).origin;
}
