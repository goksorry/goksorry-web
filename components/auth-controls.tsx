"use client";

import Image from "next/image";
import Link from "next/link";
import { Suspense, useState } from "react";
import { signIn, signOut } from "next-auth/react";
import { useSessionSnapshot } from "@/components/use-session-snapshot";
import { usePointAccount } from "@/components/point-account";
import { PointBadge } from "@/components/point-badge";
import { compactPoints, formatPoints } from "@/lib/points";

const buildNextPath = (): string => {
  if (typeof window === "undefined") {
    return "/";
  }
  return `${window.location.pathname}${window.location.search}`;
};

export function AuthControls() {
  const { user, status, authenticated, hinted } = useSessionSnapshot();
  const { account } = usePointAccount();
  const [pending, setPending] = useState(false);
  const sessionLoading = status === "loading" && !authenticated && !pending;
  const loading = pending || (status === "loading" && !authenticated);

  const handleSignIn = async () => {
    setPending(true);
    try {
      await signIn("google", {
        callbackUrl: buildNextPath()
      });
    } finally {
      setPending(false);
    }
  };

  const handleSignOut = async () => {
    setPending(true);
    try {
      await signOut({
        callbackUrl: buildNextPath()
      });
    } finally {
      setPending(false);
    }
  };

  if (sessionLoading) {
    return <HeaderAuthSkeleton />;
  }

  if (!authenticated) {
    return (
      <button
        type="button"
        className="btn header-auth-button header-login-button"
        onClick={() => void handleSignIn()}
        disabled={loading}
        aria-label={loading ? "구글 로그인 중" : "구글 로그인"}
        title={loading ? "구글계정으로 로그인 중" : "구글계정으로 로그인"}
      >
        <Image src="/google-mark.svg" alt="" width={16} height={16} aria-hidden="true" />
        <span className="header-auth-emoji" aria-hidden="true">
          🔐
        </span>
      </button>
    );
  }

  const profileLabel = user?.nickname?.trim() || user?.email || "로그인됨";

  return (
    <div className="header-auth-shell">
      <Link className="header-profile-link" href="/profile" aria-label="내 프로필"
        aria-description={account ? `${account.grade}단 · ${formatPoints(account.balance)}P` : undefined}>
        <span className="header-profile-name">{profileLabel}</span>
        {user?.nickname?.trim() && user.email ? <span className="header-profile-email">{user.email}</span> : null}
        {account ? (
          <span className="header-points" title={`${formatPoints(account.balance)}P`}>
            <PointBadge grade={account.grade} />
            <span className="header-points-full">{formatPoints(account.balance)}P</span>
            <span className="header-points-short">{compactPoints(account.balance)}P</span>
          </span>
        ) : null}
      </Link>
      <button
        type="button"
        className="header-auth-signout"
        onClick={() => void handleSignOut()}
        disabled={pending || hinted}
        aria-label="로그아웃"
        title="로그아웃"
      >
        <span className="header-auth-emoji" aria-hidden="true">
          🚪
        </span>
      </button>
    </div>
  );
}

export function HeaderAuthSkeleton() {
  return (
    <div className="header-auth-skeleton" aria-hidden="true">
      <span className="header-auth-skeleton-icon" />
      <span className="header-auth-skeleton-pill" />
    </div>
  );
}

/** The header's account slot: login button or profile, with the skeleton while the session resolves. */
export function HeaderAccount() {
  return (
    <Suspense fallback={<HeaderAuthSkeleton />}>
      <AuthControls />
    </Suspense>
  );
}
