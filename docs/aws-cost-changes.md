# AWS cost changes (manual)

This repo now supports turning Redis off and serving plugin installers from S3 via short-lived presigned URLs. Cloud Agents cannot change live AWS resources. Mike (or whoever deploys) should apply the steps below after merging and redeploying the app image.

## 1. Make Redis optional / remove ElastiCache

### App / task definition
1. Redeploy the app build that allows `SESSION_STORE=memory`.
2. In the ECS task definition (staging and production), set:
   - `SESSION_STORE=memory`
   - Remove or leave blank the `REDIS_URL` secret injection (optional once memory mode is set).
3. If you keep more than one ECS task, enable ALB target-group stickiness (cookie, e.g. 8 hours) so browser sessions stay on one task. Prefer a single Fargate task while traffic is low.
4. Confirm `/ready` and `/api/ready` report `checks.sessionStore: true` without Redis.

### Delete the ElastiCache cluster
Current bootstrap naming from `deploy/aws/provision-datastores.ps1`:
- Cluster id pattern: `splitsheetstudio-<env>-redis` (e.g. `splitsheetstudio-staging-redis`)
- Node type today: `cache.t4g.micro`

Suggested AWS CLI (adjust region/env):

```bash
aws elasticache delete-cache-cluster \
  --region us-east-1 \
  --cache-cluster-id splitsheetstudio-staging-redis
```

Also remove unused Redis security groups / cache subnet groups when nothing else needs them.

### Expected savings
- `cache.t4g.micro` ElastiCache is typically about **$11–$15 / month** per cluster in `us-east-1` (on-demand), plus negligible backup/network.
- If both staging and production each have a micro node, expect roughly **$22–$30 / month** saved after both clusters are deleted.
- Tradeoff: memory sessions do not share across tasks; stickiness or a single task is required until Redis (or another shared store) returns.

## 2. Move installer downloads fully onto S3 (app only redirects)

The app already entitlement-checks `/downloads/plugin/latest` (and Mac). After this change it **presigns** an S3 GET and redirects instead of streaming the installer through Fargate.

### Bucket / objects
1. Upload installers to the downloads prefix on the existing artifacts bucket (or a dedicated downloads bucket), e.g.:
   - `downloads/SplitSheetStudio-Setup-<version>.exe`
   - `downloads/SplitSheetStudio-<version>-macOS.pkg` (when Mac ships)
2. Keep the bucket **private**. Do not make the installer objects world-readable.
3. Grant the ECS task role `s3:GetObject` on that prefix (already required if PDFs share the bucket).

### Env vars
Set on the task definition / secrets as needed:

| Variable | Purpose |
| --- | --- |
| `PLUGIN_DOWNLOAD_BUCKET` | Bucket with the Windows installer (defaults to `S3_BUCKET`) |
| `PLUGIN_DOWNLOAD_KEY` | Object key for the Windows installer |
| `PLUGIN_DOWNLOAD_URL` | Optional permanent/CloudFront URL override (skips presign) |
| `PLUGIN_DOWNLOAD_PRESIGN_SECONDS` | Presign TTL (default `300`) |
| `MAC_PLUGIN_DOWNLOAD_*` | Same pattern for macOS when enabled |

Remove any local `PLUGIN_DOWNLOAD_PATH` mounting on the container once S3 is the source of truth.

### Optional CloudFront
1. Create a CloudFront distribution with an S3 origin (OAC/OAI) for the downloads prefix, or a signed-URL capable behavior.
2. Set `PLUGIN_DOWNLOAD_URL` to the CloudFront URL if you want CDN caching of public/paid delivery outside presign, **or** keep app-issued S3 presigned URLs (simplest; no CloudFront required).
3. Expected savings vs app streaming: lower Fargate CPU/network egress during downloads; CloudFront can further cut S3 egress for repeat downloads. For current traffic this is usually a few dollars a month unless installers are large and frequently fetched.

## 3. Deploy order
1. Merge/redeploy app with memory-session + presigned download support.
2. Confirm plugin download for a paid test account redirects to `https://<bucket>.s3...` or CloudFront and still enforces entitlement.
3. Flip `SESSION_STORE=memory`, enable stickiness if needed, verify login/signup.
4. Delete ElastiCache only after readiness checks pass without Redis.

## 4. What not to change yet
- RDS Postgres stays required.
- SES stays required for verification and signing mail.
- Do not open the installer bucket publicly.
