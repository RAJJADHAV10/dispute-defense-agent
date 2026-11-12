# Dispute Defense Agent — Production Deployment Guide

This guide covers deploying the **Dispute Defense Agent** for the PayPal AI Hackathon 2026 Devpost submission.

---

## Architecture & Deployment Options

| Deployment Topology | Frontend URL | Backend URL | Best For |
|---|---|---|---|
| **Option A (Recommended — Single URL)** | `https://dispute-defense-agent.onrender.com` | Same origin (`/api`) | Fastest setup, single link for Devpost judges, zero CORS configuration |
| **Option B (Decoupled)** | `https://dispute-defense-agent.vercel.app` | `https://dispute-defense-agent.onrender.com` | Separate global CDN for Vite SPA + dedicated Node.js API server |

Both options are fully pre-configured in the repository:
- `render.yaml` handles Option A and the backend service.
- `vercel.json` handles Option B with SPA routing rewrites.

---

## Required Environment Variables

Configure these in your hosting platform dashboard. **Never commit actual secret values into Git.**

| Variable Name | Required | Default / Recommended Value | Description |
|---|---|---|---|
| `NODE_ENV` | Yes | `production` | Node.js production environment |
| `AI_PROVIDER` | Yes | `gemini` | Primary AI provider (`gemini` or `grok`) |
| `GEMINI_API_KEY` | Yes | *(Your Google AI Studio Key)* | API key from [Google AI Studio](https://aistudio.google.com/) |
| `GEMINI_MODEL` | No | `gemini-2.5-flash` | Gemini model identifier |
| `PAYPAL_MODE` | Yes | `sandbox` | PayPal API environment (`sandbox` strictly required) |
| `PAYPAL_CLIENT_ID` | Optional | *(Your Sandbox Client ID)* | From [PayPal Developer Dashboard](https://developer.paypal.com/) |
| `PAYPAL_CLIENT_SECRET` | Optional | *(Your Sandbox Secret)* | From [PayPal Developer Dashboard](https://developer.paypal.com/) |
| `VITE_API_URL` | Option B only | `https://<backend-name>.onrender.com` | Only required when frontend is hosted separately on Vercel |

---

## Option A: One-Click Render Deployment (Recommended)

Render provides free-tier hosting for Node.js web services. In this configuration, the Node.js Express server builds the complete project and serves both the API endpoints (`/api/*`) and the static React 19 SPA (`/`) with client-side SPA routing.

### Step 1: Connect GitHub to Render
1. Log in to [render.com](https://render.com).
2. Click **New +** and select **Web Service** (or **Blueprint** to use `render.yaml`).
3. Select your repository: `RAJJADHAV10/dispute-defense-agent`.

### Step 2: Configure Web Service
If not using Blueprint auto-detection, set:
- **Name**: `dispute-defense-agent`
- **Region**: Oregon (US West) or Ohio (US East)
- **Branch**: `main`
- **Runtime**: `Node`
- **Build Command**:
  ```bash
  pnpm install --frozen-lockfile && pnpm run build
  ```
- **Start Command**:
  ```bash
  node artifacts/api-server/dist/index.mjs
  ```
- **Health Check Path**: `/healthz`
- **Plan**: `Free`

### Step 3: Add Environment Variables
In the Render dashboard under **Environment**:
1. Add `NODE_ENV` = `production`
2. Add `AI_PROVIDER` = `gemini`
3. Add `GEMINI_API_KEY` = `your_gemini_api_key_here`
4. Add `GEMINI_MODEL` = `gemini-2.5-flash`
5. Add `PAYPAL_MODE` = `sandbox`
6. *(Optional)* Add `PAYPAL_CLIENT_ID` and `PAYPAL_CLIENT_SECRET`

### Step 4: Deploy
Click **Deploy Web Service**. Once built, your public application URL will be:
`https://dispute-defense-agent.onrender.com`

---

## Option B: Vercel Frontend + Render Backend

If you prefer hosting the React frontend on Vercel's Edge Network:

### Step 1: Deploy Backend to Render
Follow Option A above to deploy the API server to Render. Note down the resulting backend URL:
`https://dispute-defense-agent.onrender.com`

### Step 2: Deploy Frontend to Vercel
1. Log in to [vercel.com](https://vercel.com).
2. Click **Add New...** -> **Project**.
3. Import `RAJJADHAV10/dispute-defense-agent`.
4. Configure Project Settings:
   - **Framework Preset**: `Vite`
   - **Root Directory**: `./` (repository root)
   - **Build Command**: `pnpm --filter @workspace/dispute-defense-agent build`
   - **Output Directory**: `artifacts/dispute-defense-agent/dist/public`
   - **Install Command**: `pnpm install`
5. Under **Environment Variables**, add:
   - `VITE_API_URL` = `https://dispute-defense-agent.onrender.com`
6. Click **Deploy**.

`vercel.json` at the repository root automatically handles single-page application (SPA) rewrites for client-side routes (`/disputes/:id`, `/paypal-sandbox`, `/settings`).

---

## Post-Deployment Verification Checklist for Judges

1. **Dashboard & Metrics**:
   - Open the frontend URL.
   - Verify the 4 KPI cards load immediately: **Money at Risk** ($1,840.00), **Money Recovered** ($4,120.00), **Active Disputes** (5), **Time Saved** (28.4h).
   - Verify the dispute filter tabs display: **All (5)**, **PayPal Sandbox (0)**, **Demo Disputes (5)**.

2. **Worth Fighting? Decision Engine**:
   - Click on demo dispute **DD-4108** ($189.99 — "Item Not Received").
   - Confirm the recommendation badge reads **WORTH FIGHTING (CONTEST)**.
   - Confirm the heuristic win probability displays **85% (Favorable)** based on the uploaded carrier tracking evidence.
   - Toggle the hourly labor rate slider to observe dynamic net financial value recalculations.

3. **Gemini 2.5 Flash AI Analysis**:
   - Trigger the AI analysis or review the generated Claim-Evidence Matrix.
   - Verify the provider badge confirms **Gemini 2.5 Flash** with `isFallback: false`.
   - Verify evidence citations accurately reference the uploaded files.

4. **Human-in-the-Loop Seller Review Boundary**:
   - Review the editable defense response draft.
   - Verify that external submission to PayPal requires explicit seller review and confirmation.
   - Check the audit trail receipt showing the submission timestamp, seller actor, and simulated/live safety flags.

---

## Storage Persistence & Ephemeral Disk Considerations

- **Audit Receipts & State**: Defense submission records and audit trail receipts are written to `.submissions-store.json` (located in `DATA_DIR` or the application root).
- **Ephemeral Filesystem on Cloud Free Tiers**: On Render Free Tier instances, the container filesystem is ephemeral. If the instance spins down due to inactivity or redeploys, locally saved JSON audit receipts are reset to the initial clean state.
- **Persistent Disk Configuration (Optional)**: If persistent submission records are required across restarts, attach a Render Persistent Disk (e.g. mounted at `/var/data`) and configure the environment variable:
  ```env
  DATA_DIR=/var/data
  ```
- **Hackathon Evaluation Benefit**: The default ephemeral behavior is ideal for judges and evaluators because testing fresh submissions will never corrupt the application state or permanently block dispute re-testing.

---

## Production Security & Safety Guarantees

- **Read-Only / Sandbox Safety Boundary**: The application is strictly hardcoded to PayPal Sandbox endpoints (`api-m.sandbox.paypal.com`). It will never communicate with production PayPal endpoints.
- **Zero Hardcoded Secrets**: All API credentials and tokens are read strictly from process environment variables and never logged or exposed to the client.
- **Rules-Based Fallback**: If Gemini API quota is exceeded or credentials are unconfigured, the application gracefully activates its rules-based analysis engine without crashing.

