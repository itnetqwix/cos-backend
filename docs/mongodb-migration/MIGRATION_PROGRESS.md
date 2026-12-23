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
| Neon `cos-backend` catalog audit | Blocked — quota exceeded |
| `ripskis_production` | Not created |

## Modules

All product modules remain `Audited` from Phase 1–2. Phase 6 backend implementation is not authorized.
