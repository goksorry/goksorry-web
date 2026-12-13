"use client";

import type { ReactNode } from "react";
import type { Session } from "next-auth";
import { SessionProvider } from "next-auth/react";
import { SessionResumeRefresh } from "@/components/session-resume-refresh";
import { PointAccountProvider } from "@/components/point-account";

export function AuthSessionProvider({
  children,
  session
}: {
  children: ReactNode;
  session?: Session | null;
}) {
  const sessionProviderProps = session === undefined ? {} : { session };

  return (
    <SessionProvider {...sessionProviderProps} refetchOnWindowFocus refetchInterval={300}>
      <SessionResumeRefresh />
      <PointAccountProvider>{children}</PointAccountProvider>
    </SessionProvider>
  );
}
