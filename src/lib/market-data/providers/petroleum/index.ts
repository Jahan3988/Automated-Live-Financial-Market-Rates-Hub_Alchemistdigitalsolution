import type { MarketDataProvider } from "../../types";
import { ConfiguredMarketDataProvider } from "../common";
import { PsoFuelPricesProvider } from "./pso";

export const petroleumProviders: MarketDataProvider[] = [
  new PsoFuelPricesProvider(),
  new ConfiguredMarketDataProvider("petroleum", "primary"),
  new ConfiguredMarketDataProvider("petroleum", "secondary"),
];
