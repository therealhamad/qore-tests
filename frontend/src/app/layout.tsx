import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { IdentityProvider } from "@/lib/client/identity";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("http://localhost:3003"),
  title: {
    default: "Qord — Agreements don't end at approval",
    template: "%s · Qord",
  },
  description:
    "Qord helps multiple parties coordinate agreements across approvals, disputes, amendments and completion, with a verifiable lifecycle recorded on QoreChain.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>
        <IdentityProvider>{children}</IdentityProvider>
      </body>
    </html>
  );
}
