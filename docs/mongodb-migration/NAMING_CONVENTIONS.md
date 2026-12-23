# Ripskis MongoDB Naming Conventions

Locked for Phase 4–6. Do not invent alternate names.

## Atlas

| Item | Staging now | Production target |
|---|---|---|
| Project | `Ripskis` | `Ripskis` |
| Cluster | `Cluster0` (M0, `AP_SOUTH_1`; Atlas cannot rename in place; do not recreate) | `ripskis-production` in `us-east-2` |
| Database | `ripskis_staging` | `ripskis_production` |

Do not use `DevDudes` or `NetQwix` projects or clusters.

## Databases and collections

- Database names: `snake_case` — `ripskis_staging`, `ripskis_production`
- Collections: `snake_case`, 1:1 with Prisma `@@map` table names
- Document fields: `camelCase`, matching Prisma model properties
- API JSON keeps current `id` and field names

## Primary keys

- Existing UUID strings stored as `_id`
- `ripskis_counter._id` is `"singleton"`
- `chat_reads._id` is `"<friendshipId>:<userId>"` because that table has a composite PK
- Do not migrate public IDs to ObjectId

## Indexes

- Non-unique: `idx_<collection>_<field1>_<field2>`
- Unique / partial unique: `uidx_<collection>_<field>`
- Nullable unique columns and partial uniques use `partialFilterExpression`

## Migration scripts

- Path: `scripts/mongodb-migration/00_verify_connection.ts`, `01_create_indexes.ts`, then `02_<step>.ts`, …
- Idempotent
- `--dry-run` required for mutating scripts

## Environment variables

Document names only. Never commit or print values.

| Name | Purpose |
|---|---|
| `MONGODB_URI` | Atlas connection string |
| `MONGODB_DB_NAME` | `ripskis_staging` or `ripskis_production` |
| `DATABASE_URL` | Existing Neon URL; keep until cutover approval |

S3, LiveKit, JWT, and email variable names stay unchanged.
