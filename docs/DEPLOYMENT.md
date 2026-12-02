# Deploying the preview

EquipLink's preview is split into two Render services: a React static site and a Node API. A separate Render Postgres database stores preview accounts and rentals. The preview uses mock checkout only and starts with no seeded demo accounts.

## Create the preview

1. Connect the GitHub repository `AbdallhOmran/EqipLink2` to Render.
2. In Render, create a Blueprint from the repository's `render.yaml` file and deploy the `main` branch.
3. When Render asks for `INITIAL_ADMIN_EMAIL` and `INITIAL_ADMIN_PASSWORD`, enter the preview administrator credentials. Use a fresh password; local demo passwords are not copied to this database.
4. Render creates the API, static website, and preview database. The front end receives the API URL from the Blueprint.

## Attach your domain

The preview is configured for `https://equip-link.abdallhomran.dev`. After the first Render deploy, open the static site's Custom Domains settings and copy the DNS records Render shows into the DNS page for `abdallhomran.dev` at Name.com. Wait for Render to verify the subdomain and issue HTTPS, then open the site and check sign-in, registration, and mock checkout.

## Preview limits

The Blueprint uses Render's free plans. The API can take about a minute to wake after 15 minutes without traffic. The free PostgreSQL preview expires after 30 days and does not include backups; upgrade it before relying on this as persistent storage. Uploaded files are local to the API service in this preview, so add the existing Supabase Storage credentials before relying on inspection photos across restarts.

The preview is not configured for live payments, real disbursements, or production customer data. Never add live payment keys to this preview.
