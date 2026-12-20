import {
  BILLING_CONFIG,
  isCheckoutReady,
  paypalPlanIdFor,
  paypalSdkUrl,
  subscribeUrlFor,
} from "./billing-config.js";

let sdkPromise = null;

export function loadPaypalSdk(config = BILLING_CONFIG) {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("PayPal checkout can only load in a browser."));
  }
  if (window.paypal) return Promise.resolve(window.paypal);
  const src = paypalSdkUrl(config);
  if (!src) return Promise.reject(new Error("PayPal Client ID is not configured."));
  if (!sdkPromise) {
    sdkPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.onload = () => {
        if (window.paypal) resolve(window.paypal);
        else reject(new Error("PayPal SDK loaded without a paypal object."));
      };
      script.onerror = () => reject(new Error("Could not load the PayPal SDK."));
      document.head.appendChild(script);
    });
  }
  return sdkPromise;
}

export async function renderPaypalSubscribeButton(container, planId, config = BILLING_CONFIG) {
  if (!container || !isCheckoutReady(planId, config)) return false;
  const hostedUrl = subscribeUrlFor(planId, config);
  if (hostedUrl) {
    container.innerHTML = "";
    const link = document.createElement("a");
    link.href = hostedUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.className = "paypal-hosted-link";
    link.textContent = "Subscribe with PayPal";
    container.appendChild(link);
    return true;
  }

  const paypal = await loadPaypalSdk(config);
  container.innerHTML = "";
  await paypal
    .Buttons({
      style: { layout: "vertical", label: "subscribe" },
      createSubscription(_data, actions) {
        return actions.subscription.create({
          plan_id: paypalPlanIdFor(planId, config),
        });
      },
      onApprove() {
        container.insertAdjacentHTML(
          "beforeend",
          "<p class=\"muted\">PayPal returned an approval, but this static site cannot verify the subscription. Paid access stays locked until a server confirms the PayPal subscription.</p>"
        );
      },
    })
    .render(container);
  return true;
}
