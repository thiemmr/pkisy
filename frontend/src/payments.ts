import { api } from "./api";
import type { PaddleConfig, PaidPlan } from "./paddle";

export interface PaymentConfig extends PaddleConfig {
  provider?: "paddle" | "creem";
}

let configPromise: Promise<PaymentConfig> | undefined;
let pricesPromise: Promise<Record<string, string>> | undefined;

export function getPaymentConfig() {
  configPromise ||= api<PaymentConfig>("/billing/config").catch((error) => {
    configPromise = undefined;
    throw error;
  });
  return configPromise;
}

export async function previewPrices(config: PaymentConfig) {
  if (config.provider !== "creem")
    return (await import("./paddle")).previewPrices(config);
  pricesPromise ||= api<{ prices: Record<string, string> }>("/billing/prices")
    .then(({ prices }) => {
      if (
        Object.values(config.price_ids).some(
          (id) => typeof prices[id] !== "string",
        )
      )
        throw new Error("Pricing is temporarily unavailable.");
      return prices;
    })
    .catch((error) => {
      pricesPromise = undefined;
      throw error;
    });
  return pricesPromise;
}

export async function openCheckout(
  config: PaymentConfig,
  order: {
    provider?: string;
    transaction_id: string;
    purchase_id: string;
    price_id: string;
    email: string | null;
    checkout_url?: string;
  },
  kind: PaidPlan,
) {
  if (config.provider !== "creem")
    return (await import("./paddle")).openCheckout(config, order, kind);
  if (
    !config.checkout_enabled ||
    order.provider !== "creem" ||
    order.price_id !== config.price_ids[kind]
  )
    throw new Error("Payment settings changed. Please reload.");
  openCreemCheckout(order.checkout_url || "");
}

export function openCreemCheckout(url: string) {
  const target = new URL(url);
  if (
    target.protocol !== "https:" ||
    target.username ||
    target.password ||
    target.port ||
    ![
      "creem.io",
      "www.creem.io",
      "checkout.creem.io",
      "test-checkout.creem.io",
    ].includes(target.hostname)
  )
    throw new Error("Checkout could not load. Please try again.");
  // Keep the request token until a signed webhook confirms fulfillment.
  window.location.assign(target.href);
}
