"use client";

import type { ReactNode } from "react";
import type { Session } from "next-auth";
import { SessionProvider } from "next-auth/react";
import { SessionResumeRefresh } from "@/components/session-resume-refresh";
import { PointAccountProvider } from "@/components/point-account";

export function AuthSessionProvider({
  children,
  pointsEnabled,
  session
}: {
  children: ReactNode;
  pointsEnabled: boolean;
  session?: Session | null;
}) {
  const sessionProviderProps = session === undefined ? {} : { session };

  return (
    <SessionProvider {...sessionProviderProps} refetchOnWindowFocus refetchInterval={300}>
      <SessionResumeRefresh />
      {pointsEnabled ? <PointAccountProvider>{children}</PointAccountProvider> : children}
    </SessionProvider>
  );
}
