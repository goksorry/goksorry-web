import type { Metadata } from "next";
import { getServerSession } from "next-auth";
import { headers } from "next/headers";
import { Suspense } from "react";
import "@/app/globals.css";
import "@/app/points.css";
import { AnalyticsScripts } from "@/components/analytics-scripts";
import { ChatDock } from "@/components/chat-dock";
import { ChatSidebar } from "@/components/chat-sidebar";
import { CookieConsentBanner } from "@/components/cookie-consent-banner";
import { CookieConsentProvider } from "@/components/cookie-consent-provider";
import { AuthSessionProvider } from "@/components/auth-session-provider";
import { PolicyChangeBanner } from "@/components/policy-change-banner";
import { ProfileSetupRedirect } from "@/components/profile-setup-redirect";
import { SiteFooter } from "@/components/site-footer";
import { SiteLayout } from "@/components/site-layout";
import { SiteHeader } from "@/components/site-header";
import { arePointsEnabled, getChatServerEnv } from "@/lib/env";
import { authOptions } from "@/lib/auth";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/seo";
import {
  CHANGE_COLOR_MODE_REQUEST_HEADER,
  DEFAULT_CHANGE_COLOR_MODE,
  normalizeChangeColorMode
} from "@/lib/change-color-mode";

const googleAnalyticsMeasurementId = "G-9X029VJV3K";

export const metadata: Metadata = {
  title: {
    default: SITE_NAME,
    template: `%s | ${SITE_NAME}`
  },
  description: SITE_DESCRIPTION,
  metadataBase: new URL(SITE_URL),
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    locale: "ko_KR",
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    url: SITE_URL,
    images: [
      {
        url: "/goksorry_logo.png",
        alt: `${SITE_NAME} 로고`
      }
    ]
  },
  twitter: {
    card: "summary",
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    images: ["/goksorry_logo.png"]
  }
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const chatEnv = getChatServerEnv();
  const initialSession = await getServerSession(authOptions);
  const requestHeaders = headers();
  const initialChangeColorMode =
    normalizeChangeColorMode(requestHeaders.get(CHANGE_COLOR_MODE_REQUEST_HEADER)) ?? DEFAULT_CHANGE_COLOR_MODE;

  return (
    <html lang="ko" data-change-color-mode={initialChangeColorMode}>
      <body>
        <AuthSessionProvider session={initialSession} pointsEnabled={arePointsEnabled()}>
          <CookieConsentProvider>
            <AnalyticsScripts measurementId={googleAnalyticsMeasurementId} />
            <SiteLayout
              header={<SiteHeader />}
              policyBanner={
                <Suspense fallback={null}>
                  <PolicyChangeBanner />
                </Suspense>
              }
              footer={<SiteFooter />}
              mobileChatDock={<ChatDock enabled={chatEnv.enabled} />}
              desktopChatSidebar={<ChatSidebar enabled={chatEnv.enabled} />}
            >
              <main className="main">
                <Suspense fallback={null}>
                  <ProfileSetupRedirect />
                </Suspense>
                {children}
              </main>
            </SiteLayout>
            <CookieConsentBanner />
          </CookieConsentProvider>
        </AuthSessionProvider>
      </body>
    </html>
  );
}
