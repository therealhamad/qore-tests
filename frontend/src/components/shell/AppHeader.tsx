"use client";

import { SidebarShell } from "./AppSidebar";
import { Breadcrumbs, type Crumb } from "./Breadcrumbs";
import { NetworkIndicator } from "./NetworkIndicator";
import { WalletIdentity } from "./WalletIdentity";

/**
 * Application header: breadcrumb navigation, live network indicator and the
 * connected participant identity.
 */
export function AppHeader({ crumbs }: { crumbs: Crumb[] }) {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-canvas/95 backdrop-blur-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3 lg:px-8">
        <div className="flex min-w-0 items-center gap-4">
          <Breadcrumbs items={crumbs} />
        </div>
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <NetworkIndicator />
          <WalletIdentity />
        </div>
      </div>
    </header>
  );
}

export { SidebarShell };
