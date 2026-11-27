// Wardrobe image endpoint: product photos and virtual try-on with Google's
// Gemini image model through Netlify AI Gateway (no API key needed).
// Protected by the same access code as /api/ai (APP_ACCESS_CODE).
//
// POST /api/image  { prompt: string, images: [base64 JPEG, ...], aspectRatio?: "3:4" }
// -> { image: base64, mime: "image/png" }
import { GoogleGenAI } from "@google/genai";
import process from "node:process";

const MAX_PROMPT = 8_000;
const MAX_IMAGES = 6;
const MAX_TOTAL = 5_500_000;   // base64 characters across all images
const RATIOS = new Set(["1:1", "3:4", "4:3", "2:3", "3:2", "4:5", "5:4", "9:16", "16:9"]);
// Model IDs as published by Netlify. If the first is unavailable, the next is tried.
const MODELS = [process.env.IMAGE_MODEL, "gemini-nano-banana-2.1", "gemini-3.1-flash-image-preview"].filter(Boolean);

const json = (body, status = 200) => Response.json(body, { status });
function sameCode(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export default async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const expected = process.env.APP_ACCESS_CODE;
  if (!expected) return json({ error: "not_configured" }, 503);
  if (!sameCode(req.headers.get("x-app-code") || "", expected)) return json({ error: "bad_code" }, 401);
  if (!process.env.GOOGLE_GEMINI_BASE_URL && !process.env.GEMINI_API_KEY)
    return json({ error: "gateway_inactive" }, 503);

  let body;
  try { body = await req.json(); } catch { return json({ error: "bad_request" }, 400); }
  const prompt = typeof body?.prompt === "string" ? body.prompt : "";
  const images = Array.isArray(body?.images) ? body.images : [];
  const aspectRatio = RATIOS.has(body?.aspectRatio) ? body.aspectRatio : "3:4";
  if (!prompt || prompt.length > MAX_PROMPT) return json({ error: "bad_request", message: "Prompt missing or too long." }, 400);
  if (!images.length || images.length > MAX_IMAGES || !images.every(i => typeof i === "string" && /^[A-Za-z0-9+/=]+$/.test(i))
      || images.reduce((n, i) => n + i.length, 0) > MAX_TOTAL)
    return json({ error: "bad_request", message: "Send 1–6 JPEG images (base64), together under ~4 MB." }, 400);

  const parts = [...images.map(data => ({ inlineData: { mimeType: "image/jpeg", data } })), { text: prompt }];
  const ai = new GoogleGenAI({}); // credentials injected by the AI Gateway
  let lastErr = null;
  for (const model of MODELS) {
    try {
      const res = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts }],
        config: { responseModalities: ["IMAGE", "TEXT"], imageConfig: { aspectRatio, imageSize: "1K" } }
      });
      const out = res?.candidates?.[0]?.content?.parts || [];
      const img = out.find(p => p.inlineData?.data);
      if (!img) {
        const reason = res?.candidates?.[0]?.finishReason || res?.promptFeedback?.blockReason || "";
        const text = out.map(p => p.text || "").join(" ").trim();
        return json({ error: "no_image", message: (text || `The model returned no image ${reason}`).slice(0, 300) }, 422);
      }
      return json({ image: img.inlineData.data, mime: img.inlineData.mimeType || "image/png", model });
    } catch (e) {
      lastErr = e;
      const status = Number(e?.status) || 0;
      if (status === 404 || /not found|not supported|unknown model/i.test(String(e?.message))) continue; // try next model
      break;
    }
  }
  const status = Number(lastErr?.status) || 500;
  return json({ error: status === 429 ? "rate_limited" : "provider_error", message: String(lastErr?.message || lastErr).slice(0, 300) },
    status === 429 ? 429 : 502);
};

export const config = { path: "/api/image" };
