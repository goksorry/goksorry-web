"use client";

import { useSession } from "next-auth/react";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { PointHistory, PointSummary } from "@/lib/points";

type PointState = {
  enabled: boolean;
  account: PointHistory | PointSummary | null;
  failed: boolean;
  retry: () => void;
};

const PointContext = createContext<PointState>({ enabled: false, account: null, failed: false, retry: () => {} });
export const usePointAccount = () => useContext(PointContext);

// Share one private read between the account slot and profile card. Never
// put balances in the NextAuth token or the persisted session hint.
export function PointAccountProvider({ children }: { children: ReactNode }) {
  const { data: session } = useSession();
  const memberId = session?.user?.profile_setup_required === false ? session.user.id : null;
  const pathname = usePathname();
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ id: string; data: PointSummary | PointHistory | null } | null>(null);

  useEffect(() => {
    if (!memberId) {
      setState(null);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    let busy = false;
    async function refresh() {
      if (!memberId || busy || document.hidden) return;
      busy = true;
      try {
        const response = await fetch(pathname === "/profile" ? "/api/profile/points" : "/api/profile/points?summary=1",
          { cache: "no-store", signal });
        const data = response.ok ? await response.json() : null;
        if (!signal.aborted) setState({ id: memberId, data });
      } catch {
        if (!signal.aborted) setState({ id: memberId, data: null });
      } finally {
        busy = false;
      }
    }
    void refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    const timer = window.setInterval(refresh, 30_000);
    return () => {
      controller.abort();
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
      window.clearInterval(timer);
    };
  }, [memberId, pathname, revision]);

  const active = state?.id === memberId ? state : null;
  return (
    <PointContext.Provider value={{
      enabled: true,
      account: active?.data ?? null,
      failed: active?.data === null,
      retry: () => setRevision((value) => value + 1)
    }}>
      {children}
    </PointContext.Provider>
  );
}
