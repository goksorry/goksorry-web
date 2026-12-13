"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";

type SiteLayoutProps = {
  children: ReactNode;
  header: ReactNode;
  policyBanner: ReactNode;
  footer: ReactNode;
  mobileChatDock: ReactNode;
  desktopChatSidebar: ReactNode;
};

export function SiteLayout({
  children,
  header,
  policyBanner,
  footer,
  mobileChatDock,
  desktopChatSidebar
}: SiteLayoutProps) {
  if (usePathname() === "/") {
    return (
      <div id="page-top" className="world-page">
        {policyBanner}
        <div className="world-page-body">
          {children}
          {desktopChatSidebar}
        </div>
        {mobileChatDock}
      </div>
    );
  }

  return (
    <div id="page-top" className="layout">
      {header}
      <div className="default-chat-workspace">
        <div className="default-chat-content">
          {policyBanner}
          {children}
          {footer}
        </div>
        {desktopChatSidebar}
      </div>
      {mobileChatDock}
    </div>
  );
}
