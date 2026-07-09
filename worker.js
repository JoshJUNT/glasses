/**
 * BoardHUD relay Worker — Cloudflare
 * ONE Worker now powers everything:
 *   POST /        → passthrough for the quiz app (board-hud.html)
 *   POST /ask     → Claude-live relay: phone posts a dictated question,
 *                   Worker calls Claude, stores the answer in KV.
 *   GET  /latest  → the glasses lens app polls this for the newest answer.
 *
 * This supersedes the earlier proxy-worker.js. Paste this over it and redeploy.
 *
 * ---- ONE-TIME SETUP ----
 * 1. dash.cloudflare.com → Workers & Pages → your Worker → paste this, Deploy.
 * 2. Settings → Variables and Secrets:
 *      Secret  ANTHROPIC_API_KEY = sk-ant-...        (encrypted)
 *      Plain   SHARED_TOKEN      = <random string>   (gate — set it, don't skip)
 * 3. Storage & Databases → KV → Create namespace, name it e.g. "relay".
 *    Then Worker → Settings → Bindings → Add → KV namespace:
 *      Variable name: RELAY     Namespace: relay
 *    (The binding variable MUST be named RELAY — the code reads env.RELAY.)
 *
 * ---- URLS YOU'LL USE ----
 *   Quiz    : https://<you>.github.io/board-hud/?proxy=https://<wk>.workers.dev&k=<token>
 *   Phone   : https://<you>.github.io/claude-phone/?proxy=https://<wk>.workers.dev&k=<token>
 *   Lens    : https://<you>.github.io/claude-lens/?proxy=https://<wk>.workers.dev&k=<token>
 */

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
const MODEL = "claude-sonnet-4-6";

const cors = {
  "Access-Control-Allow-Origin": "*", // tighten to your Pages origin once working
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

/* Tuned for a lens: direct answer first, dense, numbers, hard length cap. */
const STUDY_SYSTEM = [
  "You are a rapid board-prep tutor for a family medicine resident preparing for the ABFM exam.",
  "Answer for a glanceable heads-up display: lead with the direct answer in sentence one, then at most 3-4 tight lines of reasoning.",
  "Use specific numbers, doses, cutoffs, and time windows. Never vague terms like 'elevated' or 'consider'.",
  "Add a one-line pearl only when high-yield. Plain text, no markdown headers.",
  "Hard cap ~90 words. If the topic is non-medical (tech, AI, finance, systems), keep the same density and brevity.",
  "This is for studying with synthetic material only; never request or rely on patient-identifying information.",
].join(" ");

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    // token gate on every route
    if (env.SHARED_TOKEN) {
      if (url.searchParams.get("k") !== env.SHARED_TOKEN) {
        return json({ error: "unauthorized" }, 401);
      }
    }

    // --- GET /latest : glasses poll for newest answer ---
    if (request.method === "GET" && url.pathname === "/latest") {
      let raw = null;
      try { raw = await env.RELAY.get("latest"); } catch (e) {}
      return new Response(raw || JSON.stringify({ id: 0, question: "", answer: "" }), {
        headers: { "Content-Type": "application/json", ...cors },
      });
    }

    if (request.method !== "POST") return json({ error: "POST only" }, 405);

    let body;
    try { body = await request.json(); }
    catch { return json({ error: "invalid JSON" }, 400); }

    // --- POST /ask : dictated question from phone → Claude → store ---
    if (url.pathname === "/ask") {
      const question = String(body.question || "").slice(0, 2000).trim();
      if (!question) return json({ error: "empty question" }, 400);
      let answer;
      try {
        answer = await callClaude(env, {
          max_tokens: 700,
          system: STUDY_SYSTEM,
          messages: [{ role: "user", content: question }],
        });
      } catch (e) {
        return json({ error: "claude call failed", detail: String(e) }, 502);
      }
      const record = { id: Date.now(), question, answer };
      try { await env.RELAY.put("latest", JSON.stringify(record)); } catch (e) {}
      return json(record);
    }

    // --- POST / : passthrough for the quiz app ---
    const payload = {
      model: body.model || MODEL,
      max_tokens: Math.min(body.max_tokens || 1200, 2000),
      messages: body.messages || [],
    };
    if (body.system) payload.system = body.system;

    let upstream;
    try {
      upstream = await fetch(ANTHROPIC_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": env.ANTHROPIC_API_KEY,
          "anthropic-version": ANTHROPIC_VERSION,
        },
        body: JSON.stringify(payload),
      });
    } catch (e) {
      return json({ error: "upstream fetch failed", detail: String(e) }, 502);
    }
    const text = await upstream.text();
    return new Response(text, {
      status: upstream.status,
      headers: { "Content-Type": "application/json", ...cors },
    });
  },
};

async function callClaude(env, extra) {
  const res = await fetch(ANTHROPIC_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": ANTHROPIC_VERSION,
    },
    body: JSON.stringify({ model: MODEL, ...extra }),
  });
  if (!res.ok) throw new Error("Anthropic HTTP " + res.status);
  const data = await res.json();
  return (data.content || [])
    .filter(b => b.type === "text").map(b => b.text).join("\n") || "(no text returned)";
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", ...cors },
  });
}
