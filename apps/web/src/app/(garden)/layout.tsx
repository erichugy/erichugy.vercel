import type { ReactNode } from "react";

import ZenSandbox from "@/ui/components/sandbox/ZenSandbox";

/**
 * The garden's routes share one box: it lives here, so moving between them
 * carries things across it rather than loading a new scene.
 */
export default function GardenLayout({ children }: { children: ReactNode }) {
  return (
    <main className="zen bg-zen-backdrop fixed inset-0 overflow-hidden">
      <ZenSandbox />
      {children}
    </main>
  );
}
