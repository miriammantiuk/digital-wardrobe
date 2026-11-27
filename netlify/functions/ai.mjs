// Wardrobe AI endpoint: lets the app use Claude through Netlify's AI Gateway,
// so no API key is needed on the phone. Netlify injects the credentials at runtime
// and bills the usage to the team's Netlify credits.
//
// Protection: every request must send the access code that is stored in the
// APP_ACCESS_CODE environment variable (Project configuration → Environment variables).
// Without it, anyone who knows the address could spend your credits.
import Anthropic from "@anthropic-ai/sdk";
import process from "node:process";

const MAX_PROMPT = 60_000;          // characters
const MAX_IMAGE = 6_000_000;        // base64 characters (~4.5 MB)

const json = (body, status = 200) => Response.json(body, { status });

// Constant-time comparison so the code can't be guessed character by character.
function sameCode(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export default async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const expected = process.env.APP_ACCESS_CODE;
  if (!expected) return json({ error: "not_configured", message: "APP_ACCESS_CODE is not set on Netlify." }, 503);
  if (!sameCode(req.headers.get("x-app-code") || "", expected)) return json({ error: "bad_code" }, 401);
  if (!process.env.ANTHROPIC_BASE_URL && !process.env.ANTHROPIC_API_KEY)
    return json({ error: "gateway_inactive", message: "Netlify AI Gateway is not active for this project." }, 503);

  let body;
  try { body = await req.json(); } catch { return json({ error: "bad_request" }, 400); }
  const prompt = typeof body?.prompt === "string" ? body.prompt : "";
  const image = typeof body?.image === "string" ? body.image : null;
  if (!prompt || prompt.length > MAX_PROMPT) return json({ error: "bad_request", message: "Prompt missing or too long." }, 400);
  if (image && (image.length > MAX_IMAGE || !/^[A-Za-z0-9+/=]+$/.test(image))) return json({ error: "bad_request", message: "Image invalid or too large." }, 400);

  const content = [];
  if (image) content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } });
  content.push({ type: "text", text: prompt });

  try {
    const client = new Anthropic(); // credentials injected by the AI Gateway
    const msg = await client.messages.create({
      model: process.env.AI_MODEL || "claude-sonnet-5-5",
      max_tokens: 4096,
      messages: [{ role: "user", content }]
    });
    const text = (msg.content || []).filter(c => c.type === "text").map(c => c.text).join("");
    return json({ text, usage: msg.usage ? { input: msg.usage.input_tokens, output: msg.usage.output_tokens } : null });
  } catch (e) {
    const status = Number(e?.status) || 500;
    return json({ error: status === 429 ? "rate_limited" : "provider_error", message: String(e?.message || e).slice(0, 300) }, status === 429 ? 429 : 502);
  }
};

export const config = { path: "/api/ai" };
