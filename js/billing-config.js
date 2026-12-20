/**
 * PayPal subscription configuration.
 *
 * This file is safe to commit. Put only public values here:
 * - PayPal Client ID (public)
 * - PayPal subscription plan IDs
 * - Optional hosted PayPal subscribe-button URLs
 *
 * Never put a PayPal Client Secret, webhook secret, or access token in this repository.
 *
 * Payments stay inactive until you add real plan IDs or subscribe URLs and set
 * paymentsEnabled to true. Even then, a static site cannot verify that someone paid.
 * Reliable paid access needs accounts and server-side PayPal verification.
 */
export const BILLING_CONFIG = {
  paymentsEnabled: false,
  paypalClientId: "", // Public Client ID only. Example: "AYxxxxxxxx"
  planIds: {
    monthly: "", // $6.99 per month. Example: "P-xxxxxxxx"
    annual: "", // $65.88 billed once a year
    twoYear: "", // $119.76 paid all at once every 2 years
  },
  subscribeUrls: {
    monthly: "", // Optional hosted button URL from PayPal
    annual: "",
    twoYear: "",
  },
};

export const PLANS = [
  {
    id: "monthly",
    name: "Monthly",
    priceLabel: "$6.99",
    cadence: "per month",
    billed: "Billed monthly",
    equivalent: null,
  },
  {
    id: "annual",
    name: "Annual",
    priceLabel: "$65.88",
    cadence: "per year",
    billed: "Billed once a year",
    equivalent: "$5.49 per month",
  },
  {
    id: "twoYear",
    name: "2-year",
    priceLabel: "$119.76",
    cadence: "every 2 years",
    billed: "Paid all at once",
    equivalent: "$4.99 per month",
  },
];

export function planById(planId) {
  return PLANS.find((plan) => plan.id === planId) || null;
}

export function paypalPlanIdFor(planId, config = BILLING_CONFIG) {
  return String(config.planIds?.[planId] || "").trim();
}

export function subscribeUrlFor(planId, config = BILLING_CONFIG) {
  return String(config.subscribeUrls?.[planId] || "").trim();
}

export function isPaypalPlanId(value) {
  return /^P-[A-Z0-9]+$/i.test(String(value || "").trim());
}

export function isPaypalSubscribeUrl(value) {
  return /^https:\/\/(www\.)?(sandbox\.)?paypal\.com\//i.test(String(value || "").trim());
}

export function isCheckoutReady(planId, config = BILLING_CONFIG) {
  if (!config.paymentsEnabled) return false;
  if (isPaypalSubscribeUrl(subscribeUrlFor(planId, config))) return true;
  return Boolean(String(config.paypalClientId || "").trim()) && isPaypalPlanId(paypalPlanIdFor(planId, config));
}

export function checkoutUnavailableReason(planId, config = BILLING_CONFIG) {
  if (isCheckoutReady(planId, config)) return "";
  return "Payments are not active yet. No charge will be made. PayPal subscription checkout will open after plan IDs or subscribe buttons are added.";
}

export function paypalSdkUrl(config = BILLING_CONFIG) {
  const clientId = String(config.paypalClientId || "").trim();
  if (!clientId) return "";
  const params = new URLSearchParams({
    "client-id": clientId,
    vault: "true",
    intent: "subscription",
  });
  return `https://www.paypal.com/sdk/js?${params.toString()}`;
}
