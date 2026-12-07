import type { Metadata } from "next";
import { MarketPage } from "@/components/market-hub/market-pages";

export const metadata: Metadata = { title: "Gold markets" };

export default function GoldPage() {
  return <MarketPage section="gold" />;
}
