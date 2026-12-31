import type { Metadata } from "next";
import {
  Big_Shoulders,
  IBM_Plex_Mono,
  Oswald,
  Public_Sans,
} from "next/font/google";
import { CookieNotice } from "@/components/shell/CookieNotice";
import { SiteFooter } from "@/components/shell/SiteFooter";
import { PublicSteve } from "@/components/steve/PublicSteve";
import { Motion } from "@/components/ui/Motion";
import { getSiteContact } from "@/lib/config/site";
import "./globals.css";

const publicSans = Public_Sans({
  subsets: ["latin"],
  variable: "--font-public-sans",
  weight: ["300", "400", "500", "600", "700"],
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  variable: "--font-plex-mono",
  weight: ["400", "500", "600"],
});

const displayFont = Oswald({
  subsets: ["latin"],
  variable: "--font-display",
  weight: ["600", "700"],
});

const bigShoulders = Big_Shoulders({
  subsets: ["latin"],
  variable: "--font-big-shoulders",
  weight: ["500", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: { default: "lawoffice.tech", template: "%s | lawoffice.tech" },
  description:
    "Organize your case, see what matters next, and hire an independent licensed attorney when you need one.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${publicSans.variable} ${plexMono.variable} ${displayFont.variable} ${bigShoulders.variable}`}
    >
      <body className="min-h-screen">
        {children}
        <SiteFooter contact={getSiteContact()} />
        <PublicSteve />
        <CookieNotice />
        <Motion />
      </body>
    </html>
  );
}
