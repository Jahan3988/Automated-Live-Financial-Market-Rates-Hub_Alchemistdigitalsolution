import type { Metadata } from "next";
import { Suspense } from "react";
import { MarketTicker } from "@/components/market-hub/market-ticker";

export const metadata: Metadata = {
  title: "Financial Market Ticker",
  description:
    "A compact, source-attributed ticker for international and Pakistani markets.",
  robots: { index: false, follow: false },
};

type TickerPageProps = {
  searchParams: Promise<{ theme?: string | string[] | undefined }>;
};

export default function TickerPage({ searchParams }: TickerPageProps) {
  return (
    <Suspense fallback={<TickerLoading />}>
      <ThemedTicker searchParams={searchParams} />
    </Suspense>
  );
}

async function ThemedTicker({ searchParams }: TickerPageProps) {
  const query = await searchParams;
  const theme = query.theme === "light" ? "light" : "dark";
  return <MarketTicker theme={theme} />;
}

function TickerLoading() {
  return (
    <main className="ticker-widget ticker-widget--loading" data-theme="dark">
      <span>Connecting to market feed</span>
    </main>
  );
}
