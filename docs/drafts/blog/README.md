# Blog draft improvements (not published)

**Status:** Draft only. Do not deploy. Do not merge into a release path that publishes `content/blog-posts.js` unless these edits are intentionally applied later.

These files are **outside** the published content loader. `server.js` reads posts from `content/blog-posts.js` only. Nothing under `docs/drafts/` is served on the live site.

## Posts

| Live slug | Draft file |
| --- | --- |
| `mlc-unclaimed-royalties-market-share-2027` | `mlc-unclaimed-royalties-market-share-2027.draft.md` |
| `interpolation-vs-sample-split-sheet` | `interpolation-vs-sample-split-sheet.draft.md` |

## Scope of this draft pass

- One stronger shareable hook per post
- Tighter answer-first / Quick answer passages (and section lead sentences)
- No URL/slug changes
- No publish-date changes
- No invented stats, quotes, reviews, credits, or legal claims
- Titles and remaining body left intact except the listed edits

## Source of truth for this pass

Live posts at splitsheetstudio.com (read Dec 9, 2026) were compared with `content/blog-posts.js` on `main`. Editorial body text matched. See `LIVE-VS-REPO.md`.

## Applying later (manual)

1. Copy the revised `definition`, `takeaway`, and section lead paragraphs into `content/blog-posts.js`.
2. Keep the live publish date (`2026-12-09`) when reconciling with production; do not silently revert it to the older repo date.
3. Run blog tests, review, then deploy only after explicit approval.
