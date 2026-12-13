"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import type { CSSProperties, ReactNode } from "react";
import { CHANGE_COLOR_LABELS, renderChangeColorLabel } from "@/components/change-color-label";
import { useCookieConsent } from "@/components/cookie-consent-provider";
import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { HeaderNavExtras } from "@/components/header-nav-extras";
import { usePointAccount } from "@/components/point-account";
import { PointBadge } from "@/components/point-badge";
import { SiteShareButton } from "@/components/site-share-button";
import { CHANGE_COLOR_MODES, type ChangeColorMode } from "@/lib/change-color-mode";
import { formatPoints, POINT_GRADES } from "@/lib/points";
import type { WorldScene } from "@/lib/world";
import { WORLD_COLORS } from "@/lib/world-presentation";
import { WorldPanel } from "./world-panel";
import "./world-menu.css";

type MenuProps = {
  scene: WorldScene;
  scenes: { id: WorldScene; name: string }[];
  color: string;
  muted: boolean;
  changeColorMode: ChangeColorMode;
  info: ReactNode;
  onScene: (scene: WorldScene) => void;
  onColor: (color: string) => void;
  onEmote: (emote: string) => void;
  onMute: () => void;
  onChangeColorMode: (mode: ChangeColorMode) => void;
  onUpdown: () => void;
  onClose: () => void;
};

function SceneIcon({ scene }: { scene: WorldScene }) {
  return <svg aria-hidden="true" viewBox="0 0 40 28" width="40" height="28" shapeRendering="crispEdges">
    {scene === "plaza" ? <>
      <path fill="#537b86" d="M3 25V10h9v15zm25 0V6h7v4h2v15z" />
      <path fill="#e9c88a" d="M5 13h2v3H5zm4 0h2v3H9zm-4 5h2v3H5zm26-6h3v3h-3zm0 5h3v3h-3z" />
      <path fill="#b46b46" d="M11 25V10h3V7h3V4h6v3h3v3h3v15z" />
      <path fill="#ffcf7e" d="M11 13h18v2H11zm7-6h4v4h-4zM2 24h36v2H2z" />
      <path fill="#342f30" d="M17 24v-6h6v6z" />
    </> : scene === "battle" ? <>
      <path fill="#e0b789" d="M5 26V3h2v23zm28 0V3h2v23z" />
      <path fill="#e47067" d="M7 5h10v2h-2v3h2v2H7z" />
      <path fill="#efb650" d="M33 5H23v2h2v3h-2v2h10z" />
      <path fill="#719e91" d="M1 23h38v3H1z" />
      <path stroke="#c1d6cd" d="M12 26V16h16v10m-16-6h16m-12-4v8m4-8v8m4-8v8" />
      <path fill="#fff2c4" d="M18 10h4v4h-4z" />
    </> : <>
      <path fill="#4b2631" d="M3 4h34v21H3z" />
      <path fill="#c7474d" d="M4 6h11v4h-2v3h-3v4H8v2h3v5H4zm32 0H25v4h2v3h3v4h2v2h-3v5h7z" />
      <path fill="#f8c879" d="M2 3h36v3H2zm0 21h36v2H2zm2-8h5v2H4zm27 0h5v2h-5zM19 10h2v3h3v2h-3v3h-2v-3h-3v-2h3z" />
    </>}
  </svg>;
}

function MenuAccount({ color }: { color: string }) {
  const { data, status } = useSession();
  const user = data?.user;
  const { account, failed, retry } = usePointAccount();
  const loading = status === "loading";
  const member = user?.profile_setup_required === false;
  const name = loading ? "계정 확인 중…" : user ? user.nickname?.trim() || "내 계정" : "방문 개미";
  const pointsLabel = <span className="menu-points-label"><i aria-hidden="true">P</i>내 포인트</span>;

  return <section className="menu-account" aria-label="내 계정" style={{ "--ant-color": color } as CSSProperties}>
    <div className="menu-identity">
      <div className="menu-avatar" aria-hidden="true"><span className="point-ant" /></div>
      <div className="menu-identity-copy">
        <strong title={name}>{name}</strong>
        {member && account && <span><PointBadge grade={account.grade} />{POINT_GRADES[account.grade - 1].title}</span>}
      </div>
      {!loading && (user
        ? <Link href="/profile">{member ? "내 프로필" : "가입 완료하기"}<span aria-hidden="true">›</span></Link>
        : <GoogleSignInButton label="구글 로그인" callbackUrl={window.location.pathname + window.location.search} />)}
    </div>
    {member && account ? (
      <Link href="/profile/points" className="menu-points">
        {pointsLabel}
        <strong data-long={account.balance.length > 12}>{formatPoints(account.balance)}P</strong>
        <span className="menu-history">내역 보기 <span aria-hidden="true">›</span></span>
      </Link>
    ) : (
      <div className="menu-points">
        {pointsLabel}
        <span role="status">{loading ? "확인 중…" : !user ? "로그인 후 확인" :
          !member ? "가입 완료 후 확인" : failed ? <>조회 실패 <button onClick={retry}>다시 시도</button></> : "불러오는 중…"}</span>
      </div>
    )}
  </section>;
}

export function WorldMenu({ scene, scenes, color, muted, changeColorMode, info, onScene, onColor, onEmote, onMute, onChangeColorMode, onUpdown, onClose }: MenuProps) {
  const { openConsentSettings } = useCookieConsent();
  const { data } = useSession();
  const admin = data?.user?.role === "admin" && data.user.profile_setup_required === false;
  const showCookies = () => {
    onClose();
    openConsentSettings();
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(".cookie-consent-actions button")?.focus());
  };

  return <WorldPanel title="메뉴" name="menu" modal onClose={onClose}
    bar={<div className="menu-title"><h2>메뉴</h2><SiteShareButton inMenu /></div>}>
    <MenuAccount color={color} />
    <button type="button" className="menu-updown" onClick={onUpdown}>주가 업다운<span>오를까 내릴까 ›</span></button>
    <nav aria-label="바로가기" className="menu-shortcuts">
      {scenes.map(({ id, name }) => {
        const current = id === scene ? "page" : undefined;
        const label = <><SceneIcon scene={id} />{id === "theater" ? "개미극장" : name}</>;
        return id === "plaza"
          ? <Link key={id} href="/" aria-label="홈 · 광장" aria-current={current} onClick={onClose}>{label}</Link>
          : <button key={id} aria-current={current} onClick={() => { onClose(); if (scene !== id) onScene(id); }}>{label}</button>;
      })}
    </nav>
    <nav aria-label="커뮤니티" className="menu-community">
      <Link href="/community" replace>
        <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M3 3h14v14H3zM6 7h8m-8 3h8m-8 3h4" /></svg>
        게시판<span aria-hidden="true">›</span>
      </Link>
      <Link href="/goksorry-room" replace>
        <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M3 3h14v11H9l-4 3v-3H3zM6 8h1m2 0h1m2 0h1" /></svg>
        곡소리방<span aria-hidden="true">›</span>
      </Link>
    </nav>
    {admin && <nav className="menu-admin" aria-label="관리자"><HeaderNavExtras /></nav>}

    <section className="menu-settings" aria-label="개미와 화면 설정">
      <div className="menu-option">
        <h3 id="ant-color-label">내 개미 색상</h3>
        <div role="group" aria-labelledby="ant-color-label" className="menu-colors">
          {WORLD_COLORS.map((value, i) => (
            <button key={value} aria-label={`내 개미 색상 ${i + 1}`} title={["금색", "민트색", "분홍색", "보라색"][i]}
              aria-pressed={color === value} onClick={() => onColor(value)}>
              <span style={{ backgroundColor: value }} aria-hidden="true">{color === value && "✓"}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="menu-option">
        <h3 id="ant-emote-label">감정 표현</h3>
        <div role="group" aria-labelledby="ant-emote-label" className="menu-emotes">
          {["♡", "ㅠㅠ", "존버"].map((value) => (
            <button key={value} aria-label={`${value} 감정 표현`} onClick={() => { onEmote(value); onClose(); }}>{value}</button>
          ))}
        </div>
      </div>
      <button className="menu-option menu-sound" aria-label={muted ? "효과음 켜기" : "효과음 끄기"} aria-pressed={!muted} onClick={onMute}>
        효과음<span>{muted ? "꺼짐" : "켜짐"}<i aria-hidden="true" /></span>
      </button>
      <div className="menu-option menu-market">
        <h3 id="market-color-label">등락률 색상</h3>
        <div role="group" aria-labelledby="market-color-label">
          {CHANGE_COLOR_MODES.map((mode) => (
            <button key={mode} aria-label={`등락률 색상 ${CHANGE_COLOR_LABELS[mode]}${mode === "hybrid" ? " (시장별)" : ""}`}
              aria-pressed={changeColorMode === mode} onClick={() => onChangeColorMode(mode)}>
              {renderChangeColorLabel(mode)}
            </button>
          ))}
        </div>
      </div>
    </section>

    {info}
    <nav aria-label="이용 정책" className="menu-legal">
      <Link href="/terms">이용약관</Link>
      <Link href="/privacy">개인정보처리방침</Link>
      <button onClick={showCookies}>쿠키 설정</button>
    </nav>
  </WorldPanel>;
}
