"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { Icon, type IconName } from "./icons";
import type { ScraperHealth } from "./types";

export type SectionKey = "overview" | "markets" | "history" | "sources";

const navigationItems: Array<{
  key: SectionKey;
  label: string;
  href: string;
  icon: "grid" | "chart" | "database" | "activity";
}> = [
  { key: "overview", label: "Overview", href: "/#market-overview", icon: "grid" },
  { key: "markets", label: "Market data", href: "/#market-table", icon: "chart" },
  { key: "history", label: "Price history", href: "/#price-history", icon: "activity" },
  { key: "sources", label: "Source health", href: "/#data-sources", icon: "database" },
];

const assetClasses: Array<{ label: string; href: string; icon: IconName }> = [
  { label: "Gold", href: "/gold", icon: "gold" },
  { label: "Silver", href: "/silver", icon: "silver" },
  { label: "Currency", href: "/currency", icon: "currency" },
  { label: "Petroleum", href: "/petroleum", icon: "fuel" },
  { label: "Cryptocurrency", href: "/cryptocurrency", icon: "crypto" },
  { label: "PSX KSE-100", href: "/psx", icon: "stock" },
];

export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <span className="brand-mark__bar brand-mark__bar--one" />
      <span className="brand-mark__bar brand-mark__bar--two" />
      <span className="brand-mark__bar brand-mark__bar--three" />
    </span>
  );
}

export function SideNavigation({
  active,
  health,
  onNavigate,
  onMarketNavigate,
}: {
  active: SectionKey | null;
  health: ScraperHealth | null;
  onNavigate?: (section: SectionKey) => void;
  onMarketNavigate?: () => void;
}) {
  const pathname = usePathname();
  return (
    <div className="sidebar-content">
      <Link className="brand" href="/" onClick={() => onNavigate?.("overview")}>
        <BrandMark />
        <span className="brand__copy">
          <strong>PAK MARKET</strong>
          <small>MARKET INTELLIGENCE</small>
        </span>
      </Link>

      <div className="sidebar-label">WORKSPACE</div>
      <nav className="primary-nav" aria-label="Primary navigation">
        {navigationItems.map((item) => {
          const selected = pathname === "/" && active === item.key;
          return (
            <Link
              className={`primary-nav__link ${selected ? "is-active" : ""}`}
              href={item.href}
              key={item.key}
              aria-current={selected ? "location" : undefined}
              onClick={() => onNavigate?.(item.key)}
            >
              {selected ? (
                <motion.span
                  className="primary-nav__indicator"
                  layoutId="active-navigation-indicator"
                  transition={{ duration: 0.22, ease: "easeOut" }}
                />
              ) : null}
              <Icon name={item.icon} size={17} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="sidebar-separator" />
      <div className="sidebar-label">ASSET CLASSES</div>
      <div className="coverage-list">
        {assetClasses.map((item) => (
          <Link
            className={`coverage-list__item ${pathname === item.href ? "is-active" : ""}`}
            href={item.href}
            key={item.href}
            aria-current={pathname === item.href ? "page" : undefined}
            onClick={onMarketNavigate}
          >
            <span className={`coverage-list__glyph coverage-list__glyph--${item.icon}`}>
              <Icon name={item.icon} size={14} />
            </span>
            <span>{item.label}</span>
          </Link>
        ))}
      </div>

      <div className="sidebar-bottom">
        <div className="sidebar-health">
          <div className="sidebar-health__top">
            <span className="sidebar-health__icon"><Icon name="shield" size={16} /></span>
            <span>DATA INTEGRITY</span>
          </div>
          <strong>
            {health?.status === "healthy"
              ? "All feeds reporting"
              : health?.status === "failed"
                ? "Feed issue detected"
                : health?.status === "degraded"
                  ? "Partial coverage"
                  : "Awaiting sync history"}
          </strong>
          <span className="sidebar-health__note">Verified source status</span>
        </div>
        <div className="sidebar-footer">
          <span>© Pak Market</span>
          <span>Data with provenance</span>
        </div>
      </div>
    </div>
  );
}
