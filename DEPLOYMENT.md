# CaterPro Deployment Checklist

## Before Every Deploy

- [ ] `pnpm build` passes locally
- [ ] `pnpm typecheck` passes
- [ ] `pnpm lint` passes
- [ ] Web and API deployed from the same commit (batch routes require API `/api/meta`)
- [ ] `LEAD_INTAKE_CATERER_ID` set to real caterer ID
- [ ] `BETTER_AUTH_URL` set to production domain
- [ ] `WEB_ORIGIN` set to production domain
- [ ] `RESEND_FROM_EMAIL` uses verified domain
- [ ] Database migrations run: `pnpm db:migrate:deploy`
- [ ] Supabase pause disabled (Settings → Database)

## Environment Variables Checklist

### API (required)

- [ ] `DATABASE_URL` — transaction pooler (`:6543`) with `?pgbouncer=true&connection_limit=6&sslmode=require` (single VPS / single process)
- [ ] `DIRECT_URL`
- [ ] `BETTER_AUTH_SECRET` (32+ chars)
- [ ] `BETTER_AUTH_URL`
- [ ] `WEB_ORIGIN`
- [ ] `LEAD_INTAKE_CATERER_ID`
- [ ] `API_PORT`

### API (optional but recommended)

- [ ] `RESEND_API_KEY`
- [ ] `RESEND_FROM_EMAIL`
- [ ] `BETTER_AUTH_API_KEY`
- [ ] `REDIS_URL` — Upstash `rediss://` URL (quote send queue). Required in prod.
- [ ] `QUOTE_SEND_CONCURRENCY` — default 3

## Background Worker (quote send queue)

Quote email send BullMQ queue se chalta hai. Bina worker chale prod mein quote send `sending` par atak jayega.

**Default (Hostinger single Node app):** worker API ke andar hi chalta hai.
- Bas `REDIS_URL` set karo. API start hote hi log dikhega: `[worker] quote-send worker started in API process`.
- Naya process ya pm2 ki zarurat nahi.
- Band karna ho to `QUOTE_WORKER_IN_API=false` set karo.

**Alag process (VPS ya second service):** `QUOTE_WORKER_IN_API=false` karke `pnpm start:worker` chalao.
- VPS par process manager (pm2/systemd) se `node dist/worker.js` chalao. Logs process manager ke through dekho.

Notes:
- Upstash: eviction policy `noeviction` rakho.
- Worker ko API ke saath same `DATABASE_URL` / `RESEND_API_KEY` chahiye.
- Verify: quote send karo, email aaye, aur quote status `sent` ho.

## Web Environment Variables

### Web (required)

- [ ] `INTERNAL_API_URL`
- [ ] `NEXT_PUBLIC_ROOT_DOMAIN`

## Post Deploy Verify

- [ ] `/health/live` returns 200
- [ ] `/health/ready` returns 200
- [ ] Can register new account
- [ ] Can login
- [ ] Lead form submits successfully
- [ ] Dashboard shows data
- [ ] Email sending works (check Resend logs)
