# Deploy Blitzbreak on Render and Neon

Use one Render web service for the web client and API. Use a dedicated Neon PostgreSQL database for players, profile portraits, matchmaking, sessions, friends, rooms, match events and deadlines. The service creates its schema on startup. No Render disk or separate static site is required.

## 1. Create the database

1. Open the [Neon console](https://console.neon.tech/). Create a project. Choose **AWS US West (Oregon)** to match the default Render region. For another region, change the region in `render.yaml` before creating the service.
2. Select the production branch and an empty database. Select **Connect**. Choose the database owner role and enable **Connection pooling**.
3. Copy the full PostgreSQL URL, including its query parameters. A pooled Neon hostname typically includes `-pooler`. Treat the URL like a password. Keep it out of Git, client variables, logs and chat.

## 2. Create the service

1. Open the [Render dashboard](https://dashboard.render.com/). Select **New → Blueprint**. Authorize access to `velgardey/desperado` and select `main`. Use the root `render.yaml`.
2. Enter the pooled connection string as **DATABASE_URL** when prompted. If you already have a Blueprint, set the secret on the web service under **Environment**. Render does not synchronize secret values marked `sync: false`.
3. Review the free service plan and region, then apply. Render installs the locked packages, runs the unit and SQLite tests, builds the client and starts Node. A missing or unusable database URL stops startup.
4. After the service is live, open the **HTTPS URL Render assigns**. Use this URL on both devices. The app builds invitations from the current origin.

For manual setup, create a Node **Web Service** from the repository root. Copy the build command, start command, health check and environment variables from [render.yaml](render.yaml). Render provides `PORT` and reads the supported Node range from `package.json`. Keep one instance. Do not set `BLITZ_DB`, `TEST_DATABASE_URL`, or any `VITE_` database variable.

## 3. Confirm the deployment

- Visit `/healthz`. Expect HTTP 200 and `ok`. The server listens only after schema setup and recovery. Subsequent probes check the process without waking Neon.
- Register two test accounts in separate browser profiles. Add a friend, accept a challenge and play through a capture. Select an upgrade. Reload and resume the match.
- Finish the match. Redeploy the service. Sign in again, open History and confirm the replay is available. This checks persistence beyond a single Render instance.
- Later pushes to `main` trigger a build and deployment. The server recovers absolute deadlines. Time continues during disconnections and deployments. A missed draft takes the first card of the saved offer.

## Custom domain

1. Claim a domain you control. Check the renewal price and the auto-renew setting before checkout.
2. Open the Blitzbreak web service in Render. Go to **Settings → Custom Domains → Add Custom Domain**. Enter your domain, such as `blitzbreak.live`.
3. At your DNS provider, follow the records shown by Render. For a subdomain such as `play`, create a CNAME pointing to `blitzbreak.onrender.com` without a protocol or path. For the root domain, use the ALIAS, ANAME or A record Render shows. Configure `www` if Render requests it. Keep unrelated mail and verification records.
4. Select **Verify** in Render. Wait for HTTPS, then test sign-in and a room invite on the new address. Existing sessions and local match history stay on the old browser origin. Online games remain in Neon.
5. Keep the Render hostname enabled for the health check, or switch the workflow to the new domain before disabling that hostname.

See [Render custom domains](https://render.com/docs/custom-domains) and [DNS setup](https://render.com/docs/configure-other-dns).

## Health checks

[Render health check](.github/workflows/render-health.yml) requests `https://blitzbreak.onrender.com/healthz` every 14 minutes, starting Sunday at 00:03 UTC. The schedule rotates the starting minute by hour and weekday to keep intervals even across midnight. A run passes when the service returns `ok`. Use **Actions → Render health check → Run workflow** for a manual check. Update `HEALTH_URL` if the service URL changes.

The schedule requests 720 runs per week (102 or 103 per day). A free Render web service can spin down after 15 minutes without inbound traffic. This leaves only one minute of scheduling margin. GitHub can delay or skip scheduled runs and can disable them after 60 days without repository activity in public repositories. Check Actions and Render usage limits. These requests can reduce cold starts. They do not guarantee uptime or test database connectivity.

## Operations

- Free services can sleep. Allow time for the first request after inactivity. For scheduled games, use an always-on Render instance and check the Neon plan's suspend settings. Check current quotas, transfer limits and backup retention with each provider.
- If startup fails, check the selected Neon branch, database, role permissions, password encoding and network restrictions. The role must be able to create tables and indexes. Remote connections use verified TLS. Do not disable certificate checks.
- To rotate credentials, update the Render secret with a new Neon connection string and redeploy. Restrict who can push to `main`. Take a backup or Neon branch before future destructive schema changes. This release creates tables and indexes without dropping existing data.
- SQLite data on a development machine stays there. Changing the connection string does not import it. Local pass-and-play history stays in the browser.
- Keep development, test and production databases separate. Never run browser fixtures or database tests against production. Do not use the Vite dev server for public hosting.
