# Database checks without Docker

`check.sh` runs the migrations, seed and pgTAP suite on plain PostgreSQL 16 with a small stand-in
for the Supabase pieces the migrations use (`auth.uid()`/`auth.jwt()`, `auth.users`, `storage`,
`vault`, the `anon`/`authenticated`/`service_role` roles). It can also run plpgsql_check (as CI's
`supabase db lint`), the Supabase advisors, and regenerate `src/types/database.ts`, all through the
project's Supabase CLI pointed at the local database.

Use it where Docker isn't available (some cloud sessions). It is a fast first check, not a
replacement: Storage, Auth and PostgREST behaviour exist only in the real stack, which CI runs on
every pull request (`npm run db:start`, `npm run test:db`, `npm run test:int`).

```bash
apt-get install -y postgresql-16 postgresql-16-pgtap postgresql-16-plpgsql-check
```

```bash
scripts/db-local/check.sh
```

Other modes: `--lint`, `--advisors`, `--types`, or name pgTAP files (`33_cms_core.sql`).
