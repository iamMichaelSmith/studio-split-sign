const assert = require("node:assert/strict");
const { test } = require("node:test");
const { getPostBySlug } = require("../content/blog-posts");

const posts = [
  {
    slug: "music-split-sheet-template",
    keyword: "split sheet template",
    also: ["music split sheet template", "song split sheet template", "songwriter split sheet template", "split sheet generator", "split sheet agreement", "producer split sheet", "song split sheet"]
  },
  {
    slug: "how-to-make-a-songwriter-split-sheet",
    keyword: "songwriter split sheet",
    also: ["music split sheet", "song split sheet", "split sheet software", "split sheet maker"]
  }
];

function prose(post) {
  return [
    post.title,
    post.seoTitle,
    post.metaDescription,
    post.excerpt,
    post.definition,
    post.takeaway,
    post.scopeNote,
    ...post.sections.flatMap((section) => [section.title, section.html]),
    ...post.faqs.flatMap((faq) => [faq.question, faq.answer])
  ].join("\n").replace(/<[^>]+>/g, " ");
}

test("template and songwriter posts keep distinct targets, clean copy, and article schema", () => {
  for (const expected of posts) {
    const post = getPostBySlug(expected.slug);
    assert.ok(post, expected.slug);
    assert.equal(post.primaryKeyword, expected.keyword);
    assert.ok(post.seoTitle.length >= 50 && post.seoTitle.length <= 60, `${expected.slug} seo title ${post.seoTitle.length}`);
    assert.ok(post.metaDescription.length >= 140 && post.metaDescription.length <= 160, `${expected.slug} meta ${post.metaDescription.length}`);
    assert.equal((post.title.match(/<h1/g) || []).length, 0);
    assert.doesNotMatch(post.title, /[:|()\u2013\u2014-]/, `${expected.slug} title punctuation`);
    const copy = prose(post);
    assert.doesNotMatch(copy, /[\u2013\u2014]/, `${expected.slug} dash`);
    assert.doesNotMatch(copy, / - /, `${expected.slug} hyphen used as a dash`);
    assert.ok(post.wordCount >= 1200, `${expected.slug} word count ${post.wordCount}`);
    for (const phrase of [expected.keyword, ...expected.also]) {
      assert.ok(copy.toLowerCase().includes(phrase), `${expected.slug} missing ${phrase}`);
    }
    assert.ok(post.faqs.length >= 4);
    const types = post.structuredData["@graph"].map((node) => node["@type"]);
    assert.deepEqual(types, ["BlogPosting", "BreadcrumbList", "FAQPage"]);
    const article = post.structuredData["@graph"][0];
    assert.equal(article.headline, post.title);
    assert.equal(article.mainEntityOfPage, `https://splitsheetstudio.com/blog/${expected.slug}`);
    assert.equal(article.datePublished, "2026-12-07");
    const crumbs = post.structuredData["@graph"][1].itemListElement;
    assert.deepEqual(crumbs.map((crumb) => crumb.position), [1, 2, 3]);
    assert.equal(crumbs[0].name, "Home");
    assert.equal(crumbs[0].item, "https://splitsheetstudio.com/");
    assert.equal(crumbs[2].item, `https://splitsheetstudio.com/blog/${expected.slug}`);
    const faq = post.structuredData["@graph"][2];
    assert.equal(faq.mainEntity.length, post.faqs.length);
    faq.mainEntity.forEach((entity, index) => {
      assert.equal(entity["@type"], "Question");
      assert.equal(entity.name, post.faqs[index].question);
      assert.equal(entity.acceptedAnswer["@type"], "Answer");
      assert.equal(entity.acceptedAnswer.text, post.faqs[index].answer);
    });
    assert.equal((post.bodyHtml.match(/https:\/\/app\.splitsheetstudio\.com\/signup/g) || []).length, 2);
    assert.equal(post.cta.href, "https://app.splitsheetstudio.com/signup");
    console.log(`${expected.slug}: ${post.wordCount} words, seo ${post.seoTitle.length}, meta ${post.metaDescription.length}`);
  }
});
