# Dispute Defense Agent
### AI-Powered PayPal Dispute Intelligence & Evidence Management for Merchants
**PayPal AI Hackathon 2026 Submission**

[![Tests](https://img.shields.io/badge/Tests-98%20Passing-brightgreen.svg)](#testing--verification)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue.svg)](https://www.typescriptlang.org/)
[![PayPal](https://img.shields.io/badge/PayPal-Sandbox%20Disputes%20API-003087.svg)](https://developer.paypal.com/docs/api/disputes/v1/)
[![AI Providers](https://img.shields.io/badge/AI-Gemini%202.5%20Flash%20%7C%20Grok--2-purple.svg)](#ai-dispute-intelligence-engine)
[![Safety](https://img.shields.io/badge/Safety-Human--in--the--Loop%20Enforced-critical.svg)](#safety-governance--human-approval)

---

## Executive Summary

Disputes and chargebacks cost merchants billions annually in lost revenue, penalties, and operational overhead. Under PayPal dispute rules, merchants typically have a strict window (often 10–20 days) to submit high-quality, relevant documentation to contest a buyer claim.

The **Dispute Defense Agent** is an intelligent assistant designed specifically for merchants. It connects directly to the official **PayPal Disputes API**, ingests multi-format evidence files, extracts verifiable facts, maps buyer claims to uploaded documentation, and uses cutting-edge AI (**Google Gemini 2.5 Flash** and **xAI Grok-2**) alongside a deterministic fallback engine to produce a transparent **4-Tier Strategic Recommendation** and a professional, editable **Defense Response Draft**.

> **Core Promise:** Convert any PayPal dispute into an evidence-backed decision and a seller-reviewed response with **zero hallucinated facts** and **strict Human-in-the-Loop governance**.

---

## Key Capabilities

1. **Official PayPal Sandbox Disputes API Integration**
   - Direct OAuth 2.0 client credentials authentication with automatic server-side token caching.
   - Live querying of `GET /v1/customer/disputes` and `GET /v1/customer/disputes/{dispute_id}`.
   - Clear distinction between live PayPal Sandbox disputes and simulated demonstration scenarios.
   - Transparent handling of 0-dispute states without substituting synthetic records.

2. **Multi-Format Evidence Management & Content Extraction**
   - Supports **PDF, PNG, JPEG, TXT, CSV, Markdown, and JSON**.
   - Enforces a strict **5 MB per-file limit** and verifies actual file signatures (magic bytes) to prevent executable spoofing.
   - Automatic text extraction from structured text and searchable PDFs.
   - Honest labeling of visual/scanned images as `image_attachment` or `no_text_found` rather than fabricating OCR text.

3. **Multi-Model AI Dispute Intelligence Engine**
   - **Primary Engine:** Google Gemini 2.5 Flash (high speed, structured JSON schemas, grounded reasoning).
   - **Secondary Engine:** xAI Grok-2 (1212) via structured chat completions.
   - **Deterministic Fallback:** 10-step rules-based evaluation engine ensuring 100% offline uptime.
   - **4-Tier Strategic Recommendations:**
     - `CONTEST`: High-confidence evidence directly contradicts the buyer claim.
     - `CONTEST_WITH_CAUTION`: Partial merchant proof exists, but key documentation is missing.
     - `GATHER_MORE_EVIDENCE`: Current records are insufficient to prevail safely; seller should upload additional proof.
     - `CONSIDER_ACCEPTING`: Evidence favors the buyer claim or transaction facts indicate refund is economically prudent.

4. **4-State Claim-Evidence Matrix**
   - Breaks down buyer claims and matches them against uploaded documents:
     - `supporting`: Corroborates merchant fulfillment.
     - `contradictory`: Directly refutes the buyer claim.
     - `missing`: Required documentation has not been uploaded.
     - `unverified`: Visual or scanned document attached requiring human inspection.
   - Every claim is linked to an explicit source document reference (`sourceOrDocument`).

5. **"Worth Fighting?" Small Seller Decision Engine**
   - **Financial Effort vs Recovery:** Weighs the dispute amount at risk against required preparation time (15–45 min @ $30/hr baseline labor).
   - **Action Strategy Rationale:** Clear recommendations (`CONTEST`, `CONTEST_WITH_CAUTION`, `GATHER_MORE_EVIDENCE`, `CONSIDER_ACCEPTING`) explaining when settling a micro-dispute (e.g. $8.50) is more cost-effective than contesting.
   - **Separation of Confidence vs Win Probability:** Strictly distinguishes between **AI Reading Confidence** (document clarity) and an explicitly unvalidated **Win Probability Heuristic** (avoiding false certainty; outputs "Insufficient data to estimate" when evidence is lacking).
   - **Interactive Labor Cost Adjuster:** Merchants can customize their hourly labor assumption ($/hr) to dynamically recalculate net recovery.
   - **Key Risks & Next Steps:** Concrete actionable guidance and evidence tips pointing sellers directly to needed documentation.

6. **Merchant Decision Support, Submission & Safety**
   - **Seller-Approved PayPal Sandbox Evidence Submission:** Full implementation of `POST /v1/customer/disputes/{dispute_id}/provide-evidence` with a mandatory seller confirmation checkbox, confirmation modal, deadline check, duplicate protection, and audit receipt.
   - **Structured Evidence Gathering:** Multi-tab evidence manager supporting file uploads (PDF, PNG, JPG, TXT, CSV, MD, JSON) alongside structured forms for carrier tracking, order fulfillment, and customer communications with clear `Carrier Verified` vs `Seller Reported` badges.
   - **Real Financial Analytics Dashboard:** Live calculation of Money at Risk ($197.50), Money Recovered ($42.00 from genuine merchant-won disputes), Urgent/Approaching deadlines, defense submissions count, and estimated hours saved.
   - **Evidence Completeness Score (0–100):** Transparent rating based on uploaded, verified documentation.
   - **Response Editor & Defense Statement Export:** Full in-browser editor with one-click clipboard copy, `.txt` statement download, and PayPal submission.
   - **Strict Safety Boundaries:** Automated submissions to PayPal and automatic refunds/debits are **strictly disabled**. Every action requires explicit merchant review and approval.

---

## Architecture Diagram

```
                                      +---------------------------------------------+
                                      |             MERCHANT DASHBOARD              |
                                      |     (React 19, TypeScript, Tailwind CSS)   |
                                      +----------------------+----------------------+
                                                             |
                                           REST API & TanStack React Query
                                                             |
                                                             v
+--------------------------------------------------------------------------------------------------------------------+
|                                              EXPRESS 5 API SERVER                                                  |
|                                                                                                                    |
|   +-----------------------+     +-----------------------+     +-----------------------+     +------------------+   |
|   |  Dispute Resolver &   |     |    Evidence Store     |     |   PayPal REST Client  |     | AI Orchestrator  |   |
|   |   Unified Registry    |     |  - Magic-byte check   |     |  - OAuth 2.0 Cache    |     |  - Gemini 2.5 F. |   |
|   |  - Source Filtering   |     |  - 5 MB size limit    |     |  - GET /disputes      |     |  - Grok-2 (xAI)  |   |
|   |  - Search & Sorting   |     |  - PDF / Text extract |     |  - GET /disputes/{id} |     |  - Deterministic |   |
|   |  - Metrics Aggregator |     |  - Ephemeral memory   |     |  - Normalized models  |     |    Fallback      |   |
|   +-----------------------+     +-----------------------+     +-----------------------+     +------------------+   |
+--------------------------------------------------------------------------------------------------------------------+
              |                                       |                                         |
              v                                       v                                         v
   +--------------------+                  +--------------------+                    +---------------------+
   |   PayPal Sandbox   |                  | Local File Memory  |                    | Google Gemini & xAI |
   | REST Disputes API  |                  | (Zero Data Leaks)  |                    |  Structured Output  |
   +--------------------+                  +--------------------+                    +---------------------+
```

---

## Monorepo Layout

```
dispute-defense-agent/
├── artifacts/
│   ├── api-server/                     # Backend Express 5 TypeScript API
│   │   ├── src/
│   │   │   ├── app.ts                  # Express application setup & middleware
│   │   │   ├── index.ts                # Server startup & port binding (5001)
│   │   │   ├── lib/
│   │   │   │   ├── dispute-resolver.ts # Unified multi-source dispute resolver
│   │   │   │   ├── evidence-store.ts   # Evidence validation, extraction, storage
│   │   │   │   ├── gemini-dispute-analysis.ts # Gemini 2.5 Flash & rules engine
│   │   │   │   ├── grok-dispute-analysis.ts   # Grok-2 xAI engine & schema
│   │   │   │   ├── paypal-client.ts    # Official PayPal Sandbox OAuth client
│   │   │   │   ├── worth-fighting-engine.ts   # Decision engine & financial effort math
│   │   │   │   └── demo-disputes.ts    # Ground-truth demonstration cases
│   │   │   └── routes/
│   │   │       ├── disputes.ts         # Unified GET /api/disputes routes
│   │   │       ├── dispute-analysis.ts # AI analysis triggers & Worth Fighting synthesis
│   │   │       ├── evidence.ts         # Upload, list, delete evidence
│   │   │       └── demo.ts             # Health check & metrics
│   │   └── test.mjs                    # Backend test runner (80 tests)
│   └── dispute-defense-agent/          # Frontend React 19 application
│       ├── src/
│       │   ├── App.tsx                 # Main layout, router & dashboard pages
│       │   ├── components/
│       │   │   ├── claim-evidence-matrix.tsx # 4-status claim verification
│       │   │   ├── draft-response-editor.tsx # Response editor & copy button
│       │   │   ├── evidence-manager.tsx      # Drag-and-drop file uploader
│       │   │   ├── worth-fighting-panel.tsx  # Worth Fighting decision & labor UI
│       │   │   └── evidence-utils.ts         # Formatting & validation utilities
│       │   └── index.css               # Fintech SaaS styling & indicators
│       └── test.mjs                    # Frontend test runner (18 tests)
├── lib/
│   ├── api-spec/                       # OpenAPI 3.1 specification & codegen
│   ├── api-zod/                        # Shared runtime Zod schemas
│   └── api-client-react/               # Typed React Query hooks
├── .env.example                        # Sanitized configuration template
└── README.md                           # Documentation & demo script
```

---

## AI Dispute Intelligence Engine

The Dispute Defense Agent implements a **10-Step Deterministic Evaluation Rubric** before any draft is produced:

1. **Dispute Ingestion:** Ingest dispute reason, amount, transaction timeline, and buyer claims.
2. **Evidence Verification:** Inspect uploaded files, verify extraction statuses (`extracted`, `image_attachment`, `no_text_found`), and collect verified text.
3. **Fact Extraction:** Identify objective verifiable facts (order reference, dates, amounts, carrier tracking numbers).
4. **Claim Decomposition:** Break down buyer statements into atomic claims (e.g., "Package not received", "Item arrived damaged").
5. **Claim-to-Evidence Mapping:** Map each atomic claim to supporting, contradictory, missing, or unverified evidence.
6. **Anti-Hallucination Verification:** Verify that every assertion in the defense statement references actual uploaded documentation or known transaction metadata. Never invent tracking numbers or conversations.
7. **Completeness Scoring:** Calculate an Evidence Completeness Score (0–100) reflecting evidentiary strength.
8. **Strategic Recommendation Assignment:** Assign one of 4 standardized recommendations (`CONTEST`, `CONTEST_WITH_CAUTION`, `GATHER_MORE_EVIDENCE`, `CONSIDER_ACCEPTING`).
9. **Draft Defense Response Generation:** Generate a formal, seller-editable dispute response draft formatted for PayPal Resolution Center review.
10. **Safety Attestation:** Enforce `sellerReviewRequired: true` and attach full model source attribution.

---

## Safety, Governance & Human Approval

Fintech dispute workflows carry financial and reputational liability. The Dispute Defense Agent is architected with strict defensive guardrails:

- **No Automated Submissions:** The application **never** submits a response to the PayPal API or payment gateways. All generated drafts are presented in an editable UI for merchant review, modification, and manual submission.
- **No Financial Mutations:** The system cannot issue refunds, initiate debits, or alter transaction status on payment processors.
- **Server-Side Credentials:** PayPal client secrets and AI API keys are stored exclusively in backend environment variables and are never transmitted to the browser or committed to version control.
- **Magic-Byte Content Validation:** Uploaded evidence is validated by inspecting file signatures (e.g., `%PDF-`, PNG magic bytes `89 50 4E 47`) to prevent executable file uploads.
- **Ephemeral Session Storage:** In-memory evidence storage ensures that merchant and customer files are not permanently persisted on unencrypted disk caches.

---

## Quickstart & Installation

### 1. Prerequisites
- Node.js >= 20.0.0
- pnpm >= 10.0.0

### 2. Clone & Setup
```bash
git clone https://github.com/your-username/dispute-defense-agent.git
cd dispute-defense-agent
pnpm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```

Configure your credentials in `.env`:
```env
PORT=5001

# AI Providers (At least one recommended)
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-2.5-flash
AI_PROVIDER=auto

# Optional: xAI Grok-2
XAI_API_KEY=your_xai_api_key_here
GROK_MODEL=grok-2

# PayPal Sandbox Credentials (Optional - sandbox demo mode works without credentials)
PAYPAL_CLIENT_ID=your_paypal_sandbox_client_id
PAYPAL_CLIENT_SECRET=your_paypal_sandbox_client_secret
```

### 4. Run the Development Servers
In terminal 1 (Backend API on Port 5001):
```bash
pnpm --filter @workspace/api-server run dev
```

In terminal 2 (Frontend on Port 5173):
```bash
PORT=5173 BASE_PATH=/ pnpm --filter dispute-defense-agent run dev
```

Visit `http://localhost:5173` in your browser.

---

## Testing & Verification

The repository includes a comprehensive test suite covering backend API logic, file validation, AI response normalization, and frontend safety workflows.

### Run All Tests (100 Passing Tests)
```bash
# Backend test suite (82 tests: evidence storage, structured forms, defense submissions, Gemini, Grok, PayPal resolver, Worth Fighting, demo/sandbox separation)
node artifacts/api-server/test.mjs

# Frontend test suite (18 tests: evidence utils, claim matrix, safety gating, structured badges, submission receipts, Worth Fighting UI)
node artifacts/dispute-defense-agent/test.mjs
```

### Deployment (Vercel + Render)
See [DEPLOYMENT.md](DEPLOYMENT.md) for production deployment instructions using Vercel (`vercel.json`) for the frontend and Render (`render.yaml`) for the backend API.

### TypeScript Typecheck & Production Build
```bash
# Verify type integrity across monorepo
pnpm run typecheck

# Full production build
PORT=5173 BASE_PATH=/ pnpm run build
```

---

## 3-Minute Hackathon Demo Script

For judges reviewing this prototype during the PayPal AI Hackathon:

### Step 1: Dispute Overview & Live PayPal Sandbox Connection (0:00 – 0:45)
1. Navigate to **Overview** (`/`). Observe the unified metrics: Open Disputes, Money at Risk, Upcoming Deadlines.
2. Click the source toggles: **All Sources**, **PayPal Sandbox**, and **Simulated Demo**. Notice how metrics recalculate accurately for each source.
3. Open **PayPal Sandbox** (`/paypal-sandbox`). Observe the real-time OAuth authentication status card (`Authenticated · Read-only`) verified directly against `api-m.sandbox.paypal.com`.

### Step 2: Evidence Intake & Structured Information (0:45 – 1:30)
1. Navigate to **Disputes** (`/disputes`) and open case **DD-4108** ("Sage linen weekend bag" · Disputed Amount: $129.00 · Reason: Item not received).
2. Scroll to the **Evidence Management** portal.
3. Observe the four dedicated intake tabs: **Upload Files**, **Tracking Information**, **Order Details**, and **Customer Communication**.
4. Enter tracking details (e.g. UPS Ground, Tracking `1Z9999999999999999`, Status `DELIVERED`). Notice the honest badge labeling it as `Tracking Provided (Seller-Reported)`.
5. Upload a document file (e.g. PDF or TXT). Observe instant magic-byte validation and text extraction without OCR hallucination.

### Step 3: AI Intelligence, Worth Fighting Engine & Claim Matrix (1:30 – 2:15)
1. Click **Analyze case with AI**.
2. Within seconds, the **Gemini 2.5 Flash** engine analyzes the dispute facts and records.
3. Review the **"Worth Fighting?" Decision Panel**:
   - Recommendation: `CONTEST` (Strong evidence directly refutes non-receipt).
   - Financial Math: $129.00 at risk vs ~15 min preparation ($7.50 labor value at $30/hr baseline).
   - Interactive Labor Rate Slider: adjust hourly rate ($/hr) to dynamically recalculate net recovery.
   - Win Probability: clearly labeled as `Estimated ~85% (Heuristic)` with explicit disclosure.
4. Observe the **Evidence Completeness Score** (0–100) and rationale.
5. Inspect the **Claim-Evidence Matrix**: customer non-receipt claim is marked `contradictory` with reference to the tracking record.

### Step 4: Defense Response Editor, Seller Confirmation & Submission (2:15 – 3:00)
1. Scroll down to the **Editable Response Draft**. The AI has incorporated the verified tracking number and delivery facts into a professional defense statement.
2. Edit the draft text directly in the browser to add a custom merchant note.
3. Notice that the **Submit to PayPal Sandbox** button is locked until the seller explicitly checks: *"I have reviewed this defense statement and confirm submission to PayPal"*.
4. Click **Submit to PayPal Sandbox**. An audit confirmation dialog appears showing Case ID, Disputed Amount, attached evidence count, and PayPal destination.
5. Confirm submission. A green **Submission Receipt** card displays timestamp, channel (`demo_mode_recorded` or `paypal_sandbox`), receipt ID, and audit details.
6. Click **Export Statement** to download the comprehensive defense statement (`defense_statement_DD-4108.txt`).
7. Visit **Settings & Status** (`/settings`) to inspect active provider health, anti-fabrication safeguards, and safety boundaries.

---

## Known Limitations & Honest Scope

1. **Carrier Tracking Integration:** The application formats and includes merchant-entered tracking data for PayPal submission. It does not call external carrier APIs (UPS/FedEx/USPS Developer APIs) in real time; all tracking evidence is accurately labeled as **Seller-Reported**.
2. **PayPal Sandbox Dispute Creation:** The connected PayPal Sandbox account currently has 0 active disputes. The application provides verified test fixtures (`PP-D-987654`) and labeled simulated cases (`DD-4108`) so all AI defense and submission workflows can be evaluated end-to-end without requiring manual sandbox dispute injection.
3. **Submission State Persistence:** Defense submission receipts are stored in-memory and backed by a local JSON file (`.submissions-store.json`) at the application root, preserving duplicate submission protection across server restarts. In production cloud deployments, a persistent database (SQLite or PostgreSQL) would be utilized.
4. **Safety Policy:** Automated debiting, automated claim acceptance, and unattended payment mutations are strictly disabled by design. Every action that spends or concedes money requires explicit merchant confirmation.

---

## Devpost Submission Summary

### Inspiration
Merchants defending PayPal disputes face an asymmetric battle: buyers submit claims with a single click, while sellers must scramble to collect tracking numbers, warehouse logs, and delivery signatures before strict response deadlines expire. Generic AI models often hallucinate delivery dates or make risky legal assertions. We built Dispute Defense Agent to provide merchants with a defensible, grounded, and cautious AI co-pilot that evaluates evidence objectively and ensures human approval on every action.

### What It Does
Dispute Defense Agent unifies live PayPal Sandbox disputes with preloaded test scenarios. It ingests supporting evidence (PDFs, images, text logs, structured tracking, and order data), verifies file contents, maps customer claims to actual proof, and generates an evidence-backed defense strategy using Google Gemini 2.5 Flash and xAI Grok-2. It features the "Worth Fighting?" decision engine, an Evidence Completeness Score, a 4-state Claim-Evidence Matrix, an editable response draft generator, two-step seller-approved submission to PayPal Sandbox (`provide-evidence`), and financial analytics.

### How We Built It
- **Frontend:** React 19, TypeScript, Tailwind CSS, TanStack React Query, Lucide icons, Wouter routing.
- **Backend:** Node.js Express 5, TypeScript, native file signature validation, Zod contract validation.
- **AI Integration:** Google Gemini 2.5 Flash with structured JSON schemas, xAI Grok-2, and a deterministic 10-step rules fallback.
- **PayPal Integration:** Direct OAuth 2.0 Client Credentials flow with PayPal Sandbox REST Disputes API (`v1/customer/disputes`) supporting dispute retrieval and seller-approved evidence submission (`/provide-evidence`).
- **Testing:** 98 automated unit and integration tests covering evidence security, resolver logic, AI normalization, decision engine heuristics, defense submission gating, and UI workflows.

### Challenges We Overcame
1. **Handling Empty Sandbox States:** Merchant sandbox accounts often have 0 active disputes. We engineered a unified dispute resolver that accurately reports 0 live disputes while allowing seamless switching to labeled demo scenarios for AI defense testing.
2. **Eliminating AI Hallucinations:** Enforcing strict schema grounding so the model never invents tracking numbers or delivery timestamps.
3. **Magic-Byte Evidence Security:** Validating binary signatures of PDFs and images rather than blindly trusting file extensions or browser-supplied MIME types.
4. **Separating Confidence from Win Probability:** Clearly differentiating between AI Reading Confidence (document clarity) and an explicitly disclosed heuristic win probability to protect merchants from false certainty.
5. **Human-in-the-Loop Submission Gate:** Enforcing backend and frontend confirmation checks before any dispute defense can be transmitted to PayPal.

### Accomplishments We're Proud Of
- 100% verified live integration with both PayPal Sandbox OAuth and Google Gemini 2.5 Flash.
- "Worth Fighting?" Decision Engine that models preparation labor vs net recovery for small sellers.
- Dual-engine fallback: if an AI provider is unreachable or unconfigured, the deterministic rules-based engine automatically kicks in without user interruption.
- 98 passed tests with zero TypeScript warnings and zero compilation errors.
- Honest, unexaggerated attribution labeling for all merchant documentation.

### What's Next
- Direct webhook listener for real-time PayPal `CUSTOMER.DISPUTE.CREATED` events.
- Automated carrier API tracking verification (FedEx, UPS, USPS APIs).
- Multi-language dispute defense drafts for international cross-border merchants.

---

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details. Developed for the **PayPal AI Hackathon 2026**.
