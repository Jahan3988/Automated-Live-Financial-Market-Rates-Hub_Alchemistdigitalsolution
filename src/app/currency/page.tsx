import type { Metadata } from "next";
import { MarketPage } from "@/components/market-hub/market-pages";

export const metadata: Metadata = { title: "Currency markets" };

export default function CurrencyPage() {
  return <MarketPage section="currency" />;
}
