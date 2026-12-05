const assert = require('node:assert/strict');
const { test } = require('node:test');
const { getPostBySlug } = require('../content/blog-posts');
const { startApp } = require('./helpers/isolated-app.cjs');

const slugs = [
  'mlc-unclaimed-royalties-market-share-2027',
  'interpolation-vs-sample-split-sheet',
  'how-much-does-spotify-pay-per-stream-2027'
];

test('Split Sheet launch posts keep SEO metadata, safe links, and a CSP-safe calculator', async () => {
  const app = await startApp();
  try {
    for (const slug of slugs) {
      const post = getPostBySlug(slug);
      assert.ok(post, slug);
      assert.ok(post.seoTitle.length >= 50 && post.seoTitle.length <= 60, `${slug}: SEO title length ${post.seoTitle.length}`);
      assert.ok(post.metaDescription.length >= 140 && post.metaDescription.length <= 160, `${slug}: meta length ${post.metaDescription.length}`);
      assert.doesNotMatch(post.title, /[:|()\u2013\u2014-]/, `${slug}: title punctuation`);
      const response = await fetch(`${app.baseUrl}/blog/${slug}`);
      assert.equal(response.status, 200, slug);
      const html = await response.text();
      assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `${slug}: one H1`);
      assert.ok(html.includes(`<title>${post.seoTitle}</title>`), `${slug}: title tag`);
      assert.ok(!html.includes('as.me'), `${slug}: no as.me links`);
      assert.ok(!/photo shoot|video shoot|creative room/i.test(html), `${slug}: no shoot marketing`);
      assert.ok((html.match(/https:\/\/app\.splitsheetstudio\.com\/signup/g) || []).length >= 3, `${slug}: free plan CTAs`);
      const csp = response.headers.get('content-security-policy');
      assert.match(csp, /script-src 'self' 'nonce-[^']+'/);
      // The only script tags in the article body may be external files from this origin.
      const bodyHtml = html.split('<div class="blog-post-body">')[1].split('</article>')[0];
      for (const tag of bodyHtml.match(/<script\b[^>]*>/g) || []) {
        assert.match(tag, /\ssrc="\/assets\/[^"]+\.js"/, `${slug}: only /assets scripts allowed in the body`);
      }
      assert.ok(!/\son[a-z]+=/i.test(bodyHtml.replace(/<[^>]*\bhref="[^"]*"[^>]*>/g, '')), `${slug}: no inline event handlers`);
    }

    const spotify = await (await fetch(`${app.baseUrl}/blog/how-much-does-spotify-pay-per-stream-2027`)).text();
    assert.ok(spotify.includes('<script src="/assets/streamshare-split-calculator.js" defer></script>'));
    assert.ok(spotify.includes('<div id="calc-controls" hidden>'), 'controls stay hidden without JavaScript');
    assert.ok(spotify.includes('id="calc-output"') && spotify.includes('if the calculator does not load'), 'no-JS fallback table present');
    const asset = await fetch(`${app.baseUrl}/assets/streamshare-split-calculator.js`);
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get('content-type'), /javascript/);
    const source = await asset.text();
    assert.ok(!/innerHTML|eval\(|document\.write|new Function/.test(source), 'calculator must not use unsafe DOM or code injection APIs');
    console.log('Verified 3 Split Sheet launch posts and the calculator asset.');
  } finally {
    await app.stop();
  }
});
