import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { getUserFromAuthorization } from "@/lib/auth-server";
import { buildNoIndexMetadata } from "@/lib/seo";
import { PointDetails } from "./point-details";

export const dynamic = "force-dynamic";
export const metadata: Metadata = buildNoIndexMetadata("포인트 관리", "보유 포인트, 지급·차감 내역과 개미의 내공 등급을 확인합니다.");

export default async function PointsPage() {
  const user = await getUserFromAuthorization();
  if (user?.profile_setup_required) redirect("/profile?next=/profile/points");

  return (
    <section className="panel member-profile">
      <div className="point-heading">
        <h1>포인트 관리</h1>
        <Link href="/profile"><span aria-hidden="true">‹</span> 내 프로필</Link>
      </div>
      {user?.email ? <PointDetails /> : (
        <>
          <p className="muted">로그인하면 보유 포인트와 거래 내역을 확인할 수 있습니다.</p>
          <GoogleSignInButton callbackUrl="/profile/points" />
        </>
      )}
    </section>
  );
}
