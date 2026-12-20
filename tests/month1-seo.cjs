const assert = require("node:assert/strict");
const { test } = require("node:test");
const { startApp } = require("./helpers/isolated-app.cjs");

const marketingHost = { "x-forwarded-host": "splitsheetstudio.test" };
const wwwHost = { "x-forwarded-host": "www.splitsheetstudio.test" };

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
    .replace(/\s+/g, " ");
}

test("www marketing host 301 redirects to non-www while preserving path and query", async () => {
  const app = await startApp();
  try {
    const response = await fetch(`${app.baseUrl}/blog/music-split-sheet-template?utm_source=gsc&ref=www`, {
      headers: wwwHost,
      redirect: "manual"
    });
    assert.equal(response.status, 301);
    assert.equal(
      response.headers.get("location"),
      "https://splitsheetstudio.test/blog/music-split-sheet-template?utm_source=gsc&ref=www"
    );

    const root = await fetch(`${app.baseUrl}/?q=1`, { headers: wwwHost, redirect: "manual" });
    assert.equal(root.status, 301);
    assert.equal(root.headers.get("location"), "https://splitsheetstudio.test/?q=1");
  } finally {
    await app.stop();
  }
});

test("app host is not redirected by the www canonicalization middleware", async () => {
  const app = await startApp({
    PUBLIC_BASE_URL: "https://app.splitsheetstudio.test",
    ROOT_DOMAIN: "splitsheetstudio.test",
    COOKIE_SECURE: "false"
  });
  try {
    const appResponse = await fetch(`${app.baseUrl}/login`, {
      headers: { "x-forwarded-host": "app.splitsheetstudio.test" },
      redirect: "manual"
    });
    assert.equal(appResponse.status, 200);
    assert.equal(appResponse.headers.get("location"), null);

    const wwwResponse = await fetch(`${app.baseUrl}/pricing?plan=creator`, {
      headers: { "x-forwarded-host": "www.splitsheetstudio.test" },
      redirect: "manual"
    });
    assert.equal(wwwResponse.status, 301);
    assert.equal(wwwResponse.headers.get("location"), "https://splitsheetstudio.test/pricing?plan=creator");
  } finally {
    await app.stop();
  }
});

test("robots.txt and sitemap.xml keep non-www canonical marketing URLs", async () => {
  const app = await startApp();
  try {
    const robots = await (await fetch(`${app.baseUrl}/robots.txt`, { headers: marketingHost })).text();
    assert.match(robots, /Sitemap: https:\/\/splitsheetstudio\.test\/sitemap\.xml/);
    assert.equal(robots.includes("www.splitsheetstudio.test"), false);

    const sitemap = await (await fetch(`${app.baseUrl}/sitemap.xml`, { headers: marketingHost })).text();
    assert.match(sitemap, /https:\/\/splitsheetstudio\.test\/free-split-sheet-template</);
    assert.match(sitemap, /https:\/\/splitsheetstudio\.test\/vst-split-sheet-plugin</);
    assert.match(sitemap, /https:\/\/splitsheetstudio\.test\/split-sheet-app-comparison</);
    assert.match(sitemap, /https:\/\/splitsheetstudio\.test\/remote-split-sheet-signing</);
    assert.equal(sitemap.includes("www.splitsheetstudio.test"), false);

    const home = await (await fetch(`${app.baseUrl}/`, { headers: marketingHost })).text();
    assert.match(home, /<link rel="canonical" href="https:\/\/splitsheetstudio\.com\/">/);
  } finally {
    await app.stop();
  }
});

test("free split sheet template landing page and PDF download are available", async () => {
  const app = await startApp();
  try {
    const page = await fetch(`${app.baseUrl}/free-split-sheet-template`, { headers: marketingHost });
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /<link rel="canonical" href="https:\/\/splitsheetstudio\.com\/free-split-sheet-template">/);
    assert.match(html, /property="og:url" content="https:\/\/splitsheetstudio\.com\/free-split-sheet-template"/);
    assert.match(html, /name="twitter:card" content="summary_large_image"/);
    assert.match(html, /href="\/free-split-sheet-template\.pdf"/);
    assert.match(html, /href="[^"]*\/signup"/);
    assert.match(html, /href="\/vst-split-sheet-plugin"/);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);

    const nodes = jsonLdNodes(html);
    assert.ok(nodes.some((node) => node["@type"] === "WebPage"));
    assert.ok(nodes.some((node) => node["@type"] === "DigitalDocument" && String(node.url).endsWith("/free-split-sheet-template.pdf")));
    assert.ok(nodes.some((node) => node["@type"] === "FAQPage"));
    assert.ok(nodes.some((node) => node["@type"] === "BreadcrumbList"));
    const text = visibleText(html);
    assert.match(text, /Free music/);
    assert.match(text, /IPI/);
    assert.match(text, /100%/);

    const pdf = await fetch(`${app.baseUrl}/free-split-sheet-template.pdf`, { headers: marketingHost });
    assert.equal(pdf.status, 200);
    assert.match(pdf.headers.get("content-type") || "", /application\/pdf/);
    assert.match(pdf.headers.get("content-disposition") || "", /split-sheet-studio-free-template\.pdf/);
    const bytes = Buffer.from(await pdf.arrayBuffer());
    assert.ok(bytes.length > 1000);
    assert.equal(bytes.subarray(0, 4).toString("utf8"), "%PDF");
    const pageCount = Number((bytes.toString("latin1").match(/\/Type\s*\/Pages[\s\S]*?\/Count\s+(\d+)/) || [])[1] || 0);
    assert.equal(pageCount, 2, `expected a 2-page printable template, got ${pageCount}`);

    const blog = await (await fetch(`${app.baseUrl}/blog/music-split-sheet-template`, { headers: marketingHost })).text();
    assert.match(blog, /href="\/free-split-sheet-template"/);
  } finally {
    await app.stop();
  }
});

test("VST and DAW split sheet landing page keeps accurate product claims", async () => {
  const app = await startApp();
  try {
    const response = await fetch(`${app.baseUrl}/vst-split-sheet-plugin`, { headers: marketingHost });
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /<link rel="canonical" href="https:\/\/splitsheetstudio\.com\/vst-split-sheet-plugin">/);
    assert.match(html, /property="og:title"/);
    assert.match(html, /name="twitter:card" content="summary_large_image"/);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);

    const text = visibleText(html);
    assert.match(text, /VST split sheet plugin/i);
    assert.match(text, /DAW/i);
    assert.match(text, /Windows VST3/);
    assert.match(text, /3 split sheets/);
    assert.match(text, /\$7/);
    assert.match(text, /\$70/);
    assert.match(text, /\$19/);
    assert.match(text, /\$190/);
    assert.match(text, /No Mac AU, Mac VST3, or Pro Tools AAX support/);
    assert.equal(/Mac AU plugin is available/i.test(text), false);
    assert.equal(/AAX support is included/i.test(text), false);

    assert.match(html, /href="\/pricing"/);
    assert.match(html, /href="\/free-split-sheet-template"/);
    assert.match(html, /href="[^"]*\/signup"/);
    assert.match(html, /href="\/plugin"/);

    const nodes = jsonLdNodes(html);
    assert.ok(nodes.some((node) => node["@type"] === "SoftwareApplication"));
    assert.ok(nodes.some((node) => node["@type"] === "FAQPage"));
    assert.ok(nodes.some((node) => node["@type"] === "BreadcrumbList"));
    assert.ok(nodes.some((node) => node["@type"] === "Organization"));
  } finally {
    await app.stop();
  }
});

test("split sheet app comparison landing page keeps SEO metadata, FAQ JSON-LD, and cross-links", async () => {
  const app = await startApp();
  try {
    const response = await fetch(`${app.baseUrl}/split-sheet-app-comparison`, { headers: marketingHost });
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /<link rel="canonical" href="https:\/\/splitsheetstudio\.com\/split-sheet-app-comparison">/);
    assert.match(html, /property="og:url" content="https:\/\/splitsheetstudio\.com\/split-sheet-app-comparison"/);
    assert.match(html, /name="twitter:card" content="summary_large_image"/);
    assert.equal(html.includes("www.splitsheetstudio.com"), false);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);

    const text = visibleText(html);
    assert.match(text, /Split sheet app/i);
    assert.match(text, /3 split sheets/);
    assert.match(text, /\$7/);
    assert.match(text, /\$70/);
    assert.match(text, /\$19/);
    assert.match(text, /\$190/);
    assert.match(text, /Windows VST3/);
    assert.match(text, /no Mac AU, Mac VST3, or Pro Tools AAX support/i);
    assert.equal(/Mac AU plugin is available/i.test(text), false);
    assert.equal(/AAX support is included/i.test(text), false);

    assert.match(html, /href="\/pricing"/);
    assert.match(html, /href="\/free-split-sheet-template"/);
    assert.match(html, /href="\/vst-split-sheet-plugin"/);
    assert.match(html, /href="\/remote-split-sheet-signing"/);
    assert.match(html, /href="[^"]*\/signup"/);
    assert.equal(html.includes("https://splitsheetstudio.com/plugin"), false);
    assert.equal(html.includes("https://www.splitsheetstudio.com"), false);

    const nodes = jsonLdNodes(html);
    assert.ok(nodes.some((node) => node["@type"] === "WebPage" && String(node.url).endsWith("/split-sheet-app-comparison")));
    assert.ok(nodes.some((node) => node["@type"] === "SoftwareApplication"));
    assert.ok(nodes.some((node) => node["@type"] === "FAQPage"));
    assert.ok(nodes.some((node) => node["@type"] === "BreadcrumbList"));
    assert.ok(nodes.some((node) => node["@type"] === "Organization"));
    const faq = nodes.find((node) => node["@type"] === "FAQPage");
    assert.ok(faq.mainEntity.length >= 7);
    for (const entity of faq.mainEntity) {
      assert.ok(text.includes(entity.name), `hidden question: ${entity.name}`);
      assert.ok(text.includes(entity.acceptedAnswer.text), `hidden answer: ${entity.name}`);
    }
  } finally {
    await app.stop();
  }
});

test("remote split sheet signing landing page keeps SEO metadata, FAQ JSON-LD, and cross-links", async () => {
  const app = await startApp();
  try {
    const response = await fetch(`${app.baseUrl}/remote-split-sheet-signing`, { headers: marketingHost });
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /<link rel="canonical" href="https:\/\/splitsheetstudio\.com\/remote-split-sheet-signing">/);
    assert.match(html, /property="og:url" content="https:\/\/splitsheetstudio\.com\/remote-split-sheet-signing"/);
    assert.match(html, /name="twitter:card" content="summary_large_image"/);
    assert.equal(html.includes("www.splitsheetstudio.com"), false);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);

    const text = visibleText(html);
    assert.match(text, /Remote music/i);
    assert.match(text, /sign split sheets online/i);
    assert.match(text, /3 split sheets/);
    assert.match(text, /\$7/);
    assert.match(text, /\$70/);
    assert.match(text, /\$19/);
    assert.match(text, /\$190/);
    assert.match(text, /Windows VST3/);
    assert.equal(/Mac AU plugin is available/i.test(text), false);
    assert.equal(/AAX support is included/i.test(text), false);

    assert.match(html, /href="\/pricing"/);
    assert.match(html, /href="\/free-split-sheet-template"/);
    assert.match(html, /href="\/vst-split-sheet-plugin"/);
    assert.match(html, /href="\/split-sheet-app-comparison"/);
    assert.match(html, /href="[^"]*\/signup"/);
    assert.equal(html.includes("https://splitsheetstudio.com/plugin"), false);
    assert.equal(html.includes("https://www.splitsheetstudio.com"), false);

    const nodes = jsonLdNodes(html);
    assert.ok(nodes.some((node) => node["@type"] === "WebPage" && String(node.url).endsWith("/remote-split-sheet-signing")));
    assert.ok(nodes.some((node) => node["@type"] === "SoftwareApplication"));
    assert.ok(nodes.some((node) => node["@type"] === "FAQPage"));
    assert.ok(nodes.some((node) => node["@type"] === "BreadcrumbList"));
    assert.ok(nodes.some((node) => node["@type"] === "Organization"));
    const faq = nodes.find((node) => node["@type"] === "FAQPage");
    assert.ok(faq.mainEntity.length >= 8);
    for (const entity of faq.mainEntity) {
      assert.ok(text.includes(entity.name), `hidden question: ${entity.name}`);
      assert.ok(text.includes(entity.acceptedAnswer.text), `hidden answer: ${entity.name}`);
    }

    const freeTemplate = await (await fetch(`${app.baseUrl}/free-split-sheet-template`, { headers: marketingHost })).text();
    assert.match(freeTemplate, /href="\/split-sheet-app-comparison"/);
    assert.match(freeTemplate, /href="\/remote-split-sheet-signing"/);

    const vstLanding = await (await fetch(`${app.baseUrl}/vst-split-sheet-plugin`, { headers: marketingHost })).text();
    assert.match(vstLanding, /href="\/split-sheet-app-comparison"/);
    assert.match(vstLanding, /href="\/remote-split-sheet-signing"/);
  } finally {
    await app.stop();
  }
});
