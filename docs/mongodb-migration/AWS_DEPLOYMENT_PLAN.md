# AWS Deployment Plan

Status: draft. No deploy, env overwrite, PM2 reload, or DNS change is authorized.

## Read-only EC2 audit (`ripskis-production-backend`)

Audit method: AWS SSM `AWS-RunShellScript` on `i-048289e22182b423a`. No process restart, no file writes, no secret values printed.

| Item | Finding |
|---|---|
| Region | `us-east-2` |
| State | running |
| Public IP | `18.116.186.37` |
| OS | Ubuntu 24.04 |
| App directory | `/home/ubuntu/cos-backend` |
| Git branch | `main` tracking `origin/main` |
| Deployed SHA | `f8b7800b958a7069cb8c8d26e78403bece8cd8e4` |
| `origin/main` | `f8b7800b958a7069cb8c8d26e78403bece8cd8e4` (match) |
| Node.js | `v22.23.3` via nvm (`/home/ubuntu/.nvm/versions/node/v22.23.3/bin/node`) |
| npm | `10.9.9` |
| PM2 process | `ripskis-backend` **online** |
| PM2 script | `/home/ubuntu/cos-backend/dist/server.js` |
| PM2 interpreter | `node` |
| PM2 restarts | `1836` historical `restart_time`; current process online, `unstable_restarts=0`, RSS ~114 MiB |
| PM2 ecosystem | `ecosystem.config.cjs`: name `ripskis-backend`, `cwd` `/home/ubuntu/cos-backend`, `PORT=5000`, `NODE_ENV=production` |
| Nginx site | `/etc/nginx/sites-enabled/ripskis-api` |
| Nginx server_name | `api.ripskis.com` |
| Nginx proxy | `http://127.0.0.1:5000`, HTTP/1.1, forwarded host/IP/proto, 60s timeouts |
| TLS | Certbot certificates for `api.ripskis.com` |
| Disk `/` | 8.7G total, 7.1G used, 1.6G avail, **83%** |
| RAM | 909 Mi total, ~471 Mi available |
| Swap | 2.0 Gi |
| Ubuntu crontab | none |
| Root crontab | none |
| `/etc/cron.d` | `certbot`, `e2scrub_all`, `sysstat` |
| Pledge month cron | **not present**. Keep manual (`npm run pledge-month`) until a schedule is explicitly approved. |

### `.env` variable names only

`PORT`, `NODE_ENV`, `DATABASE_URL`, `STORAGE_PROVIDER`, `AWS_REGION`, `AWS_S3_BUCKET`, `JWT_SECRET`, `MEDIA_BASE_URL`, `MEDIA_CDN_BASE_URL`, `RESEND_API_KEY`, `EMAIL_FROM`, `FRONTEND_URL`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_TOKEN_TTL_SECONDS`, `POTCASTS_EGRESS_ROLE_ARN`, `DATING_JWT_SECRET`

`MONGODB_URI` and `MONGODB_DB_NAME` are not present yet. Do not add them until cutover approval.

## Target MongoDB

| Item | Value |
|---|---|
| Atlas project | `Ripskis` |
| Staging cluster | `Cluster0` (M0, currently `AP_SOUTH_1`). Rename to `ripskis-staging` is unsupported. Keep `Cluster0`. Do not delete or recreate it. |
| Production cluster name | `ripskis-production` |
| **Production region** | **`us-east-2` (Ohio)** — match EC2 and avoid cross-region latency with the current M0 `AP_SOUTH_1` staging cluster |
| Staging DB | `ripskis_staging` |
| Production DB | `ripskis_production` (not created) |
| Env names | `MONGODB_URI`, `MONGODB_DB_NAME` |

Keep existing `DATABASE_URL` until cutover approval. Preserve S3, LiveKit, JWT, PM2 process name `ripskis-backend`, and Nginx `api.ripskis.com`.

M0 `Cluster0` remains staging-only. Do not place production on M0. Do not use `DevDudes` or `NetQwix`.

## Network

Atlas allowlist now:

1. Local auto-setup `/32`
2. EC2 `18.116.186.37/32` (`ripskis-production-backend`)

`0.0.0.0/0` is not allowed.

## Staging schema status

- Database `ripskis_staging` exists on `Ripskis` / `Cluster0`
- 75 collections created
- 129 non-unique `idx_*` indexes created
- Unique, partial unique, and collation indexes are **not** created: Atlas MCP `create-index` cannot set `unique`, `partialFilterExpression`, or collation. A later driver script with `MONGODB_URI` is required. Do not treat current `uidx_*` names as applied.

## Pre-cutover host risks

These are documented only. No cleanup, logrotate install, or PM2 change was made.

1. **PM2 restarts (`1836`)**: current process is online and not in an unstable restart loop. Kernel logs show OOM kills on 20 Nov 2026 during `npm ci` / `node` on this 909 MiB host. Investigate remaining historical restarts before cutover. Do not treat RAM pressure as the only cause.
2. **Join-window errors**: PM2 error log is dominated by caught POTCasts join-window Prisma connection failures to Neon. Those errors are logged every 30s and inflate logs; they are not an uncaught crash by themselves.
3. **Disk 83%**: `/home/ubuntu` is about 1.7G (`/.pm2` ~196M, app ~312M, `.npm` ~501M). Plan log rotation and cache cleanup before cutover. `pm2-logrotate` is not installed.
4. **`pledge-month`**: no crontab entry. Remain manual unless a post-migration schedule is approved.

## Cutover

Not authorized. Neon remains the live database.
