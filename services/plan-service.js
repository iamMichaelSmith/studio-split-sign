const PLAN_DEFINITIONS = {
  free: {
    key: "free",
    name: "Free",
    monthlySheetLimit: 3,
    monthlyPriceUsdCents: 0,
    annualPriceUsdCents: 0,
    stripePriceEnv: "",
    annualStripePriceEnv: "",
    priceLabel: "$0",
    annualPriceLabel: "",
    compareAtPriceLabel: "",
    annualCompareAtPriceLabel: "",
    discountLabel: "",
    description: "Starter access for testing the workflow."
  },
  creator: {
    key: "creator",
    name: "Creator",
    monthlySheetLimit: 50,
    monthlyPriceUsdCents: 700,
    annualPriceUsdCents: 7000,
    stripePriceEnv: "STRIPE_CREATOR_PRICE_ID",
    annualStripePriceEnv: "STRIPE_CREATOR_ANNUAL_PRICE_ID",
    priceLabel: "$7/mo",
    annualPriceLabel: "$70/yr",
    compareAtPriceLabel: "$10/mo",
    annualCompareAtPriceLabel: "$100/yr",
    discountLabel: "Launch deal",
    description: "For artists, producers, and songwriters using split sheets regularly. Includes approved collaborator profiles, the Windows VST3 plugin, and standalone app."
  },
  studio_pro: {
    key: "studio_pro",
    name: "Studio",
    // null is the unlimited monthly allowance. Do not substitute 0.
    monthlySheetLimit: null,
    monthlyPriceUsdCents: 1900,
    annualPriceUsdCents: 19000,
    stripePriceEnv: "STRIPE_STUDIO_PRO_PRICE_ID",
    annualStripePriceEnv: "STRIPE_STUDIO_ANNUAL_PRICE_ID",
    priceLabel: "$19/mo",
    annualPriceLabel: "$190/yr",
    compareAtPriceLabel: "$30/mo",
    annualCompareAtPriceLabel: "$300/yr",
    discountLabel: "Launch deal",
    description: "For studios, engineers, managers, and regular session workflows. Includes approved collaborator profiles, custom studio-branded PDFs, the Windows VST3 plugin, and standalone app."
  }
};

// Historical sentinel kept for callers that still compare against a finite stand-in.
// Usage summaries and plan definitions use null for unlimited instead.
const UNLIMITED_MONTHLY_SHEET_LIMIT = 2147483647;

function isUnlimitedMonthlySheetLimit(limit) {
  return limit == null || limit === Infinity;
}

function formatMonthlySheetLimit(limit) {
  return isUnlimitedMonthlySheetLimit(limit) ? "Unlimited" : String(limit);
}

function monthlySheetLimitRank(limit) {
  return isUnlimitedMonthlySheetLimit(limit) ? Number.POSITIVE_INFINITY : Number(limit);
}

for (const plan of Object.values(PLAN_DEFINITIONS)) {
  plan.monthlySheetLimitLabel = formatMonthlySheetLimit(plan.monthlySheetLimit);
}

function normalizePlanKey(value) {
  const key = String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  return PLAN_DEFINITIONS[key] ? key : "free";
}

function planForUser(user = {}) {
  const billingPlan = PLAN_DEFINITIONS[normalizePlanKey(user.planKey)] || PLAN_DEFINITIONS.free;
  const complimentaryPlan = user.complimentaryActive
    ? PLAN_DEFINITIONS[normalizePlanKey(user.complimentaryPlanKey)]
    : null;
  if (!complimentaryPlan) return billingPlan;
  return monthlySheetLimitRank(complimentaryPlan.monthlySheetLimit) > monthlySheetLimitRank(billingPlan.monthlySheetLimit)
    ? complimentaryPlan
    : billingPlan;
}

function currentUsageWindow(now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0));
  return {
    start: start.toISOString(),
    end: end.toISOString(),
    label: start.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })
  };
}

function isBillableSplitSheet(doc) {
  return doc?.type === "split-sheet" && String(doc.status || "").toLowerCase() !== "draft";
}

function isInUsageWindow(doc, window) {
  const createdAt = Date.parse(doc?.createdAt || "");
  const start = Date.parse(window.start);
  const end = Date.parse(window.end);
  return Number.isFinite(createdAt) && createdAt >= start && createdAt < end;
}

function buildUsageSummary(user, splitSheets = [], now = new Date(), { unlimited = false } = {}) {
  const plan = planForUser(user);
  const window = currentUsageWindow(now);
  const used = splitSheets.filter((doc) => isBillableSplitSheet(doc) && isInUsageWindow(doc, window)).length;
  const isUnlimited = Boolean(unlimited) || isUnlimitedMonthlySheetLimit(plan.monthlySheetLimit);
  const limit = isUnlimited ? null : Number(plan.monthlySheetLimit);
  const remaining = isUnlimited ? null : Math.max(0, limit - used);
  const percentUsed = !isUnlimited && limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return {
    plan,
    window,
    used,
    limit,
    limitLabel: formatMonthlySheetLimit(isUnlimited ? null : limit),
    remaining,
    percentUsed,
    canCreate: isUnlimited || used < limit,
    unlimited: isUnlimited
  };
}

module.exports = {
  PLAN_DEFINITIONS,
  UNLIMITED_MONTHLY_SHEET_LIMIT,
  buildUsageSummary,
  currentUsageWindow,
  formatMonthlySheetLimit,
  isUnlimitedMonthlySheetLimit,
  monthlySheetLimitRank,
  normalizePlanKey,
  planForUser
};
