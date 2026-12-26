# Migration Progress

Single source of truth. Status values only:

`Not audited` | `Audited` | `Architecture approved` | `In development` | `Implemented` | `Tested` | `Verified` | `Complete`

## Prerequisites

| Prerequisite | Status |
|---|---|
| Working tree `chore/postgres-to-mongodb` | Ready |
| MongoDB Atlas `Ripskis` / `Cluster0` | Ready |
| AWS CLI login | Ready |
| EC2 read-only audit | Ready |
| Atlas IP allowlist for EC2 `18.116.186.37/32` | Ready |
| `ripskis_staging` database + 75 collections | Ready |
| `ripskis_staging` non-unique `idx_*` indexes | Ready |
| Connection verify | Ready — ping ok, replica set `atlas-huvxjm-shard-0`, transactions ok |
| Unique / partial unique / collation indexes | Ready — 85/85 present via `listIndexes()`; 80 unique, 31 partial, 5 collation |
| Duplicate-slug probe | Ready — duplicate rejected, probe docs cleaned up |
| Neon `cos-backend` catalog audit | Blocked — quota exceeded; resets 2027-01-01. Launch will not wait. |
| `ripskis_production` | Not created |
| Phase 10 cutover | Live on `ripskis_staging` at `6a12113`. Health HTTP 200, `database: up`. `main` untouched. See `AWS_DEPLOYMENT_PLAN.md`. |

## Modules

| Module | Status |
|---|---|
| MongoDB foundation (client, plugin, env names) | `Verified` |
| Health | `Verified` |
| Auth / Users / verify + reset tokens | `Verified` |
| Admin / Creator management | `Verified` |
| Contests / Categories / Recurring contests | `Verified` |
| Submissions / S3 media metadata | `Verified` |
| Moderation / Audit logs | `Verified` |
| Judging / Ratings / Comments / Voters | `Verified` |
| Leaderboards / Winners | `Verified` |
| Pledge / pledge-month job | `Verified` |
| Ripskis Counter singleton | `Verified` |
| One Toke catalog / reviews / tester applications | `Verified` |
| Friends / Chat | `Verified` |
| Notifications | `Verified` |
| Zooteer + LiveKit | `Verified` |
| POTCasts + LiveKit | `Verified` |
| Comedy Highlights | `Verified` |
| Hippie Mates / Ripmates | `Verified` |
| Phase 7 Prisma runtime decoupling | `Verified` |

Phase 6 Batch 1 tests: 33 passed against `ripskis_staging`.
Phase 6 Batch 2 tests: 4 staging integration tests passed against `ripskis_staging`. Synthetic Batch 2 documents cleaned up (0 leftover).
Phase 6 Batch 3 tests: 5 staging integration tests passed against `ripskis_staging`. Synthetic Batch 3 documents cleaned up (0 leftover).
Phase 6 Batch 4 tests: 8 staging integration tests passed against `ripskis_staging`. Synthetic Batch 4 documents cleaned up (0 leftover).
Phase 7: PrismaClient, prisma plugin, and Prisma error checks removed from runtime. Backend build passed. Backend tests: 738 passed, 0 failed; pledge isolated postgres suite skipped because the isolated database was not selected. `/api/v1/health` returned 200 with `database: up`. Frontend typecheck and production build passed. Frontend unit tests: 477 passed, 2 failed on pre-existing UI source audits unrelated to the API envelope. Synthetic Phase 7 documents cleaned up (0 leftover).
Phase 10: production cutover preparation only. No `main` push, EC2 `.env` edit, or `ripskis-backend` reload.
