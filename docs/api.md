# API Foundation

This repository now includes a JSON API layer for split-sheet workflows and plugin integration.

## Current purpose
- provide a plugin-safe transport layer separate from the EJS UI
- reuse the existing split-sheet business rules
- support authenticated web and future `VST3` clients
- support local SQLite now and PostgreSQL later behind the same route contract

## Current endpoints
- `GET /api/health`
- `GET /api/ready`
- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/refresh`
- `POST /api/auth/logout`
- `GET /api/me`
- `GET /api/account/usage`
- `GET /api/account/branding`
- `POST /api/account/branding/logo`
- `DELETE /api/account/branding/logo`
- `GET /api/collaborators`
- `GET /api/collaborators/last-crew`
- `GET|POST /api/split-presets/:preset`
- `GET /api/split-sheets`
- `GET /api/split-sheets/:id`
- `GET /api/split-sheets/:id/qr`
- `POST /api/split-sheets/drafts`
- `PUT /api/split-sheets/:id/draft`
- `POST /api/split-sheets/validate`
- `POST /api/split-sheets`
- `GET /api/split-sheets/:id/status`
- `POST /api/split-sheets/:id/signers/:index/resend`

Public web surfaces:
- `GET /split-sheet/qr/:id/:token` — studio Scan-to-Sign picker
- `POST /split-sheet/qr/:id/:token` — mobile QR signature submit
- `GET /verify/split-sheet/:id` — public verification page (no private emails)

## Current status
The backend now supports:
- SQLite-backed local development
- PostgreSQL-compatible persistence adapters
- authenticated account ownership
- draft and finalized split-sheet flows

What is ready:
- shared split-sheet validation between web and API requests
- token-based auth with user registration, login, refresh, logout, and current-user lookup
- split-sheet list, detail, draft, finalize, and status endpoints
- SQLite-backed local persistence
- PostgreSQL adapter support behind the same service contract
- legacy JSON import into the current database-backed model

Remote signing now includes expiring links, explicit signer consent, resend support, delivery state, final locking, and completion only after every contributor signs.

## Draft flow
Drafts are stored as split sheets with `status: "draft"`.

Recommended plugin flow:
1. `POST /api/auth/login`
2. `POST /api/split-sheets/drafts`
3. `PUT /api/split-sheets/:id/draft` as the user edits
4. `GET /api/split-sheets` for dashboard/state restore
5. `POST /api/split-sheets` with `draftId` to finalize and send

## Request shape for `POST /api/split-sheets`
```json
{
  "draftId": "optional-draft-id",
  "songTitle": "Example Song",
  "rightsScope": "composition",
  "date": "2026-07-01",
  "allPartiesAgree": true,
  "collectSignaturesByInvite": true,
  "contributors": [
    {
      "legalName": "Writer One",
      "role": "Writer",
      "email": "writer1@example.com",
      "writerShare": 50,
      "publisherShare": 50
    },
    {
      "legalName": "Writer Two",
      "role": "Producer",
      "email": "writer2@example.com",
      "writerShare": 50,
      "publisherShare": 50
    }
  ]
}
```

## Next API priorities
1. team roles and shared studio access
2. richer dashboard/catalog endpoints
3. delivery-provider webhook reconciliation
4. structured activity export for external rights systems
