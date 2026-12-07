(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root && root.document) api.install(root);
})(typeof window !== "undefined" ? window : globalThis, function () {
  function pathnameOf(href, origin) {
    try {
      return new URL(href, origin || "https://splitsheetstudio.com").pathname;
    } catch {
      return "";
    }
  }

  function classifyClick(href, origin) {
    const raw = String(href || "").trim();
    if (/^mailto:/i.test(raw)) return { name: "contact", params: { method: "mailto" } };
    const pathname = pathnameOf(raw, origin);
    if (pathname === "/downloads/plugin/mac/latest") {
      return { name: "plugin_download", params: { method: "link", platform: "mac" } };
    }
    if (pathname === "/downloads/plugin/latest" || /^\/downloads\/plugin\/[^/]+$/.test(pathname)) {
      return { name: "plugin_download", params: { method: "link", platform: "windows" } };
    }
    return null;
  }

  function classifySubmit(action, fields) {
    const pathname = pathnameOf(action || "", "https://splitsheetstudio.com");
    if (pathname !== "/account/billing/checkout" && pathname !== "/buy/plugin") return null;
    const currency = String(fields.currency || "USD").trim().toUpperCase();
    const value = Number(fields.value);
    const params = { currency: /^[A-Z]{3}$/.test(currency) ? currency : "USD" };
    if (Number.isFinite(value) && value >= 0) params.value = Math.round(value * 100) / 100;
    const itemId = String(fields.item_id || "").trim();
    if (/^[a-z0-9_]{1,40}$/.test(itemId)) params.item_id = itemId;
    return { name: "begin_checkout", params };
  }

  function track(win, name, params) {
    const payload = Object.assign({ transport_type: "beacon" }, params);
    win.dataLayer = win.dataLayer || [];
    if (typeof win.gtag === "function") win.gtag("event", name, payload);
    else win.dataLayer.push(["event", name, payload]);
    if (win.__SSS_ANALYTICS_DEBUG && win.console) win.console.log("[analytics]", name, payload);
  }

  function eventElement(target) {
    if (!target) return null;
    if (target.nodeType === 1) return target;
    return target.parentElement || null;
  }

  function install(win) {
    const doc = win && win.document;
    if (!doc || doc.__sssAnalyticsBound || typeof doc.addEventListener !== "function") return;
    doc.__sssAnalyticsBound = true;
    const origin = win.location && win.location.origin;

    doc.addEventListener("click", function (event) {
      const element = eventElement(event.target);
      const link = element && typeof element.closest === "function" ? element.closest("a[href]") : null;
      if (!link) return;
      const hit = classifyClick(link.getAttribute("href") || "", origin);
      if (hit) track(win, hit.name, hit.params);
    }, true);

    doc.addEventListener("submit", function (event) {
      const form = event.target;
      if (!form || typeof form.getAttribute !== "function") return;
      const hit = classifySubmit(form.getAttribute("action") || "", {
        currency: form.getAttribute("data-analytics-currency"),
        value: form.getAttribute("data-analytics-value"),
        item_id: form.getAttribute("data-analytics-item")
      });
      if (hit) track(win, hit.name, hit.params);
    }, true);
  }

  return { install, classifyClick, classifySubmit, track };
});
