import type { Metadata } from "next";
import { AppShell } from "@/components/shell/AppShell";
import { WalletProvider } from "@/lib/client/wallet";

export const metadata: Metadata = {
  title: "Qord — Workspace",
  description:
    "Multi-party agreement coordination on QoreChain Diana — approvals, disputes, amendments and completion in one verifiable lifecycle.",
};

/** The workspace shell (sidebar + header) wraps every /app route. */
export default function WorkspaceLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <WalletProvider>
      <AppShell>{children}</AppShell>
    </WalletProvider>
  );
}
