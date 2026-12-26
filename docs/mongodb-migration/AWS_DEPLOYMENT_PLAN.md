# AWS Deployment Plan

Status: Phase 10 live cutover complete on `ripskis_staging`. `main` remains untouched.

Decision locked: launch fresh on MongoDB now. Do not wait for the 2027-01-01 Neon quota reset. Legacy Neon import is optional later.

## Read-only EC2 audit (`ripskis-production-backend`)

Last audit method: AWS SSM `AWS-RunShellScript` on `i-048289e22182b423a`. No process restart, no file writes, no secret values printed.

| Item | Finding |
|---|---|
| Region | `us-east-2` |
| State | running |
| Public IP | `18.116.186.37` |
| Instance | `i-048289e22182b423a` |
| OS | Ubuntu 24.04 |
| App directory | `/home/ubuntu/cos-backend` |
| Git branch | detached `6a12113` after cutover; rollback SHA remains `f8b7800` |
| Deployed SHA | `6a121138487fac82538b2735416d43904bef8079` |
| Previous SHA | `f8b7800b958a7069cb8c8d26e78403bece8cd8e4` |
| Node.js | `v22.23.3` via nvm (`/home/ubuntu/.nvm/versions/node/v22.23.3/bin/node`) |
| npm | `10.9.9` |
| PM2 process | `ripskis-backend` **online** |
| PM2 script | `/home/ubuntu/cos-backend/dist/server.js` |
| Disk `/` | After cleanup: 8.7G total, 6.3G used, 2.5G avail, **72%**. Pre-cutover was 83%. |
| RAM | 909 Mi total |
| Swap | 2.0 Gi present at last audit; re-check before install |
| Historical OOM | Kernel OOM during `npm ci` / `node` on 20 Nov 2026 |

### `.env` variable names only

Currently present on EC2:

`PORT`, `NODE_ENV`, `DATABASE_URL`, `STORAGE_PROVIDER`, `AWS_REGION`, `AWS_S3_BUCKET`, `JWT_SECRET`, `MEDIA_BASE_URL`, `MEDIA_CDN_BASE_URL`, `RESEND_API_KEY`, `EMAIL_FROM`, `FRONTEND_URL`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_TOKEN_TTL_SECONDS`, `POTCASTS_EGRESS_ROLE_ARN`, `DATING_JWT_SECRET`, `MONGODB_URI`, `MONGODB_DB_NAME`

`MONGODB_URI` and `MONGODB_DB_NAME=ripskis_staging` were added at cutover. `DATABASE_URL` was left in place for rollback. S3, LiveKit, Resend, and JWT keys were not edited. Values are never printed.

## Phase 10 pre-cutover findings (2026-12-26)

Atlas project `Ripskis` only. `DevDudes` and `NetQwix` were not used.

| Check | Result |
|---|---|
| Branch | `chore/postgres-to-mongodb` at `6a12113` |
| Clusters in `Ripskis` | `Cluster0` only (M0, `AP_SOUTH_1`). `ripskis-production` cluster does not exist. |
| Databases | `ripskis_staging` exists. `ripskis_production` does **not** exist. |
| `ripskis_staging` collections | 75 mapped collections present, plus runtime helper `submission_locks` |
| Unique / partial / collation index names | 85/85 names present on `ripskis_staging` (`80` `uidx_*`, `5` `idxcoll_*`) |
| Unique / partial / collation flags | Last driver `listIndexes()` verification recorded 80 unique, 31 partial, 5 collation. Re-run from an allowlisted host before cutover. Current workstation IP is not on the Atlas allowlist. |
| Counter singleton | `ripskis_counter` exists and is empty. First counter read auto-creates `_id: "singleton"` via `createIfMissing`. |
| Staging data | `users`, `contests`, `submissions`, `categories`, `dating_accounts`, `audit_logs` are empty. `submission_locks` still has 6 leftover documents. |
| Runtime `PrismaClient` | None in `src/`. `src/config/database.ts` is gone. Boot registers `mongodbPlugin`. `/api/v1/health` pings MongoDB. |
| Remaining Prisma package use | `@prisma/client` is still imported for enums/types. `postinstall` still runs `prisma generate`. That does not open PostgreSQL. |
| Admin bootstrap | Ported to MongoDB. Roles remain Prisma `ADMIN` and `CREATOR` only. No `SUPER_ADMIN`. |

Launch target choice, required before any EC2 change:

1. **Temporary reuse of `ripskis_staging` on `Cluster0`**. Schema is already present. This is the only ready database today. Tradeoffs: M0, `AP_SOUTH_1` vs EC2 `us-east-2`, and earlier docs said production should not live on M0.
2. **Create `ripskis_production`**. Not ready. Needs a production cluster in `us-east-2`, 75 collections, non-unique indexes, then `01_create_indexes.ts`.

## Target MongoDB

| Item | Value |
|---|---|
| Atlas project | `Ripskis` |
| Ready cluster | `Cluster0` (M0, `AP_SOUTH_1`) |
| Production cluster target | `ripskis-production` in `us-east-2` — **not created** |
| Ready DB | `ripskis_staging` |
| Production DB | `ripskis_production` — **not created** |
| Env names | `MONGODB_URI`, `MONGODB_DB_NAME` |

Do not use `DevDudes` or `NetQwix`. Do not open `0.0.0.0/0`.

Atlas allowlist now:

1. EC2 `18.116.186.37/32`
2. Previous local auto-setup `/32`

## Live cutover metrics (2026-12-26)

Approved launch DB: `ripskis_staging` on `Ripskis` / `Cluster0`. Deployed SHA: `6a12113`. `main` was not pushed.

| Check | Result |
|---|---|
| Disk after cleanup | 72% used, 2.5G avail |
| Swap | 2.0 GiB already present |
| `pm2-logrotate` | Installed: max 10M, retain 7, compress on |
| `submission_locks` leftover docs | Deleted 6; `users` / `contests` / `submissions` stayed 0 at cutover |
| EC2 Mongo verify | ping ok, replica set `atlas-huvxjm-shard-0`, transactions ok, 76 collections |
| Index flags | 85/85 present; 80 unique, 31 partial, 5 collation; 0 mismatches |
| Build | `npm ci` succeeded. `tsc` OOMed at `--max-old-space-size=384`. Compile succeeded at **768**. |
| PM2 | `ripskis-backend` online, ~138 MiB, unstable restarts 0 |
| Health | `https://api.ripskis.com/api/v1/health` HTTP 200, `database: up` |

Use `--max-old-space-size=768` for future EC2 compiles on this host.

## RAM-safe EC2 procedure

Use `ubuntu` on `ripskis-production-backend`. Source nvm in every shell:

```bash
export NVM_DIR="$HOME/.nvm"
. "$NVM_DIR/nvm.sh"
nvm use 22
cd /home/ubuntu/cos-backend
```

Do not run `npm test`, frontend builds, or a second Node process during install. Historical OOM happened in `npm ci` on this 909 MiB host.

### 1. Read-only host check

```bash
df -h /
free -h
swapon --show
du -sh /home/ubuntu/.pm2 /home/ubuntu/.npm /home/ubuntu/cos-backend /var/log
pm2 status ripskis-backend
git -C /home/ubuntu/cos-backend rev-parse HEAD
```

Need at least ~1.5G free before `npm ci`. If swap is missing, add temporary swap before install.

### 2. Safe disk cleanup

These commands do not delete app code, `.env`, S3 config, or Nginx/TLS files.

```bash
pm2 flush
sudo journalctl --vacuum-size=50M
sudo apt-get clean
npm cache clean --force
rm -rf /home/ubuntu/.npm/_cacache
find /home/ubuntu/.pm2/logs -type f -name '*.log' -size +20M -print
df -h /
```

Do not delete `/home/ubuntu/cos-backend/.env`. Do not `rm -rf node_modules` until the new install is ready to start, unless disk is still too tight; if you must, the API stays on the current process until reload.

### 3. Install `pm2-logrotate`

```bash
pm2 install pm2-logrotate
pm2 set pm2-logrotate:max_size 10M
pm2 set pm2-logrotate:retain 7
pm2 set pm2-logrotate:compress true
pm2 set pm2-logrotate:rotateInterval '0 0 * * *'
pm2 conf pm2-logrotate
```

### 4. Temporary swap if needed

Skip if `swapon --show` already shows ~2G.

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
swapon --show
free -h
```

Remove later only after the API is stable:

```bash
sudo swapoff /swapfile
sudo rm -f /swapfile
```

### 5. Prefer local/CI build over heavy EC2 compile

`tsc` and `npm ci` are the RAM risk. Preferred order:

1. Build on a larger machine or CI: `npm ci && npm run build`
2. Copy only `dist/` to EC2
3. On EC2 install production modules with swap and a small heap

If CI/local Linux artifacts are unavailable, build on EC2 with the constrained commands in step 7. Do not copy Windows `node_modules` to Ubuntu.

Local/CI artifact path, after approval:

```bash
# on the build machine, from cos-backend at 6a12113
npm ci
npm run build
tar -czf /tmp/ripskis-backend-dist-6a12113.tgz dist package.json package-lock.json ecosystem.config.cjs
```

Copy the tarball with SSM or scp. On EC2 extract `dist/` only after the git checkout in step 6.

### 6. Fetch candidate code

This checks out the migration branch on the host. It does not push `main`.

```bash
cd /home/ubuntu/cos-backend
git fetch origin
git rev-parse HEAD
git checkout --detach 6a12113
git rev-parse HEAD
```

Expected: `6a12113`.

If approval later includes merging to `main`, do that as a separate git step. Do not mix it into this host checkout.

### 7. Add Mongo env names only

Edit `/home/ubuntu/cos-backend/.env` with a file editor. Add these two keys. Do not print the file. Do not change S3, LiveKit, Resend, JWT, or `DATING_JWT_SECRET`.

```bash
# names only; paste values in the editor, never echo them
grep -E '^(MONGODB_URI|MONGODB_DB_NAME)=' /home/ubuntu/cos-backend/.env | cut -d= -f1
```

Set:

- `MONGODB_URI` = Atlas URI for `Ripskis` / `Cluster0`
- `MONGODB_DB_NAME` = `ripskis_staging` if temporarily reusing staging

Leave `DATABASE_URL` unchanged for rollback.

Confirm names only:

```bash
awk -F= '/^[A-Z0-9_]+=/{print $1}' /home/ubuntu/cos-backend/.env
```

### 8. RAM-safe install and build on EC2

`postinstall` still runs `prisma generate`, so install **with** devDependencies long enough to generate and compile. Then prune.

```bash
cd /home/ubuntu/cos-backend
export NODE_OPTIONS='--max-old-space-size=768'
npm ci --no-audit --no-fund
npm run build
npm prune --omit=dev
unset NODE_OPTIONS
test -f dist/server.js
```

If `npm ci` is killed, stop and restore with the rollback commands. Do not retry in a loop.

If `dist/` was copied from CI, skip `npm run build` and still run `npm ci` so Linux native modules match the host.

### 9. Optional schema re-verify from EC2

EC2 is already allowlisted. This prints status only.

```bash
cd /home/ubuntu/cos-backend
npx tsx scripts/mongodb-migration/00_verify_connection.ts
npx tsx scripts/mongodb-migration/01_create_indexes.ts --dry-run
```

`--dry-run` must not create indexes. If any of the 85 indexes is missing, stop and ask before running the script without `--dry-run`.

### 10. Reload and smoke test

```bash
cd /home/ubuntu/cos-backend
pm2 reload ripskis-backend --update-env
pm2 status ripskis-backend
curl -sS -o /tmp/ripskis-health.json -w '%{http_code}\n' http://127.0.0.1:5000/api/v1/health
curl -sS https://api.ripskis.com/api/v1/health
```

Expect HTTP 200 and `"database":"up"`. Then smoke signup/login against the live API. Do not print tokens.

First public counter read should create `ripskis_counter._id = "singleton"` if it is still missing.

### 11. Rollback to `f8b7800`

Use this if health, signup, or login fails.

```bash
export NVM_DIR="$HOME/.nvm"
. "$NVM_DIR/nvm.sh"
nvm use 22
cd /home/ubuntu/cos-backend
git fetch origin
git checkout --detach f8b7800
export NODE_OPTIONS='--max-old-space-size=768'
npm ci --no-audit --no-fund
npm run build
unset NODE_OPTIONS
pm2 reload ripskis-backend --update-env
curl -sS -o /tmp/ripskis-health.json -w '%{http_code}\n' http://127.0.0.1:5000/api/v1/health
```

Leave `DATABASE_URL` in `.env`. The rollback SHA still uses Neon. Mongo keys can stay; `f8b7800` ignores them.

## Admin bootstrap

```bash
# Set ADMIN_EMAIL and ADMIN_PASSWORD in the shell only. Do not commit them.
npx tsx scripts/bootstrap-ripskis.ts
```

The script creates or promotes one `ADMIN` user in the current `MONGODB_DB_NAME`. It does not print credentials.

## Remaining follow-ups

1. Dedicated `ripskis-production` in `us-east-2` is still not created.
2. Staging catalog collections other than the bootstrap admin may still be empty. Contest creation needs categories.
3. Optional Neon import after 2027-01-01.
4. `main` stays unchanged until a separate merge is approved.
