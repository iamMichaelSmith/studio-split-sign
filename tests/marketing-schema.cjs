const assert = require("node:assert/strict");
const { test } = require("node:test");
const { startApp } = require("./helpers/isolated-app.cjs");

const marketingHost = { "x-forwarded-host": "splitsheetstudio.test" };

function jsonLdNodes(html) {
  const blocks = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)];
  assert.ok(blocks.length > 0, "missing JSON-LD");
  return blocks.flatMap((match) => {
    const parsed = JSON.parse(match[1]);
    assert.equal(parsed["@context"], "https://schema.org");
    return Array.isArray(parsed["@graph"]) ? parsed["@graph"] : [parsed];
  });
}

function visibleText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ");
}

function assertFaqMatchesPage(nodes, text) {
  const faqs = nodes.filter((node) => node["@type"] === "FAQPage");
  assert.equal(faqs.length, 1);
  assert.ok(faqs[0].mainEntity.length >= 3);
  for (const entity of faqs[0].mainEntity) {
    assert.equal(entity["@type"], "Question");
    assert.equal(entity.acceptedAnswer["@type"], "Answer");
    assert.ok(entity.name && entity.acceptedAnswer.text);
    assert.ok(text.includes(entity.name), `hidden question: ${entity.name}`);
    assert.ok(text.includes(entity.acceptedAnswer.text), `hidden answer: ${entity.name}`);
  }
}

function assertBreadcrumb(nodes, text) {
  const lists = nodes.filter((node) => node["@type"] === "BreadcrumbList");
  assert.equal(lists.length, 1);
  const items = lists[0].itemListElement;
  assert.ok(items.length >= 2);
  items.forEach((item, index) => {
    assert.equal(item["@type"], "ListItem");
    assert.equal(item.position, index + 1);
    assert.match(item.item, /^https:\/\/splitsheetstudio\.com\//);
    assert.ok(text.includes(item.name), `breadcrumb not visible: ${item.name}`);
  });
}

function assertOrganization(nodes) {
  const org = nodes.find((node) => node["@type"] === "Organization" && node.name === "Split Sheet Studio");
  assert.ok(org);
  assert.equal(org.url, "https://splitsheetstudio.com");
  assert.equal(org.logo.url, "https://splitsheetstudio.com/split-sheet-studio-logo.png");
  assert.equal(org.legalName, "Blak Marigold Studio");
  assert.deepEqual(org.sameAs, ["https://www.blakmarigold.com/"]);
  assert.equal(org.email, "Contact@blakmarigold.com");
  assert.equal(org.address.streetAddress, "14321 James Buchanan St");
  assert.equal(org.address.addressLocality, "Manor");
  assert.equal(org.telephone, undefined);
}

function assertSoftware(nodes) {
  const apps = nodes.filter((node) => node["@type"] === "SoftwareApplication");
  assert.equal(apps.length, 1);
  const app = apps[0];
  assert.equal(app.name, "Split Sheet Studio");
  assert.equal(app.applicationCategory, "BusinessApplication");
  assert.match(app.operatingSystem, /Windows 10/);
  assert.match(app.operatingSystem, /Web/);
  assert.equal(app.offers["@type"], "AggregateOffer");
  assert.equal(app.offers.priceCurrency, "USD");
  assert.equal(Number(app.offers.lowPrice), 0);
  assert.equal(Number(app.offers.highPrice), 19);
  assert.equal(Number(app.offers.offerCount), 3);
  assert.equal(app.aggregateRating, undefined);
}

test("marketing pages expose FAQ, organization, software, and breadcrumb schema that matches the page", async () => {
  const app = await startApp();
  try {
    const pages = [
      { path: "/", faq: true, software: true, breadcrumb: false, video: true },
      { path: "/pricing", faq: true, software: true, breadcrumb: true },
      { path: "/plugin", faq: true, software: true, breadcrumb: true },
      { path: "/free-split-sheet-template", faq: true, software: false, breadcrumb: true },
      { path: "/vst-split-sheet-plugin", faq: true, software: true, breadcrumb: true },
      { path: "/split-sheet-app-comparison", faq: true, software: true, breadcrumb: true },
      { path: "/remote-split-sheet-signing", faq: true, software: true, breadcrumb: true },
      { path: "/about", faq: true, software: false, breadcrumb: true },
      { path: "/contact", faq: true, software: false, breadcrumb: true },
      { path: "/support", faq: true, software: false, breadcrumb: true },
      { path: "/featured", faq: false, software: false, breadcrumb: true },
      { path: "/blog", faq: false, software: false, breadcrumb: true }
    ];

    for (const page of pages) {
      const response = await fetch(`${app.baseUrl}${page.path}`, { headers: marketingHost });
      assert.equal(response.status, 200, page.path);
      const html = await response.text();
      const csp = response.headers.get("content-security-policy");
      assert.match(csp, /script-src 'self' 'nonce-[^']+'/);
      assert.match(csp, /https:\/\/www\.googletagmanager\.com/);
      assert.match(csp, /https:\/\/www\.google-analytics\.com/);
      assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `${page.path} h1 count`);
      const nodes = jsonLdNodes(html);
      const encoded = JSON.stringify(nodes);
      assert.equal(encoded.includes("aggregateRating"), false, `${page.path} must not invent a rating`);
      assert.equal(encoded.includes("512-593-1267"), false);
      const text = visibleText(html);
      assertOrganization(nodes);
      if (page.faq) assertFaqMatchesPage(nodes, text);
      else assert.equal(nodes.filter((node) => node["@type"] === "FAQPage").length, 0, page.path);
      if (page.software) assertSoftware(nodes);
      if (page.breadcrumb) assertBreadcrumb(nodes, text);
      else assert.equal(nodes.filter((node) => node["@type"] === "BreadcrumbList").length, 0, page.path);
      if (page.video) assert.ok(nodes.some((node) => node["@type"] === "VideoObject"));
      if (page.path === "/") assert.ok(nodes.some((node) => node["@type"] === "WebSite"));
    }

    for (const slug of ["music-split-sheet-template", "how-to-make-a-songwriter-split-sheet"]) {
      const response = await fetch(`${app.baseUrl}/blog/${slug}`, { headers: marketingHost });
      assert.equal(response.status, 200, slug);
      const html = await response.text();
      assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, slug);
      assert.match(html, new RegExp(`<link rel="canonical" href="https://splitsheetstudio.com/blog/${slug}">`));
      assert.match(html, /property="og:title"/);
      assert.match(html, /property="og:description"/);
      assert.match(html, /property="og:url"/);
      assert.match(html, /name="twitter:card" content="summary_large_image"/);
      assert.ok((html.match(/https:\/\/app\.splitsheetstudio\.com\/signup/g) || []).length >= 3, `${slug} signup CTAs`);
      const nodes = jsonLdNodes(html);
      assert.ok(nodes.some((node) => node["@type"] === "BlogPosting"));
      assertFaqMatchesPage(nodes, visibleText(html));
      assertBreadcrumb(nodes, visibleText(html));
      const h1 = html.match(/<h1>([^<]+)<\/h1>/)[1];
      assert.ok(visibleText(html).includes(h1));
    }

    const index = await (await fetch(`${app.baseUrl}/blog`, { headers: marketingHost })).text();
    assert.match(index, /href="\/blog\/music-split-sheet-template"/);
    assert.match(index, /href="\/blog\/how-to-make-a-songwriter-split-sheet"/);

    const sitemap = await (await fetch(`${app.baseUrl}/sitemap.xml`, { headers: marketingHost })).text();
    assert.match(sitemap, /\/blog\/music-split-sheet-template/);
    assert.match(sitemap, /\/blog\/how-to-make-a-songwriter-split-sheet/);
    assert.match(sitemap, /\/free-split-sheet-template/);
    assert.match(sitemap, /\/vst-split-sheet-plugin/);
    assert.match(sitemap, /\/split-sheet-app-comparison/);
    assert.match(sitemap, /\/remote-split-sheet-signing/);

    const signup = await fetch(`${app.baseUrl}/signup`);
    assert.equal(signup.status, 200);
    assert.match(await signup.text(), /Create your free account/);
    const home = await (await fetch(`${app.baseUrl}/`, { headers: marketingHost })).text();
    assert.match(home, /href="[^"]*\/signup"/);
  } finally {
    await app.stop();
  }
});
