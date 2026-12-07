import type { Metadata } from "next";
import { MarketPage } from "@/components/market-hub/market-pages";

export const metadata: Metadata = { title: "Cryptocurrency markets" };

export default function CryptocurrencyPage() {
  return <MarketPage section="cryptocurrency" />;
}
