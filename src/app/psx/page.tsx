import type { Metadata } from "next";
import { MarketPage } from "@/components/market-hub/market-pages";

export const metadata: Metadata = { title: "PSX KSE-100" };

export default function PsxPage() {
  return <MarketPage section="psx" />;
}
