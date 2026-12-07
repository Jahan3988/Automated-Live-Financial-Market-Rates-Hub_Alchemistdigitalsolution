import type { Metadata } from "next";
import { MarketPage } from "@/components/market-hub/market-pages";

export const metadata: Metadata = { title: "Petroleum prices" };

export default function PetroleumPage() {
  return <MarketPage section="petroleum" />;
}
