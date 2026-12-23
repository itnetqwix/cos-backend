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
| Neon `cos-backend` catalog audit | Blocked — quota exceeded; resets 2027-01-01 |
| `ripskis_production` | Not created |

## Modules

| Module | Status |
|---|---|
| MongoDB foundation (client, plugin, env names) | `Tested` |
| Health | `Tested` |
| Auth / Users / verify + reset tokens | `Tested` |
| Admin / Creator management | `Tested` |
| Contests / Categories / Recurring contests | `Tested` |
| Submissions / S3 media metadata | `Tested` |
| Moderation / Audit logs | `Tested` |
| Judging / Ratings / Comments / Voters | `Tested` |
| Leaderboards / Winners | `Tested` |
| Pledge / pledge-month job | `Tested` |
| Ripskis Counter singleton | `Tested` |
| One Toke catalog / reviews / tester applications | `Tested` |
| Friends / Chat | `Tested` |
| Notifications | `Tested` |
| Zooteer + LiveKit | `Tested` |
| POTCasts + LiveKit | `Tested` |
| Comedy Highlights | `Tested` |
| Hippie Mates / Ripmates | `Tested` |

Phase 6 Batch 1 tests: 33 passed against `ripskis_staging`.
Phase 6 Batch 2 tests: 4 staging integration tests passed against `ripskis_staging`. Synthetic Batch 2 documents cleaned up (0 leftover).
Phase 6 Batch 3 tests: 5 staging integration tests passed against `ripskis_staging`. Synthetic Batch 3 documents cleaned up (0 leftover).
Phase 6 Batch 4 tests: 8 staging integration tests passed against `ripskis_staging`. Synthetic Batch 4 documents cleaned up (0 leftover). Runtime `prisma.` queries in `src/` are limited to the Prisma plugin disconnect hook. Prisma packages remain for shared enum/types.
