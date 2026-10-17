import {
  initializePaddle,
  type Paddle,
  type CountryCode,
} from "@paddle/paddle-js";
import { api, clearPendingToken } from "./api";

export type PaidPlan = "pack" | "plus";
export interface PaddleConfig {
  environment: string;
  client_token: string | null;
  price_ids: Record<PaidPlan, string>;
  country_code: CountryCode | null;
  preview_enabled: boolean;
  checkout_enabled: boolean;
}

let configPromise: Promise<PaddleConfig> | undefined;
let paddlePromise: Promise<Paddle> | undefined;
let pricingPromise: Promise<Record<string, string>> | undefined;
let initializedToken: string | undefined;
let currentCheckout: { kind: PaidPlan; successUrl: string } | undefined;

export function getPaddleConfig() {
  configPromise ||= api<PaddleConfig>("/billing/config").catch((error) => {
    configPromise = undefined;
    throw error;
  });
  return configPromise;
}

export function getPaddle(config: PaddleConfig): Promise<Paddle> {
  if (
    !["sandbox", "production"].includes(config.environment) ||
    !config.client_token?.startsWith(
      config.environment === "sandbox" ? "test_" : "live_",
    )
  )
    return Promise.reject(
      new Error("Payment environment or token is invalid."),
    );
  if (initializedToken && initializedToken !== config.client_token)
    return Promise.reject(
      new Error("Payment settings changed. Please reload."),
    );
  initializedToken = config.client_token;
  // One shared promise also covers concurrent mounts and React StrictMode.
  paddlePromise ||= initializePaddle({
    environment: config.environment === "sandbox" ? "sandbox" : "production",
    token: config.client_token,
    checkout: { settings: { displayMode: "overlay", variant: "one-page" } },
    eventCallback: (event) => {
      if (event.name === "checkout.completed" && currentCheckout) {
        clearPendingToken("purchase:" + currentCheckout.kind);
        // The destination reads an authenticated server order. No credits are granted here.
        window.location.assign(currentCheckout.successUrl);
      }
      if (
        event.name === "checkout.error" ||
        event.name === "checkout.payment.error"
      )
        window.dispatchEvent(new Event("piksy:checkout-error"));
    },
  }).then((paddle) => {
    if (!paddle)
      throw new Error("Checkout could not load. Please reload and try again.");
    return paddle;
  });
  return paddlePromise;
}

export function previewPrices(config: PaddleConfig) {
  pricingPromise ||= getPaddle(config)
    .then(async (paddle) => {
      const response = await paddle.PricePreview({
        items: Object.values(config.price_ids).map((priceId) => ({
          priceId,
          quantity: 1,
        })),
        ...(config.country_code
          ? { address: { countryCode: config.country_code } }
          : {}),
      });
      const prices: Record<string, string> = {};
      for (const item of response.data.details.lineItems)
        prices[item.price.id] = item.formattedTotals.total;
      if (Object.values(config.price_ids).some((id) => !prices[id]))
        throw new Error("Pricing is temporarily unavailable.");
      return prices;
    })
    .catch((error) => {
      pricingPromise = undefined;
      throw error;
    });
  return pricingPromise;
}

export async function openCheckout(
  config: PaddleConfig,
  order: {
    transaction_id: string;
    purchase_id: string;
    price_id: string;
    email: string | null;
  },
  kind: PaidPlan,
) {
  if (!config.checkout_enabled || order.price_id !== config.price_ids[kind])
    throw new Error("Payment settings changed. Please reload.");
  const paddle = await getPaddle(config);
  const successUrl = new URL(
    `/me?purchase=${encodeURIComponent(order.purchase_id)}`,
    window.location.origin,
  ).href;
  currentCheckout = { kind, successUrl };
  // This server-created transaction contains exactly the Price ID previewed above.
  paddle.Checkout.open({
    transactionId: order.transaction_id,
    ...(order.email ? { customer: { email: order.email } } : {}),
    settings: { displayMode: "overlay", variant: "one-page", successUrl },
  });
}
