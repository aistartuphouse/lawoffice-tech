import type { Metadata } from "next";
import {
  Big_Shoulders,
  IBM_Plex_Mono,
  Oswald,
  Public_Sans,
} from "next/font/google";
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
  title: "Justice Amplified",
  description:
    "AI-powered legal intelligence with human oversight. Start with affordable AI legal tools and add independent licensed-attorney help when you need it.",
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
      <body className="min-h-screen bg-[#02050B] text-[#F2F6FF]">
        {children}
      </body>
    </html>
  );
}
