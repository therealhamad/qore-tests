"use client";

import { SidebarShell } from "./AppSidebar";

/**
 * Application shell: fixed desktop sidebar, mobile slide-over navigation,
 * and the main content column.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  return <SidebarShell>{children}</SidebarShell>;
}
