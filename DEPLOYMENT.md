# Deployment Guide — Dispute Defense Agent

This guide covers deploying **Dispute Defense Agent** for a public hackathon demonstration using:

- **Frontend:** Vercel (`@workspace/dispute-defense-agent`)
- **Backend API:** Render (`@workspace/api-server`)
- **Payment Integration:** PayPal Sandbox Disputes API (`v1/customer/disputes`)
- **AI Engine:** Google Gemini 2.5 Flash (with deterministic rules-based fallback)

---

## 1. Backend Deployment (Render)

1. Connect the GitHub repository (`https://github.com/RAJJADHAV10/dispute-defense-agent`) in Render as a **Web Service** (or use the included `render.yaml` Blueprint).
2. Configure the service:
   - **Build Command:** `corepack enable && pnpm install --frozen-lockfile && pnpm --filter @workspace/api-server run build`
   - **Start Command:** `node --enable-source-maps artifacts/api-server/dist/index.mjs`
   - **Health Check Path:** `/api/healthz`
3. Set the required environment variables in Render:
   - `NODE_ENV=production`
   - `PORT=5001` (or Render's injected `PORT`)
   - `AI_PROVIDER=auto`
   - `GEMINI_API_KEY=<your_gemini_api_key>`
   - `GEMINI_MODEL=gemini-2.5-flash`
   - `PAYPAL_CLIENT_ID=<your_paypal_sandbox_client_id>` *(optional; demo mode works without it)*
   - `PAYPAL_CLIENT_SECRET=<your_paypal_sandbox_client_secret>` *(optional)*
   - `CORS_ORIGIN=https://<your-vercel-app>.vercel.app` *(set after deploying Vercel)*
4. Verify the deployed backend health endpoint:
   ```bash
   curl https://<your-render-service>.onrender.com/api/healthz
   # Expected: {"status":"ok"}
   ```

---

## 2. Frontend Deployment (Vercel)

1. Import the repository in Vercel. `vercel.json` at the repo root configures the monorepo install, Vite build, output directory (`artifacts/dispute-defense-agent/dist/public`), and SPA routing rewrites.
2. Add the environment variables in Vercel Project Settings:
   - `BASE_PATH=/`
   - `PORT=5173`
   - `VITE_API_BASE_URL=https://<your-render-service>.onrender.com`
3. Deploy and copy your Vercel production URL into `CORS_ORIGIN` on Render, then redeploy/restart Render so cross-origin requests are permitted.

---

## 3. Storage & Security Notes

- **Secrets:** Never commit `.env` or real API keys. All credentials remain server-side on Render; only `VITE_API_BASE_URL` is exposed to the browser.
- **Ephemeral Storage:** Uploaded evidence files are stored in-memory per server instance, and seller submission receipts are persisted locally in `.submissions-store.json` (which is ephemeral on Render's free tier across redeploys).
- **Safety Boundaries:** Automated PayPal submissions, automatic refunds, and automatic claim acceptance are strictly disabled. Every submission requires explicit seller confirmation.
