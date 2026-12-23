# Migration Progress

Single source of truth. Status values only:

`Not audited` | `Audited` | `Architecture approved` | `In development` | `Implemented` | `Tested` | `Verified` | `Complete`

## Prerequisites

| Prerequisite | Status |
|---|---|
| Working tree `migration/postgres-to-mongodb` at `f8b7800` | Ready |
| MongoDB Atlas `Ripskis` / `Cluster0` | Ready |
| AWS CLI login | Ready |
| EC2 read-only audit | Ready |
| Atlas IP allowlist for EC2 `18.116.186.37/32` | Ready |
| `ripskis_staging` database + 75 collections | Ready |
| `ripskis_staging` non-unique `idx_*` indexes | Ready |
| Unique / partial unique / collation indexes | Script ready: `scripts/mongodb-migration/01_create_indexes.ts`. Live apply blocked until `MONGODB_URI` is set locally. |
| Neon `cos-backend` catalog audit | Blocked — quota exceeded |
| `ripskis_production` | Not created |

## Modules

All product modules remain `Audited` from Phase 1–2. Phase 4 drafts are written and awaiting any remaining review notes. Phase 6 backend implementation is not authorized.
