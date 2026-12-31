/** Contact details shown to customers. Nothing here is ever made up. */
export interface SiteContact {
  email: string;
  /** Missing until a real number is configured. */
  phone?: string;
}

export function getSiteContact(): SiteContact {
  return {
    // Also where the contact form is delivered.
    email: process.env.SUPPORT_EMAIL?.trim() || "admin@lawoffice.tech",
    phone: process.env.SUPPORT_PHONE?.trim() || undefined,
  };
}
