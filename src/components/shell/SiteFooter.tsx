"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Mail, MessageCircle, Phone } from "lucide-react";
import type { SiteContact } from "@/lib/config/site";
import { ContactDialog } from "./ContactDialog";
import { CookieSettingsButton } from "./CookieNotice";

/** Opens the Contact form from anywhere, including from Steve. */
export function openContact() {
  window.dispatchEvent(new Event("lot:contact"));
}

/** On every page. Shows only contact details that are really set up. */
export function SiteFooter({ contact }: { contact: SiteContact }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener("lot:contact", show);
    return () => window.removeEventListener("lot:contact", show);
  }, []);

  return (
    <footer className="lot-scope sh-footer">
      <div className="sh-footer-inner">
        <nav aria-label="Legal and support">
          <Link href="/legal">Terms &amp; Privacy Policy</Link>
          <CookieSettingsButton />
          <a href={`mailto:${contact.email}`}>
            <Mail aria-hidden="true" />
            {contact.email}
          </a>
          {contact.phone && (
            <a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`}>
              <Phone aria-hidden="true" />
              {contact.phone}
            </a>
          )}
        </nav>
        <button type="button" onClick={openContact} className="lot-btn lot-btn-primary at-btn">
          <MessageCircle className="h-4 w-4" aria-hidden="true" />
          Contact
        </button>
      </div>
      {open && <ContactDialog contact={contact} onClose={() => setOpen(false)} />}
    </footer>
  );
}
