# Analytics (GA4)

Property: Split Sheet Studio, web stream `https://splitsheetstudio.com`, measurement ID `G-CZ4VX4CDFS`.
This is a separate property from the blakmarigold.com studio site. Do not reuse that site's ID.

## How it loads
- `views/partials/analytics.ejs` renders only when `GA_MEASUREMENT_ID` is set and the request host does not start with `staging.`.
- The tag uses the per-request CSP nonce. It is included on every public, auth, account, split-sheet, checkout and signer template. Admin templates do not load it.
- `page_view` is sent manually with a sanitized URL: signer tokens, download tokens, reset and verification tokens, and non-allowlisted query params are removed.
- The ID is a public client ID, so it lives in the ECS task definition `environment` block, not Secrets Manager.

## Events
| Event | Source | Params |
|---|---|---|
| `sign_up` | server, after email signup or first Google sign-in | `method` |
| `split_sheet_sent` | server, after a split sheet is saved and sent | `plan`, `contributor_count`, `rights_scope`, `collect_by_invite` |
| `plugin_download` | server, after the paid-plan check passes on the installer routes | `platform`, `plan` |
| `begin_checkout` | client, on submit of the account Plans form | `plan`, `interval`, `value`, `currency`, `items` |
| `purchase` | server-verified Stripe session on `/checkout/success` and `/account?billing=success` | `transaction_id`, `value`, `currency`, `plan`, `interval`, `items` |
| `contact` | client, on mailto and `/contact` link clicks | `contact_type` |

Server events are queued on the session and emitted by the next HTML page that renders the partial. `purchase` is de-duplicated per `transaction_id` in `sessionStorage`.

## Deploy
Set `GA_MEASUREMENT_ID=G-CZ4VX4CDFS` on the ECS service (already added to both task definition files in this repo), register the task definition and update the service with the usual `deploy/aws` scripts.
