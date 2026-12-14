export type ConsentCategory = "essential" | "analytics";
export type CookieSameSite = "Lax" | "Strict" | "None";

// Register every new cookie/localStorage key here before using it anywhere else in the app.

type PersistenceDefinitionBase = {
  key: string;
  category: ConsentCategory;
  label: string;
  description: string;
};

export type CookiePersistenceDefinition = PersistenceDefinitionBase & {
  kind: "cookie";
  maxAgeSeconds: number;
  path: string;
  sameSite: CookieSameSite;
  httpOnly?: boolean;
};

export type LocalStoragePersistenceDefinition = PersistenceDefinitionBase & {
  kind: "localStorage";
};

export type PersistenceDefinition = CookiePersistenceDefinition | LocalStoragePersistenceDefinition;

export const ONE_YEAR_IN_SECONDS = 60 * 60 * 24 * 365;
export const ONE_WEEK_IN_SECONDS = 60 * 60 * 24 * 7;

export const CLIENT_PERSISTENCE_DEFINITIONS = {
  worldAvatarColor: {
    kind: "localStorage",
    key: "goksorry-world-avatar-color",
    category: "essential",
    label: "개미 월드 아바타 색상",
    description: "로그인 없이 사용하는 내 개미의 색상을 저장합니다."
  },
  worldMuted: {
    kind: "localStorage",
    key: "goksorry-world-muted",
    category: "essential",
    label: "개미 월드 효과음 설정",
    description: "개미 월드 효과음의 음소거 상태를 저장합니다. 기본은 무음입니다."
  },
  updownSeen: {
    kind: "localStorage",
    key: "goksorry-updown-seen",
    category: "essential",
    label: "주가 업다운 결과 확인 기록",
    description: "이미 본 주가 업다운 결과를 다시 띄우지 않도록 회원 식별자와 대상별 마지막 확인 날짜를 저장합니다."
  },
  cookieConsent: {
    kind: "cookie",
    key: "goksorry-cookie-consent",
    category: "essential",
    label: "쿠키 동의 상태",
    description: "필수/전체 동의 선택을 기억합니다.",
    maxAgeSeconds: ONE_YEAR_IN_SECONDS,
    path: "/",
    sameSite: "Lax"
  },
  guestChatNickname: {
    kind: "cookie",
    key: "goksorry_guest_chat_nickname",
    category: "essential",
    label: "비회원 채팅 닉네임",
    description: "비회원 채팅 참여 시 입력한 닉네임을 저장합니다.",
    maxAgeSeconds: ONE_YEAR_IN_SECONDS,
    path: "/",
    sameSite: "Lax"
  },
  chatSidebarState: {
    kind: "localStorage",
    key: "goksorry-chat-sidebar-state",
    category: "essential",
    label: "채팅 사이드바 상태",
    description: "데스크탑 채팅 사이드바의 열림/접힘 상태를 저장합니다."
  },
  changeColorMode: {
    kind: "localStorage",
    key: "goksorry-change-color-mode",
    category: "essential",
    label: "등락률 색상 설정",
    description: "가격 및 지수 등락률 색상 체계를 저장합니다."
  },
  changeColorModeCookie: {
    kind: "cookie",
    key: "goksorry-change-color-mode",
    category: "essential",
    label: "등락률 색상 설정",
    description: "첫 화면부터 선택한 등락률 색상 체계로 렌더링하기 위해 저장합니다.",
    maxAgeSeconds: ONE_YEAR_IN_SECONDS,
    path: "/",
    sameSite: "Lax"
  }
} as const satisfies Record<string, PersistenceDefinition>;

export const SERVER_COOKIE_DEFINITIONS = {
  guestChat: {
    kind: "cookie",
    key: "goksorry_guest_chat",
    category: "essential",
    label: "비회원 채팅 세션",
    description: "채팅 세션을 위한 비회원 식별 쿠키입니다.",
    maxAgeSeconds: ONE_WEEK_IN_SECONDS,
    path: "/",
    sameSite: "Lax",
    httpOnly: true
  },
  goksorryRoomGuest: {
    kind: "cookie",
    key: "goksorry_room_guest",
    category: "essential",
    label: "곡소리방 비회원 작성자 세션",
    description: "곡소리방 비회원 작성자가 본인 의견과 덧글을 삭제할 수 있도록 식별합니다.",
    maxAgeSeconds: ONE_YEAR_IN_SECONDS,
    path: "/",
    sameSite: "Lax",
    httpOnly: true
  }
} as const satisfies Record<string, CookiePersistenceDefinition>;

export const GOOGLE_ANALYTICS_COOKIE_PREFIXES = ["_ga", "_gid", "_gat"] as const;

export type ClientPersistenceDefinition =
  (typeof CLIENT_PERSISTENCE_DEFINITIONS)[keyof typeof CLIENT_PERSISTENCE_DEFINITIONS];

export type ServerCookieDefinition =
  (typeof SERVER_COOKIE_DEFINITIONS)[keyof typeof SERVER_COOKIE_DEFINITIONS];
