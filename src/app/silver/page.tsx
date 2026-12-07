import type { Metadata } from "next";
import { MarketPage } from "@/components/market-hub/market-pages";

export const metadata: Metadata = { title: "Silver markets" };

export default function SilverPage() {
  return <MarketPage section="silver" />;
}
