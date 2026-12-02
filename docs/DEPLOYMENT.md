# Deploying the private preview

Use two Vercel projects connected to `AbdallhOmran/EqipLink2`: one with its Root Directory set to `web`, and another with Root Directory set to `api`. The API project uses the Express entry point in `api/index.js`. Attach `equip-link.abdallhomran.dev` to the web project.

## Supabase database and storage

Create a Supabase Free project for preview data. Copy its URL, service-role key, and the **Transaction pooler** PostgreSQL URL from the project's Connect panel. The transaction pooler is intended for serverless applications. Keep all three values private and set them only in the Vercel API project's environment settings.

Set these API environment variables for Production:

| Variable | Value |
| --- | --- |
| `APP_ENV` | `preview` |
| `APP_STATE_ID` | `equiplink-preview` |
| `APP_PUBLIC_URL` | `https://equip-link.abdallhomran.dev` |
| `WEB_ORIGIN` | `https://equip-link.abdallhomran.dev` |
| `WEB_ORIGINS` | `https://equip-link.abdallhomran.dev` |
| `DATABASE_URL` | Supabase Transaction pooler URL, with the database password inserted |
| `PGSSL` | `true` |
| `PG_POOL_MAX` | `1` |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service-role key |
| `SUPABASE_STORAGE_BUCKET` | `equiplink-inspections` |
| `PAYMENT_PROVIDER` | `mock` |
| `MAX_UPLOAD_BYTES` | `4000000` |
| `SEED_DEMO_DATA` | `false` |
| `INITIAL_ADMIN_EMAIL` | Email to use for the new preview admin account |
| `INITIAL_ADMIN_PASSWORD` | New password of at least 12 characters |
| `JWT_SECRET` | A new random secret of at least 32 characters |

The API creates its schema and initial admin on first request. It runs the settlement sweep when requests arrive rather than relying on an always-on process. Registration and password reset work through a preview-only link shown in the app because no email provider is configured. Checkout uses a mock flow and must not be used for real payments.

After the API's first deployment, copy its `vercel.app` origin into `VITE_API_URL` in the web project's Production environment and redeploy the web project. Then add the custom domain to the web project and enter the DNS records Vercel provides in Name.com. Keep the API project on its Vercel URL; the browser app sends API requests to that origin.

## Preview limits

Vercel Hobby is for personal, non-commercial use. Use this only for a private prototype; a commercial deployment needs an eligible paid plan. Supabase Free includes a small database and may pause a project after a week with little activity. Uploaded inspection photos are stored in Supabase Storage, while rental and account data use PostgreSQL. Do not put live customer or payment data in this preview.
