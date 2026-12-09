# Live vs repo comparison (Dec 9, 2026)

Compared:

- Live: `https://www.splitsheetstudio.com/blog/mlc-unclaimed-royalties-market-share-2027`
- Live: `https://www.splitsheetstudio.com/blog/interpolation-vs-sample-split-sheet`
- Repo: `content/blog-posts.js` on `main` (posts added in commit `eb91b3a` / PR #10)

## Body / editorial copy

Normalized article body text for both slugs was **identical** between the live HTML `blog-post-body` and the repo `bodyHtml` built from `createPost(...)`.

That includes:

- Titles
- Quick answers (`definition`)
- Session takeaways
- Section titles and section HTML
- FAQs
- Source lists

## Differences found

| Field | Live | Repo `main` | Draft decision |
| --- | --- | --- | --- |
| `datePublished` / visible publish date | `2026-12-09` | `publishedAt: "2026-12-04"` | **Use live.** Do not change the publish date. When these drafts are applied later, set/keep `2026-12-09`. |
| Page-level signup CTA count | More links outside the article body (nav/footer/template) | Fewer inside `bodyHtml` alone | Not an editorial difference; left alone. |

No other live-vs-repo editorial differences were found for these two posts.

## Context note

A Dec 9, 2026 production overlay shipped these posts without deploying all of `main` (About/Contact work on main remained unreleased). Body copy still matched the current repo source for these articles; only the publish date differed.
