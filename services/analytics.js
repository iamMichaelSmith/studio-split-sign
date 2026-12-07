const MEASUREMENT_ID_PATTERN = /^G-[A-Z0-9]+$/;
const PLACEHOLDER_MEASUREMENT_IDS = new Set([
  "REPLACE_WITH_GA4_MEASUREMENT_ID",
  "G-XXXXXXXXXX",
  "G-PLACEHOLDER"
]);

function measurementIdFromEnv(value) {
  const id = String(value || "").trim();
  if (!id || PLACEHOLDER_MEASUREMENT_IDS.has(id) || !MEASUREMENT_ID_PATTERN.test(id)) return "";
  return id;
}

function cleanString(value, pattern, max = 80) {
  const text = String(value ?? "").trim();
  if (!text || text.length > max || text.includes("@")) return "";
  if (pattern && !pattern.test(text)) return "";
  return text;
}

function money(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > 100000) return null;
  return Math.round(amount * 100) / 100;
}

function sanitizeGaEvent(name, params = {}) {
  const input = params && typeof params === "object" ? params : {};
  const out = {};

  if (name === "sign_up") {
    const method = cleanString(input.method, /^(email|google|apple)$/, 20);
    if (!method) return null;
    out.method = method;
  } else if (name === "split_sheet_sent") {
    out.method = "invite";
    const count = Number(input.contributor_count);
    if (Number.isInteger(count) && count >= 2 && count <= 50) out.contributor_count = count;
  } else if (name === "plugin_download") {
    const platform = cleanString(input.platform, /^(windows|mac)$/, 20);
    if (!platform) return null;
    out.method = "link";
    out.platform = platform;
  } else if (name === "contact") {
    out.method = "mailto";
  } else if (name === "begin_checkout" || name === "purchase") {
    const currency = cleanString(String(input.currency || "USD").toUpperCase(), /^[A-Z]{3}$/, 3);
    const value = money(input.value);
    if (!currency || value == null) return null;
    out.currency = currency;
    out.value = value;
    const itemId = cleanString(input.item_id, /^[a-z0-9_]{1,40}$/, 40);
    if (itemId) out.item_id = itemId;
    if (name === "purchase") {
      const transactionId = cleanString(input.transaction_id, /^[A-Za-z0-9_.:-]{1,80}$/, 80);
      if (!transactionId) return null;
      out.transaction_id = transactionId;
      if (Array.isArray(input.items)) {
        out.items = input.items.slice(0, 5).map((item) => {
          const cleaned = {};
          const id = cleanString(item?.item_id, /^[a-z0-9_]{1,40}$/, 40);
          const itemName = cleanString(item?.item_name, /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,80}$/, 80);
          const price = money(item?.price);
          const quantity = Number(item?.quantity);
          if (id) cleaned.item_id = id;
          if (itemName) cleaned.item_name = itemName;
          if (price != null) cleaned.price = price;
          if (Number.isInteger(quantity) && quantity > 0 && quantity < 100) cleaned.quantity = quantity;
          return cleaned;
        }).filter((item) => item.item_id);
      }
    }
  } else {
    return null;
  }

  return { name, params: out };
}

function transactionIdFromSession(session) {
  const paymentIntent = session?.payment_intent;
  if (typeof paymentIntent === "string" && paymentIntent) return paymentIntent;
  if (paymentIntent && typeof paymentIntent.id === "string") return paymentIntent.id;
  return String(session?.id || "");
}

function purchaseParamsFromStripeSession(session, { expectedUserId = "", plans = {} } = {}) {
  if (String(session?.payment_status || "").toLowerCase() !== "paid") return null;
  const checkoutType = String(session?.metadata?.checkoutType || "");
  if (checkoutType === "subscription_plan") {
    const owner = String(session.client_reference_id || session.metadata?.userId || "");
    if (!expectedUserId || owner !== String(expectedUserId)) return null;
  }

  let cents = Number(session.amount_total);
  const planKey = String(session?.metadata?.planKey || "");
  const interval = String(session?.metadata?.billingInterval || "month");
  const plan = plans?.[planKey];
  if ((!Number.isFinite(cents) || cents <= 0) && plan) {
    cents = interval === "year" ? Number(plan.annualPriceUsdCents) : Number(plan.monthlyPriceUsdCents);
  }
  if (!Number.isFinite(cents) || cents <= 0) return null;

  const itemId = checkoutType === "subscription_plan" ? (planKey || "plan") : "plugin";
  const itemName = checkoutType === "subscription_plan"
    ? (plan?.name || "Plan")
    : "Plugin";
  const value = Math.round(cents) / 100;
  return sanitizeGaEvent("purchase", {
    transaction_id: transactionIdFromSession(session),
    value,
    currency: String(session.currency || "usd").toUpperCase(),
    item_id: itemId,
    items: [{ item_id: itemId, item_name: itemName, price: value, quantity: 1 }]
  });
}

async function claimPurchaseOnce(store, transactionId) {
  const key = `analytics:purchase:${transactionId}`;
  return store.withLock(key, async () => {
    const existing = await store.get(key);
    if (existing?.reportedAt) return false;
    await store.set(key, { reportedAt: new Date().toISOString(), transactionId });
    return true;
  });
}

module.exports = {
  measurementIdFromEnv,
  sanitizeGaEvent,
  purchaseParamsFromStripeSession,
  claimPurchaseOnce
};
