# Chirex Logistics

Company website and Supabase-backed fleet management portal.

## Local development

```powershell
npm install
npm run dev
```

Run the production build and tests:

```powershell
npm run build
npm test
npx tsc --noEmit
```

## Vercel deployment

This application uses TanStack Start with Nitro for server-side rendering. Import the GitHub repository into Vercel and select the **TanStack Start** framework preset if it is available. If it is not listed, use **Other**, keep the build command as `npm run build`, and leave the output directory unset so Nitro can generate Vercel's server output. The Nitro Vite plugin is enabled in [`vite.config.ts`](./vite.config.ts).

Add `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_MAPBOX_ACCESS_TOKEN` to the Vercel project's Environment Variables for the environments you deploy. These are client-side values; do not add `SUPABASE_SERVICE_ROLE_KEY` or `APP_AUTH_SECRET` to Vercel. Configure those only as Supabase Edge Function secrets.

The installable Chirex PWA starts at `/app`. Sign-in and portal data require a network connection; the service worker caches static app assets but does not cache account data.

## Supabase setup

1. Copy the values for your Supabase project URL and publishable (or legacy anon) key into `.env`. Add a public Mapbox access token to enable the live map.
2. Run [`supabase/setup.sql`](./supabase/setup.sql) in the Supabase SQL Editor. This creates the tables and restricted database functions used by the portal, adds rate-limited public tracking lookups, and assigns private tracking numbers to existing projects. Rerun it after tracking changes so the tracking lookup table and permissions are installed.
3. Edit [`supabase/first-admin.sql`](./supabase/first-admin.sql) with the administrator name, optional email, and a private five-digit PIN. Run it once in the same project's Supabase SQL Editor. This creates the first administrator directly in the database; no setup key is needed. The PIN is stored as a salted hash.
4. Install the Supabase CLI and log in. Link it to the same project configured in `.env` so deployment cannot accidentally target another project:

   ```powershell
   $urlLine = Get-Content .env | Where-Object { $_ -match '^VITE_SUPABASE_URL=' } | Select-Object -First 1
   $supabaseUrl = ($urlLine -replace '^VITE_SUPABASE_URL=', '').Trim().Trim('"')
   if (-not $supabaseUrl) { throw "Set VITE_SUPABASE_URL in .env first." }
   $projectRef = ([uri]$supabaseUrl).Host.Split('.')[0]
   supabase link --project-ref $projectRef
   ```

   If `supabase functions deploy portal` asks you to select a project, cancel that prompt and run the link command above first. The portal function uses signed PIN sessions rather than Supabase Auth JWTs, so its public gateway JWT check is disabled in [`supabase/config.toml`](./supabase/config.toml); the function validates every protected request itself. Generate and configure the private session signing secret, then deploy:

   ```powershell
   $bytes = New-Object byte[] 48
   [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
   $secret = [Convert]::ToBase64String($bytes)
   supabase secrets set --project-ref $projectRef "APP_AUTH_SECRET=$secret"
   supabase functions deploy portal --project-ref $projectRef
   ```

   If you previously set a `BOOTSTRAP_SECRET` for this project, remove it with `supabase secrets unset --project-ref $projectRef BOOTSTRAP_SECRET`. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided to the Edge Function by Supabase. Never add these secrets or `APP_AUTH_SECRET` to `.env` or browser code.
5. Restart the Vite server and sign in with the PIN chosen in `first-admin.sql`.

Account PINs are salted and hashed in Postgres. Portal data access is routed through the `portal` Edge Function, which validates role and session before reading or changing records. PIN and public tracking attempts are rate-limited per source IP. Shipment tracking is available directly on the home page and at `/track` without signing in, using the six-digit `CHX-######` tracking number; public results reveal status and delivery progress only. Existing 32-character tracking numbers remain supported. Driver check-ins and project changes appear in open workspaces within 30 seconds. The management state starts empty; add trucks, accounts, projects, and invoices from the administrator portal.
