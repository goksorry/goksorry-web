import Image from "next/image";
import Link from "next/link";
import { HeaderAccount } from "@/components/auth-controls";
import { HeaderNavExtras } from "@/components/header-nav-extras";
import { SiteShareButton } from "@/components/site-share-button";

/** The room already shows the account in its top bar. */
export function SiteHeader({ account = true }: { account?: boolean }) {
  return (
    <header className="header">
      <div className="header-main">
        <Link className="brand" href="/">
          <Image className="brand-logo" src="/goksorry_logo.png" alt="곡소리닷컴" width={113} height={50} priority />
        </Link>
        <nav className="nav">
          <Link href="/">홈</Link>
          <Link href="/community" replace>
            게시판
          </Link>
          <Link href="/goksorry-room" replace>
            곡소리방
          </Link>
          <HeaderNavExtras />
        </nav>
      </div>
      <div className="header-profile">
        <SiteShareButton />
        {account && <HeaderAccount />}
      </div>
    </header>
  );
}
