import { cryptoProviders } from "./providers/crypto";
import { currencyProviders } from "./providers/currency";
import { goldProviders } from "./providers/gold";
import { petroleumProviders } from "./providers/petroleum";
import { silverProviders } from "./providers/silver";
import { stockProviders } from "./providers/stock";
import {
  marketCategories,
  type MarketCategory,
  type MarketDataProvider,
} from "./types";

const providersByCategory: Record<MarketCategory, MarketDataProvider[]> = {
  gold: goldProviders,
  silver: silverProviders,
  currency: currencyProviders,
  petroleum: petroleumProviders,
  crypto: cryptoProviders,
  stock: stockProviders,
};

export function providersFor(category: MarketCategory): MarketDataProvider[] {
  return [...providersByCategory[category]].sort((left, right) => {
    if (left.role === right.role) {
      return left.id.localeCompare(right.id);
    }
    return left.role === "primary" ? -1 : 1;
  });
}

export { marketCategories };
