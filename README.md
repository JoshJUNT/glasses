# Glasses Hub — deployment guide

Four apps served from one site, all talking to one Cloudflare Worker that holds
your Anthropic key server-side.

```
index.html      launcher — set Worker URL + token, get ready-to-load links
quiz/           BoardHUD — Claude-generated ABFM practice questions
lens/           Claude Lens — answers appear in your glasses
phone/          Ask Claude — dictate a question, sends to the lens
scores/         Rounds HUD — offline scoring calculators (no proxy needed)
worker.js       the Cloudflare Worker (reference copy — deployed separately)
```

Total time ~20 min. You need: an Anthropic account, a Cloudflare account
(free), and a GitHub account. No local tooling required — all dashboard.

---

## PART 1 — Anthropic API key (2 min)

1. Go to console.anthropic.com → sign in.
2. Left nav → **API keys** → **Create key**. Name it `glasses`. Copy it now
   (`sk-ant-...`) — you won't see it again.
3. Left nav → **Billing** → add a small credit balance ($5 covers a lot of
   questions; each is a fraction of a cent).

---

## PART 2 — Cloudflare Worker (8 min)

### 2a. Create the Worker
1. dash.cloudflare.com → **Workers & Pages** → **Create** → **Create Worker**.
2. Name it e.g. `glasses-relay`. **Deploy** (deploys the default hello-world).
3. Click **Edit code**. Delete everything in the editor.
4. Open `worker.js` from this repo, copy its entire contents, paste into the
   editor. Click **Deploy** (top right).
5. Copy your Worker URL — shown as `https://glasses-relay.<you>.workers.dev`.

### 2b. Add the secret + token
1. Worker → **Settings** → **Variables and Secrets** → **Add**.
2. Add a **Secret** (encrypted):
   - Name: `ANTHROPIC_API_KEY`   Value: your `sk-ant-...`
3. Add a **Plaintext** variable:
   - Name: `SHARED_TOKEN`   Value: a random string you invent, e.g.
     `josh-4417-lens` (this gates the Worker so a leaked URL can't burn credits).
4. **Deploy** to apply.

### 2c. Add KV storage (this is what lets the phone→lens relay work)
1. Cloudflare dash → **Storage & Databases** → **KV** → **Create a namespace**.
   Name it `relay`. Create.
2. Back to your Worker → **Settings** → **Bindings** → **Add** →
   **KV namespace**:
   - Variable name: `RELAY`   (MUST be exactly `RELAY` — the code reads env.RELAY)
   - KV namespace: `relay`
3. **Deploy**.

### 2d. Smoke-test the Worker (optional but smart)
In any browser, visit (substitute your URL + token):
```
https://glasses-relay.<you>.workers.dev/latest?k=<your-token>
```
You should see `{"id":0,"question":"","answer":""}`. If you see `unauthorized`,
your token doesn't match. If you see an error page, the deploy didn't take.

---

## PART 3 — GitHub Pages (7 min)

### Option A — web UI (no git needed)
1. github.com → **New repository** → name `glasses` → **Public** → Create.
2. **uploading an existing file** link → drag the whole contents of this
   `glasses/` folder in (keep the subfolders). Commit.
3. Repo → **Settings** → **Pages** → Source: **Deploy from a branch** →
   Branch: `main` / `/ (root)` → Save.
4. Wait ~1 min. Your site is `https://<you>.github.io/glasses/`.

### Option B — git CLI
```bash
cd glasses
git init && git add . && git commit -m "glasses hub"
git branch -M main
git remote add origin git@github.com:<you>/glasses.git
git push -u origin main
```
Then do step 3 above (Settings → Pages) in the web UI.

---

## PART 4 — Wire it together (2 min)

1. Open `https://<you>.github.io/glasses/` in any browser (the launcher).
2. Paste your **Worker URL** and **token** into the two fields.
3. Each app card now shows a ready URL with **Copy** / **Open** buttons.

Load on the right device:
- **Claude Lens** + **BoardHUD** → copy URL → glasses: Meta AI app →
  App Connections → Web Apps → add URL. (Developer mode on.)
- **Ask Claude** → open on your phone, bookmark / add to home screen.
- **Rounds HUD** → glasses or browser; works offline, no proxy.

---

## Daily use

1. Load **Claude Lens** on the glasses → it shows "Listening".
2. On the phone, open **Ask Claude**, tap mic, ask a study question, Send.
3. ~2-3s later the answer renders in your lens. ↕ scrolls, ←/Esc clears.

For quizzing: load **BoardHUD**, pick a domain, answer with the Neural Band.

---

## Costs / limits
- Anthropic: fractions of a cent per question/answer.
- Cloudflare Worker: 100k requests/day free.
- Cloudflare KV: 100k reads/day free. The lens polls every 2.5s (~1,440/hr),
  so close the lens app when you're not using it.

## Safety
- API key lives only in the Worker (encrypted). Never in the apps.
- `SHARED_TOKEN` gates the Worker — set it, don't skip it.
- Study/synthetic material only. No PHI through any of this.
