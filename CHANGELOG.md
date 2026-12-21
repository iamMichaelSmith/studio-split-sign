# Changelog

## Unreleased

### Workflow upgrades
- Studio QR **Scan to Sign** for pending invite sheets (web success page + VST dialog + mobile claim/join flow)
- Auto-saved collaborator roster with `stageName`, API list/search, roster UI search/filter, and **Copy Last Session's Crew**
- Split presets: Split Evenly, 50% Producer / Split Rest, Auto-Balance to 100% (web + VST)
- Studio-tier custom PDF logos (PNG/JPG/SVG); public verification page at `/verify/split-sheet/:id` with SHA-256 hash and verification QR on every signed PDF


## 2026-03-04
- Added signer invite-link workflow with tokenized signing routes
- Added final locked split packet generation with checksum audit block
- Added signer viewed/signed tracking and admin reminder action
- Added health/readiness endpoints and login throttling
- Added smoke tests and CI workflow
- Added architecture/deployment/ops/security docs
