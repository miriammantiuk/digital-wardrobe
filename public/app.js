"use strict";
/* Wardrobe – your digital closet
   Data stays on the device (IndexedDB). AI runs on your own API key:
   Claude (Anthropic), Google Gemini or OpenRouter. Weather from Open-Meteo. */

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const ic = n => `<svg class="i"><use href="#i-${n}"/></svg>`;
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

const CATS = ["Top","Knitwear","Pants","Skirt","Dress","Jacket & Coat","Shoes","Bag","Accessory"];
const FORMAL = ["sporty","casual","smart casual","business","formal"];
const OCC = ["Work","Date","Meeting friends","Dinner","Wedding","Job interview","Sports","Travel","Party","Hiking"];
const WXC = ["Sunny","Partly cloudy","Cloudy","Rain","Snow","Windy","Thunderstorm","Fog"];
const DAYS = ["Today","Tomorrow","Day after"];

const S = { items: [], outfits: [], feedback: [], cat: "All", q: "", pending: [], fullCanvas: null,
  occ: null, wx: null, day: 0, weather: null, wxManual: false, lastResults: null, lastCtx: null };

/* ================= Settings ================= */
const PROVIDERS = {
  netlify:    { label: "Netlify AI (no API key)", model: "", keyUrl: "",
                hint: "Uses Claude through your Netlify project. Costs come from your Netlify credits. Enter the access code from your setup link." },
  anthropic:  { label: "Claude (Anthropic API)", model: "claude-sonnet-5-5", keyUrl: "https://console.anthropic.com/settings/keys",
                hint: "Pay per use. Excellent at recognizing clothes in photos." },
  gemini:     { label: "Google Gemini", model: "gemini-flash-latest", keyUrl: "https://aistudio.google.com/apikey",
                hint: "Has a free tier. On the free tier Google may use your inputs to improve its models." },
  openrouter: { label: "OpenRouter (many models, incl. open source)", model: "", keyUrl: "https://openrouter.ai/keys",
                hint: "Enter a model, e.g. a vision model ending in “:free” from openrouter.ai/models." }
};
const SETTINGS_KEY = "wardrobe.settings";
const DEFAULT_SETTINGS = { provider: "netlify", key: "", code: "", model: "", city: "", units: "metric" };
function getSettings(){
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") }; }
  catch { return { ...DEFAULT_SETTINGS }; }
}
function setSettings(patch){ localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...getSettings(), ...patch })); updateKeyNote(); }
const hasAI = (s = getSettings()) => s.provider === "netlify" ? !!s.code : !!s.key;
function updateKeyNote(){ $("#keyNote").hidden = hasAI(); }
// A setup link like https://…/#code=XXXX connects this device to Netlify AI in one tap.
function readSetupLink(){
  const m = /(?:^|[#&])code=([A-Za-z0-9_-]{6,128})/.exec(location.hash);
  if (!m) return;
  setSettings({ provider: "netlify", code: m[1] });
  history.replaceState(null, "", location.pathname + location.search);
  setTimeout(() => toast("Netlify AI connected on this device"), 300);
}
readSetupLink();
addEventListener("hashchange", readSetupLink);
const imperial = () => getSettings().units === "imperial";
const TU = () => imperial() ? "°F" : "°C";
const WU = () => imperial() ? "mph" : "km/h";

/* ================= Local database ================= */
const idb = (() => {
  let p;
  const open = () => p ||= new Promise((res, rej) => {
    const r = indexedDB.open("wardrobe", 2);
    r.onupgradeneeded = () => { for (const s of ["items","outfits","feedback","profile"]) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: "id" }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const run = async (store, mode, fn) => { const d = await open(); return new Promise((res, rej) => {
    const t = d.transaction(store, mode); const req = fn(t.objectStore(store));
    t.oncomplete = () => res(req?.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); };
  return {
    all: s => run(s, "readonly", st => st.getAll()),
    put: (s, v) => run(s, "readwrite", st => st.put(v)),
    del: (s, id) => run(s, "readwrite", st => st.delete(id)),
    clear: s => run(s, "readwrite", st => st.clear())
  };
})();

/* ================= Helpers ================= */
function toast(t){ const el = $("#toast"); el.textContent = t; el.style.display = "block"; clearTimeout(toast._t); toast._t = setTimeout(() => el.style.display = "none", 3000); }
function status(el, html, spin){ el.innerHTML = html ? `<div class="status">${spin ? '<div class="spin"></div>' : ""}<div>${html}</div></div>` : ""; }
const urls = new Map();
function imgSrc(it){
  if (!it?.blob) return "";
  if (!urls.has(it.id)) urls.set(it.id, URL.createObjectURL(it.blob));
  return urls.get(it.id);
}
function setItemBlob(it, blob){ it.blob = blob; if (urls.has(it.id)) { URL.revokeObjectURL(urls.get(it.id)); urls.delete(it.id); } }
const imgTag = (it, alt = "") => imgSrc(it) ? `<img src="${esc(imgSrc(it))}" alt="${esc(alt)}" loading="lazy">` : "";
function loadImg(src){ return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("img")); i.src = typeof src === "string" ? src : URL.createObjectURL(src); }); }
function draw(src, sx, sy, sw, sh, max){
  const s = Math.min(1, max / Math.max(sw, sh));
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(sw * s)); c.height = Math.max(1, Math.round(sh * s));
  const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height); return c;
}
const blobOf = (c, q = .86) => new Promise(r => c.toBlob(r, "image/jpeg", q));
const blobToDataURL = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
const blobToB64 = async b => (await blobToDataURL(b)).split(",")[1];
// Turns the model's box into [x, y, width, height] as fractions of the photo (0–1).
// Understands named edges {left,top,right,bottom}, Gemini's box_2d [ymin,xmin,ymax,xmax],
// plain corner arrays, and the scales models use: fractions, 0–1000 and pixels.
const FULL = [0, 0, 1, 1];
function normBox(canvas, f){
  const W = canvas.width, H = canvas.height, b = f?.box ?? f?.bbox ?? f?.bbox_2d, num = v => Number(v);
  let l, t, r, btm;
  if (b && !Array.isArray(b) && typeof b === "object") {
    l = num(b.left ?? b.x1 ?? b.xmin ?? b.x); t = num(b.top ?? b.y1 ?? b.ymin ?? b.y);
    r = num(b.right ?? b.x2 ?? b.xmax ?? (b.x != null && b.width != null ? +b.x + +b.width : NaN));
    btm = num(b.bottom ?? b.y2 ?? b.ymax ?? (b.y != null && b.height != null ? +b.y + +b.height : NaN));
  } else if (Array.isArray(f?.box_2d) && f.box_2d.length === 4) {
    [t, l, btm, r] = f.box_2d.map(num);                     // Gemini order
  } else if (Array.isArray(b) && b.length === 4) {
    [l, t, r, btm] = b.map(num);                            // most models: corners
    if (r <= l || btm <= t) { r = l + r; btm = t + btm; }   // was [x, y, width, height]
  } else return FULL;
  if (![l, t, r, btm].every(Number.isFinite)) return FULL;
  if (r < l) [l, r] = [r, l];
  if (btm < t) [t, btm] = [btm, t];
  const max = Math.max(l, t, r, btm), model = (getSettings().model || "").toLowerCase();
  let sx = 1, sy = 1;
  if (max > 1.5) {
    const pixelModel = /qwen-?2(\.5)?-vl/.test(model);       // Qwen 2/2.5 VL answer in pixels
    if (!pixelModel && max <= 1000) { sx = sy = 1000; } else { sx = W; sy = H; }
  }
  l /= sx; r /= sx; t /= sy; btm /= sy;
  l = Math.max(0, Math.min(1, l)); r = Math.max(0, Math.min(1, r)); t = Math.max(0, Math.min(1, t)); btm = Math.max(0, Math.min(1, btm));
  return r - l < .02 || btm - t < .02 ? FULL : [l, t, r - l, btm - t];
}
function cropBox(canvas, nb){
  const W = canvas.width, H = canvas.height;
  let [x, y, w, h] = nb;
  const p = .04; x = Math.max(0, x - p); y = Math.max(0, y - p); w = Math.min(1 - x, w + 2 * p); h = Math.min(1 - y, h + 2 * p);
  return draw(canvas, x * W, y * H, w * W, h * H, 900);
}
function download(blob, name){
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ================= AI providers ================= */
class AppErr extends Error { constructor(msg, code){ super(msg); this.code = code; } }
function httpErr(status, detail){
  if (status === 401 || status === 403) return new AppErr("The API key was rejected. Check it in Settings.", "auth");
  if (status === 429) return new AppErr("The provider’s rate limit was reached. Wait a moment or check your quota.", "limit");
  if (status === 404) return new AppErr("Model not found. Check the model name in Settings.", "model");
  if (status === 402) return new AppErr("No credit left with the provider. Top up or pick a free model.", "credit");
  return new AppErr(`The provider returned an error (${status})${detail ? ": " + detail : ""}.`, "http");
}
function parseJSON(text){
  if (!text) return null;
  const t = text.replace(/```json|```/g, "").trim();
  try { return JSON.parse(t); } catch {}
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch {} }
  return null;
}
async function llm(prompt, imageBlob){
  const s = getSettings();
  if (!hasAI(s)) throw new AppErr(s.provider === "netlify" ? "Enter your access code in Settings first." : "Add an API key in Settings first.", "no_key");
  const model = s.model || PROVIDERS[s.provider]?.model;
  if (!model && s.provider !== "netlify") throw new AppErr("Enter a model in Settings.", "no_model");
  const b64 = imageBlob ? await blobToB64(imageBlob) : null;
  let text = "";
  try {
    if (s.provider === "netlify") {
      const r = await fetch("/api/ai", { method: "POST", headers: { "content-type": "application/json", "x-app-code": s.code },
        body: JSON.stringify({ prompt, image: b64 }) });
      const j = await r.json().catch(() => null);
      if (r.status === 401) throw new AppErr("The access code is wrong. Check it in Settings.", "auth");
      if (r.status === 404) throw new AppErr("Netlify AI isn’t set up for this address yet. Deploy the full project folder (with package.json) to Netlify.", "no_fn");
      if (r.status === 503) throw new AppErr(j?.error === "not_configured" ? "The access code isn’t set up on Netlify yet." : "Netlify AI isn’t active for this project yet.", "inactive");
      if (r.status === 429) throw new AppErr("Netlify AI limit reached. Wait a minute, or check your Netlify credits.", "limit");
      if (!r.ok) throw new AppErr(`Netlify AI returned an error (${r.status})${j?.message ? ": " + j.message : ""}.`, "http");
      text = j?.text || "";
    } else if (s.provider === "anthropic") {
      const content = [];
      if (b64) content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: b64 } });
      content.push({ type: "text", text: prompt });
      const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST",
        headers: { "content-type": "application/json", "x-api-key": s.key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
        body: JSON.stringify({ model, max_tokens: 4096, messages: [{ role: "user", content }] }) });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw httpErr(r.status, j?.error?.message);
      text = (j?.content || []).filter(c => c.type === "text").map(c => c.text).join("");
    } else if (s.provider === "gemini") {
      const parts = [];
      if (b64) parts.push({ inline_data: { mime_type: "image/jpeg", data: b64 } });
      parts.push({ text: prompt });
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.replace(/^models\//, ""))}:generateContent`, { method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": s.key },
        body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { responseMimeType: "application/json" } }) });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw httpErr(r.status, j?.error?.message);
      text = (j?.candidates?.[0]?.content?.parts || []).map(p => p.text || "").join("");
    } else {
      const content = [{ type: "text", text: prompt }];
      if (b64) content.push({ type: "image_url", image_url: { url: "data:image/jpeg;base64," + b64 } });
      const r = await fetch("https://openrouter.ai/api/v1/chat/completions", { method: "POST",
        headers: { "content-type": "application/json", "authorization": "Bearer " + s.key, "X-Title": "Wardrobe" },
        body: JSON.stringify({ model, messages: [{ role: "user", content }] }) });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw httpErr(r.status, j?.error?.message);
      text = j?.choices?.[0]?.message?.content || "";
    }
  } catch (e) {
    if (e instanceof AppErr) throw e;
    throw new AppErr("Couldn’t reach the AI provider. Check your internet connection.", "network");
  }
  const out = parseJSON(text);
  if (!out) throw new AppErr("The AI’s answer wasn’t in the expected format. Try again.", "bad_json");
  return out;
}

/* ================= Image AI: product photos & try-on ================= */
const canImageAI = (s = getSettings()) => (s.provider === "netlify" && !!s.code) || (s.provider === "gemini" && !!s.key);
const b64ToBlob = (b64, mime) => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type: mime || "image/png" }); };
async function jpegB64(blob, max){ const img = await loadImg(blob); const c = draw(img, 0, 0, img.naturalWidth, img.naturalHeight, max); return blobToB64(await blobOf(c, .88)); }
async function imageAI(prompt, blobs, aspectRatio = "3:4"){
  const s = getSettings();
  if (!canImageAI(s)) throw new AppErr("Product photos and try-on need Netlify AI (or a Gemini key). Switch in Settings.", "no_image_ai");
  const images = [];
  for (const [i, b] of blobs.entries()) images.push(await jpegB64(b, i === 0 && blobs.length > 1 ? 1280 : 900));
  try {
    if (s.provider === "netlify") {
      const r = await fetch("/api/image", { method: "POST", headers: { "content-type": "application/json", "x-app-code": s.code }, body: JSON.stringify({ prompt, images, aspectRatio }) });
      const j = await r.json().catch(() => null);
      if (r.status === 401) throw new AppErr("The access code is wrong. Check it in Settings.", "auth");
      if (r.status === 404) throw new AppErr("The image feature isn’t deployed yet. Upload the latest project folder to Netlify.", "no_fn");
      if (r.status === 422) throw new AppErr("The image model declined this picture. Try another photo." + (j?.message ? ` (${j.message})` : ""), "refused");
      if (r.status === 429) throw new AppErr("Netlify AI limit reached. Wait a minute, or check your Netlify credits.", "limit");
      if (!r.ok) throw new AppErr(`Image generation failed (${r.status})${j?.message ? ": " + j.message : ""}.`, "http");
      return b64ToBlob(j.image, j.mime);
    }
    // Gemini with your own key
    for (const model of ["gemini-3.1-flash-image-preview", "gemini-2.5-flash-image"]) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": s.key },
        body: JSON.stringify({ contents: [{ role: "user", parts: [...images.map(data => ({ inline_data: { mime_type: "image/jpeg", data } })), { text: prompt }] }],
          generationConfig: { responseModalities: ["IMAGE", "TEXT"], imageConfig: { aspectRatio } } }) });
      const j = await r.json().catch(() => null);
      if (r.status === 404) continue;
      if (!r.ok) throw httpErr(r.status, j?.error?.message);
      const part = (j?.candidates?.[0]?.content?.parts || []).find(p => p.inlineData || p.inline_data);
      if (!part) throw new AppErr("The image model declined this picture. Try another photo.", "refused");
      const d = part.inlineData || part.inline_data;
      return b64ToBlob(d.data, d.mimeType || d.mime_type);
    }
    throw new AppErr("No image model is available for your Gemini key.", "model");
  } catch (e) {
    if (e instanceof AppErr) throw e;
    throw new AppErr("Couldn’t reach the image service. Check your internet connection.", "network");
  }
}
const describeItem = it => [it.color, it.material, it.pattern && it.pattern !== "solid" ? it.pattern : "", it.name].filter(Boolean).join(" ");
const STUDIO_PROMPT = it => `This photo shows a ${describeItem(it)} (${it.category}). It may be crumpled, folded, rotated, partly hidden or worn by a person.
Create a professional online-shop product photo of exactly this item:
- the item alone, straightened and neatly laid out (or on an invisible ghost mannequin for tops, dresses and jackets), front view, centered, wrinkle-free
- pure white background, soft even studio light, a subtle natural shadow
- keep the exact color, fabric, texture, pattern, print, logos, buttons, stitching and proportions; do not invent or remove details
- no person, no body parts, no hanger, no props, no text
Portrait format, the whole item visible with some margin.`;
const TRYON_PROMPT = pieces => `The first image shows a person. The other ${pieces.length === 1 ? "image shows a clothing item" : pieces.length + " images show clothing items"}: ${pieces.map((p, i) => `image ${i + 2}: ${describeItem(p)} (${p.category})`).join("; ")}.
Create a photorealistic photo of the SAME person wearing ${pieces.length === 1 ? "this item" : "these items together as one outfit"}.
- keep the person’s face, identity, hair, skin tone, body shape, pose and the background unchanged
- ${pieces.length === 1 ? "replace only the matching part of their current outfit; keep the rest" : "replace their current clothes with these items; keep anything not covered by them plausible and neutral"}
- keep each item’s exact color, fabric, pattern, print, logos and details, with a natural fit, drape and folds for this body
- natural lighting matching the original photo, full body visible, no text`;

const busy = new Set();     // item ids with a product photo being made
async function makeProductPhoto(it, quiet){
  if (busy.has(it.id)) return;
  busy.add(it.id); renderRack();
  try {
    const src = it.origBlob || it.blob;
    const out = await imageAI(STUDIO_PROMPT(it), [src], "3:4");
    if (!it.origBlob) it.origBlob = it.blob;
    setItemBlob(it, out); it.studio = true;
    await idb.put("items", it);
    if (!quiet) toast("Product photo ready");
    return true;
  } catch (e) { toast(e.message || "Product photo failed"); return false; }
  finally { busy.delete(it.id); renderRack(); renderSaved(); }
}
async function makeProductPhotos(items){
  let n = 0;
  for (const it of items) { toast(`Creating product photo ${++n} of ${items.length} …`); if (!(await makeProductPhoto(it, true))) break; }
  if (n) toast(items.length === 1 ? "Product photo ready" : "Product photos ready");
}

/* --- try-on --- */
async function getMe(){ try { return (await idb.all("profile")).find(r => r.id === "me")?.blob || null; } catch { return null; } }
function askForMe(then){
  openSheet(`<h2>Your try-on photo</h2>
    <p class="small muted">Upload one full-body photo of yourself: standing, facing the camera, good light, fitted clothes. It stays on this device and is only sent to the image AI when you try something on.</p>
    <div class="row" style="margin-top:16px">
      <label class="btn">${ic("camera")}Take photo<input type="file" accept="image/*" capture="user" id="meCam" hidden></label>
      <label class="btn ghost">${ic("gallery")}Choose photo<input type="file" accept="image/*" id="meGal" hidden></label>
    </div>
    <p class="small muted" style="margin-top:14px">Only use photos of yourself, or of people who agreed.</p>`);
  const onPick = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const img = await loadImg(f); const c = draw(img, 0, 0, img.naturalWidth, img.naturalHeight, 1600);
      await idb.put("profile", { id: "me", blob: await blobOf(c, .9), updatedAt: Date.now() }); toast("Photo saved"); then?.(); }
    catch { toast("This picture can’t be opened. Use a JPEG or PNG photo."); }
  };
  $("#meCam").onchange = onPick; $("#meGal").onchange = onPick;
}
async function tryOn(itemIds, look){
  const byId = new Map(S.items.map(i => [i.id, i]));
  const pieces = itemIds.map(id => byId.get(id)).filter(p => p?.blob).slice(0, 5);
  if (!pieces.length) { toast("These items are no longer in your closet"); return; }
  if (!canImageAI()) { toast("Try-on needs Netlify AI (or a Gemini key). Switch in Settings."); return; }
  const me = await getMe();
  if (!me) { askForMe(() => tryOn(itemIds, look)); return; }
  openSheet(`<h2>Trying on …</h2><div class="status"><div class="spin"></div><div>Dressing you in ${pieces.length === 1 ? esc(pieces[0].name) : pieces.length + " pieces"}. This takes about 10–30 seconds.</div></div>`);
  try {
    const out = await imageAI(TRYON_PROMPT(pieces), [me, ...pieces.map(p => p.blob)], "3:4");
    const url = URL.createObjectURL(out);
    openSheet(`<h2>${esc(look?.title || pieces[0].name)}</h2>
      <div class="tryon"><img src="${url}" alt="You wearing ${esc(pieces.map(p => p.name).join(", "))}"></div>
      <p class="small muted" style="margin:10px 0 0">AI preview. Fit and small details can differ from reality.</p>
      <div class="row" style="margin-top:14px">
        ${look?.id ? `<button class="btn" id="toKeep">${ic("bookmark")}Keep with look</button>` : ""}
        <button class="btn ghost" id="toShare">${ic("share")}Share</button>
        <button class="btn ghost" id="toAgain">${ic("spark")}Again</button>
      </div>`);
    $("#toShare").onclick = async () => {
      const file = new File([out], "try-on.png", { type: out.type || "image/png" });
      try { if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: look?.title || "Try-on" }); else { download(out, "try-on.png"); toast("Image downloaded"); } }
      catch (e) { if (e?.name !== "AbortError") { download(out, "try-on.png"); toast("Image downloaded"); } }
    };
    $("#toAgain").onclick = () => tryOn(itemIds, look);
    if (look?.id) $("#toKeep").onclick = async () => {
      const rec = S.outfits.find(o => o.id === look.id); if (!rec) return;
      rec.tryOn = out; await idb.put("outfits", rec); renderSaved(); toast("Kept with the look"); closeSheet();
    };
  } catch (e) {
    openSheet(`<h2>Try-on didn’t work</h2><div class="status">${esc(e.message || "Something went wrong.")}</div><div class="row"><button class="btn ghost" data-close>Close</button></div>`);
  }
}

/* ================= Weather (Open-Meteo) ================= */
function wmo(c){
  if (c === 0) return "Sunny"; if (c <= 2) return "Partly cloudy"; if (c === 3) return "Cloudy";
  if (c <= 48) return "Fog"; if (c <= 67 || (c >= 80 && c <= 82)) return "Rain";
  if (c <= 77 || c === 85 || c === 86) return "Snow"; return "Thunderstorm";
}
async function geocode(name){
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=en&format=json`);
  if (!r.ok) throw new AppErr("The location service isn’t responding. Set the weather yourself below.", "geo");
  const j = await r.json();
  if (!j.results?.length) throw new AppErr(`Couldn’t find “${name}”. Check the spelling.`, "geo");
  const g = j.results[0];
  return { lat: g.latitude, lon: g.longitude, label: g.name, gps: false };
}
function here(){
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new AppErr("This device doesn’t support location.", "geo"));
    navigator.geolocation.getCurrentPosition(
      p => res({ lat: p.coords.latitude, lon: p.coords.longitude, label: "your location", gps: true }),
      () => rej(new AppErr("Location access is off. Enter a city or allow location access.", "geo")),
      { timeout: 10000, maximumAge: 600000 });
  });
}
let lastLoc = null;
async function loadWeather(useGps){
  const card = $("#wxCard");
  const city = $("#city").value.trim();
  if (!useGps && !city) { card.innerHTML = ""; S.weather = null; return; }
  status(card, "Loading weather …", true);
  try {
    const loc = useGps ? await here() : (lastLoc && !lastLoc.gps && lastLoc.query === city ? lastLoc : { ...(await geocode(city)), query: city });
    lastLoc = loc;
    if (!useGps) setSettings({ city });
    const units = imperial() ? "&temperature_unit=fahrenheit&wind_speed_unit=mph" : "";
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max&timezone=auto&forecast_days=3${units}`);
    if (!r.ok) throw new AppErr("The weather service isn’t responding. Set the weather yourself below.", "wx");
    const d = (await r.json()).daily, i = S.day;
    S.weather = { label: loc.label, gps: loc.gps, day: DAYS[i], cond: wmo(d.weather_code[i]),
      min: Math.round(d.temperature_2m_min[i]), max: Math.round(d.temperature_2m_max[i]),
      rain: d.precipitation_probability_max?.[i] ?? null, wind: Math.round(d.wind_speed_10m_max[i]), tu: TU(), wu: WU() };
    const windy = imperial() ? 25 : 40;
    if (S.weather.wind >= windy && !["Rain","Snow","Thunderstorm"].includes(S.weather.cond)) S.weather.cond = "Windy";
    S.wx = S.weather.cond; S.wxManual = false;
    setTempSlider(S.weather.max); renderWxChips(); renderWxCard();
  } catch (e) {
    S.weather = null;
    status(card, esc(e instanceof AppErr ? e.message : "Couldn’t load the weather. Set it yourself below."));
  }
}
function renderWxCard(){
  const w = S.weather; if (!w) { renderCtx(); return; }
  $("#wxCard").innerHTML = `<div class="wxcard"><div class="t">${w.min}–${w.max}°</div><div class="d"><strong>${esc(w.cond)}</strong> ${esc(w.day.toLowerCase())} in ${esc(w.label)}<br>
    <span class="muted">${w.rain != null ? `${w.rain}% chance of rain, ` : ""}wind up to ${w.wind} ${w.wu}</span></div></div>`;
  renderCtx();
}
// The dark chips under the question summarize what the stylist will take into account.
function renderCtx(){
  const el = $("#ctxRow"); if (!el) return;
  const w = S.weather, chips = [];
  if (w && !S.wxManual) chips.push(["cloud", `${w.max}° · ${w.cond}`]);
  else if (S.wxManual) chips.push(["cloud", `${$("#temp").value}° · ${S.wx || "Weather"}`]);
  else chips.push(["cloud", "Add weather", true]);
  const occ = $("#occFree").value.trim() || S.occ;
  chips.push(["bag", occ || "Add occasion", !occ]);
  const place = $("#place").value.trim() || (w && !w.gps ? w.label : w ? "Near me" : "");
  if (place) chips.push(["pin", place]);
  el.innerHTML = chips.map(([i, t, empty]) => `<button class="ctx ${empty ? "empty-ctx" : ""}" data-open-ctx>${ic(i)}${esc(t)}</button>`).join("");
}
document.addEventListener("click", e => { if (e.target.closest("[data-open-ctx]")) { const d = $("#ctxPanel"); d.open = true; d.scrollIntoView({ behavior: "smooth", block: "start" }); } });
function setTempSlider(v){
  const t = $("#temp");
  if (imperial()) { t.min = 14; t.max = 100; } else { t.min = -10; t.max = 38; }
  if (v != null) t.value = v;
  $("#tempOut").textContent = t.value + " " + TU();
}
function weatherText(){
  if (S.weather && !S.wxManual) { const w = S.weather;
    return `${w.cond}, ${w.min} to ${w.max} ${w.tu}${w.rain != null ? `, ${w.rain}% chance of rain` : ""}, wind up to ${w.wind} ${w.wu} (${w.day}, ${w.label})`; }
  return `${S.wx || "not specified"}, around ${$("#temp").value} ${TU()}`;
}

/* ================= Navigation & chips ================= */
function go(v){
  for (const s of ["schrank","add","find","saved"]) $("#v-" + s).hidden = s !== v;
  $("#pageTitle").textContent = $("#v-" + v).dataset.title || "Closet";
  document.querySelectorAll("nav.tabs button").forEach(b => b.dataset.go === v ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  scrollTo(0, 0);
  if (v === "find" && !S.weather && $("#city").value.trim()) loadWeather(false);
}
document.addEventListener("click", e => {
  const g = e.target.closest("[data-go]"); if (g) go(g.dataset.go);
  const st = e.target.closest("[data-open-settings]"); if (st) { e.preventDefault(); openSettings(); }
});
function chipGroup(el, values, get, set, toggle = true){
  el.innerHTML = values.map(v => `<button class="chip" aria-pressed="${get() === v}" data-v="${esc(v)}">${esc(v)}</button>`).join("");
  el.onclick = e => { const b = e.target.closest(".chip"); if (!b) return; set(toggle && get() === b.dataset.v ? null : b.dataset.v); chipGroup(el, values, get, set, toggle); };
}
const renderWxChips = () => chipGroup($("#wxChips"), WXC, () => S.wx, v => { S.wx = v; S.wxManual = true; renderCtx(); });
const renderCatChips = () => chipGroup($("#catChips"), ["All", ...(S.items.some(i => i.review) ? ["New"] : []), ...CATS], () => S.cat, v => { S.cat = v; renderRack(); }, false);
renderCatChips();
chipGroup($("#occChips"), OCC, () => S.occ, v => { S.occ = v; renderCtx(); });
chipGroup($("#dayChips"), DAYS, () => DAYS[S.day], v => {
  S.day = DAYS.indexOf(v);
  if (S.weather?.gps) loadWeather(true); else if ($("#city").value.trim()) loadWeather(false);
}, false);
renderWxChips();
setTempSlider(getSettings().units === "imperial" ? 61 : 16);
$("#temp").oninput = e => { $("#tempOut").textContent = e.target.value + " " + TU(); S.wxManual = true; renderCtx(); };
for (const id of ["occFree", "place"]) $("#" + id).addEventListener("input", () => renderCtx());
$("#q").oninput = e => { S.q = e.target.value.trim().toLowerCase(); renderRack(); };
$("#city").value = getSettings().city;
$("#city").addEventListener("change", () => loadWeather(false));
$("#city").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); $("#city").blur(); } });
$("#locBtn").onclick = () => { $("#city").value = ""; loadWeather(true); };

/* ================= Closet ================= */
function itemScore(id){ let s = 0; for (const f of S.feedback) if ((f.itemIds || []).includes(id)) s += f.vote; return s; }
function renderRack(){
  const all = S.items;
  $("#count").textContent = all.length + (all.length === 1 ? " Item" : " Items");
  const favs = all.filter(it => itemScore(it.id) >= 2).length;
  $("#favCount").hidden = !favs; $("#favCount").textContent = favs + (favs === 1 ? " favorite" : " favorites");
  const nNew = all.filter(i => i.review).length;
  $("#reviewAll").hidden = !nNew;
  if (S.cat === "New" && !nNew) S.cat = "All";
  if (!!$('#catChips [data-v="New"]') !== !!nNew) renderCatChips();
  const list = all.filter(it => (S.cat === "All" || (S.cat === "New" ? it.review : it.category === S.cat)) &&
    (!S.q || [it.name, it.category, it.color, it.material, it.pattern, it.formality, ...(it.tags || []), it.notes].join(" ").toLowerCase().includes(S.q)));
  $("#rackEmpty").hidden = all.length > 0;
  $("#rack").innerHTML = list.map(it => `
    <button class="gcard" data-id="${esc(it.id)}">
      <div class="ph ${it.studio ? "studio" : ""}">${imgTag(it)}${itemScore(it.id) >= 2 ? `<span class="fav" aria-label="Favorite">${ic("heart")}</span>` : ""}${it.review ? `<span class="new">New</span>` : ""}${busy.has(it.id) ? `<span class="busy"><span class="spin"></span>Product photo …</span>` : ""}</div>
      <div class="meta"><span class="label">${esc([it.category, it.color].filter(Boolean).join(" • "))}</span></div>
      <div class="nm">${esc(it.name || "Untitled")}</div>
    </button>`).join("") || (all.length ? `<p class="muted small" style="grid-column:1/-1">Nothing matches this filter.</p>` : "");
}
$("#rack").onclick = e => { const t = e.target.closest(".gcard"); if (t) openItem(t.dataset.id); };

function itemForm(it, p){
  const opt = (arr, v) => arr.map(a => `<option ${a === v ? "selected" : ""}>${esc(a)}</option>`).join("");
  return `
    <label class="f" for="${p}name">Name</label><input class="input" id="${p}name" value="${esc(it.name)}">
    <div class="grid2">
      <div><label class="f" for="${p}cat">Category</label><select class="input" id="${p}cat">${opt(CATS, it.category)}</select></div>
      <div><label class="f" for="${p}formality">Style</label><select class="input" id="${p}formality">${opt(FORMAL, it.formality)}</select></div>
      <div><label class="f" for="${p}color">Color</label><input class="input" id="${p}color" value="${esc(it.color)}"></div>
      <div><label class="f" for="${p}material">Material</label><input class="input" id="${p}material" value="${esc(it.material)}"></div>
      <div><label class="f" for="${p}warmth">Warmth (1–5)</label><input class="input" type="number" min="1" max="5" id="${p}warmth" value="${esc(it.warmth || 3)}"></div>
      <div><label class="f" for="${p}waterproof">Rainproof</label><select class="input" id="${p}waterproof"><option value="0">no</option><option value="1" ${it.waterproof ? "selected" : ""}>yes</option></select></div>
    </div>
    <label class="f" for="${p}tags">Keywords</label><input class="input" id="${p}tags" value="${esc((it.tags || []).join(", "))}" placeholder="e.g. oversized, favorite">
    <label class="f" for="${p}notes">Note</label><textarea class="input" id="${p}notes">${esc(it.notes || "")}</textarea>`;
}
function readForm(p){
  const v = id => $("#" + p + id).value.trim();
  return { name: v("name"), category: v("cat"), formality: v("formality"), color: v("color"), material: v("material"),
    warmth: Math.min(5, Math.max(1, parseInt(v("warmth")) || 3)), waterproof: v("waterproof") === "1",
    tags: v("tags").split(",").map(s => s.trim()).filter(Boolean), notes: v("notes") };
}
function openItem(id){
  const it = S.items.find(i => i.id === id); if (!it) return;
  let u = 0, d = 0; for (const f of S.feedback) if ((f.itemIds || []).includes(id)) f.vote > 0 ? u++ : d++;
  openSheet(`
    ${imgSrc(it) ? `<div class="hero">${imgTag(it)}</div>` : ""}
    <div class="row" style="margin-top:12px">
      <button class="btn soft" id="eStudio">${ic("spark")}${it.studio ? "New product photo" : "Make product photo"}</button>
      ${it.origBlob ? `<button class="btn ghost" id="eSwap">${it.studio ? "Show original" : "Show product photo"}</button>` : ""}
      <button class="btn soft" id="eTry">${ic("hanger")}Try on me</button>
    </div>
    ${u + d ? `<p class="small muted" style="margin:10px 0 0">In ${u} liked and ${d} disliked ${u + d === 1 ? "outfit" : "outfits"}.</p>` : ""}
    ${itemForm(it, "e_")}
    <div class="row" style="margin-top:18px">
      <button class="btn" id="eSave">Save changes</button>
      <button class="btn ghost" data-close>Close</button>
      <button class="btn danger" id="eDel" style="margin-left:auto">Delete</button>
    </div>`);
  $("#eStudio").onclick = async () => {
    if (!canImageAI()) { toast("Product photos need Netlify AI (or a Gemini key). Switch in Settings."); return; }
    $("#eStudio").disabled = true; $("#eStudio").innerHTML = `<span class="spin"></span>Creating …`;
    if (await makeProductPhoto(it)) openItem(id); else $("#eStudio").disabled = false;
  };
  if ($("#eSwap")) $("#eSwap").onclick = async () => {
    const cur = it.blob; setItemBlob(it, it.origBlob); it.origBlob = cur; it.studio = !it.studio;
    await idb.put("items", it); renderRack(); renderSaved(); openItem(id);
  };
  $("#eTry").onclick = () => tryOn([id], null);
  $("#eSave").onclick = async () => {
    Object.assign(it, readForm("e_")); delete it.review;
    try { await idb.put("items", it); renderRack(); toast("Saved"); closeSheet(); } catch { toast("Couldn’t save"); }
  };
  $("#eDel").onclick = async () => {
    if (!confirm(`Delete “${it.name}”?`)) return;
    await idb.del("items", id); S.items = S.items.filter(i => i.id !== id);
    if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); }
    renderRack(); renderSaved(); toast("Deleted"); closeSheet();
  };
}
function openSheet(html){ $("#sheetBody").innerHTML = html; $("#sheet").classList.add("open"); }
function closeSheet(){ $("#sheet").classList.remove("open"); }
$("#sheet").onclick = e => { if (e.target.id === "sheet" || e.target.closest("[data-close]")) closeSheet(); };
document.addEventListener("keydown", e => { if (e.key === "Escape") closeSheet(); });

/* ================= Add items ================= */
$("#camIn").onchange = e => { const f = e.target.files[0]; e.target.value = ""; if (f) handlePhoto(f); };
$("#galIn").onchange = e => { const f = e.target.files[0]; e.target.value = ""; if (f) handlePhoto(f); };

const ANALYZE_PROMPT = `You are helping build a digital closet. The photo shows either a single item or several items (laid out, in a pile, or worn by a person).
Find EVERY visible piece of clothing, every pair of shoes, every bag and every clear accessory (belt, scarf, hat, sunglasses, jewelry). Ignore people, skin, furniture and background. A pair of shoes counts as ONE item.
Reply with ONLY JSON in exactly this shape, no other text:
{"items":[{"name":"short English name, e.g. Light-blue oversized denim jacket","category":"Top|Knitwear|Pants|Skirt|Dress|Jacket & Coat|Shoes|Bag|Accessory","color":"main color(s)","material":"likely material","pattern":"solid|striped|checked|floral|patterned","formality":"sporty|casual|smart casual|business|formal","warmth":3,"waterproof":false,"season":["spring","summer","fall","winter"],"tags":["2-4 short keywords about cut/style"],"box":{"left":120,"top":80,"right":460,"bottom":610}}]}
"warmth": 1 = very light to 5 = very warm.
"box": the item's bounding box as integers on a 0–1000 scale, where 0,0 is the top-left corner of the photo and 1000,1000 the bottom-right corner. "left"/"right" are horizontal edges, "top"/"bottom" vertical edges. Make it tight around the item only (for worn clothes: just that garment, not the whole person).`;

async function handlePhoto(file){
  const st = $("#addStatus");
  $("#pending").innerHTML = ""; $("#pendingActions").hidden = true;
  let img; try { img = await loadImg(file); } catch { status(st, "This picture can’t be opened. Use a JPEG or PNG photo."); return; }
  const full = draw(img, 0, 0, img.naturalWidth, img.naturalHeight, 1568);
  S.fullCanvas = full;
  $("#photoPrev").hidden = false; $("#capHint").hidden = true; $("#boxes").innerHTML = ""; $("#foundBadge").hidden = true;
  $("#photoPrev img").src = full.toDataURL("image/jpeg", .8);
  if (!hasAI()) { status(st, `Without AI you fill in the details and drag the box yourself. <a href="#" data-open-settings>Connect AI</a>`); manualPending(); return; }
  status(st, "The AI is looking for the individual items …", true);
  try {
    const res = await llm(ANALYZE_PROMPT, await blobOf(full));
    const found = (Array.isArray(res?.items) ? res.items : []).filter(i => i && i.name);
    if (!found.length) { status(st, "No clothing was recognized in this photo. Try a brighter photo or fill in the item yourself."); manualPending(); return; }
    S.pending = found.map(f => ({
      meta: { name: String(f.name), category: CATS.includes(f.category) ? f.category : "Top", color: String(f.color || ""), material: String(f.material || ""),
              pattern: String(f.pattern || ""), formality: FORMAL.includes(f.formality) ? f.formality : "casual", warmth: Math.min(5, Math.max(1, Number(f.warmth) || 3)),
              waterproof: !!f.waterproof, season: Array.isArray(f.season) ? f.season.map(String) : [], tags: Array.isArray(f.tags) ? f.tags.map(String) : [] },
      nbox: normBox(full, f), include: true, useFull: false })).map(p => ({ ...p, canvas: cropBox(full, p.nbox) }));
    S.activeBox = 0;
    status(st, `Check names and crops. If a crop is off, tap its box on the photo, then drag it or its corners.`);
    renderPending();
  } catch (e) { status(st, esc(e.message || "Recognition failed.")); manualPending(); }
}
function manualPending(){
  const nbox = [.1, .1, .8, .8];
  S.pending = [{ meta: { name: "", category: "Top", color: "", material: "", pattern: "", formality: "casual", warmth: 3, waterproof: false, tags: [], season: [] },
    nbox, canvas: cropBox(S.fullCanvas, nbox), include: true, useFull: false }];
  S.activeBox = 0;
  renderPending();
}
function renderPending(){
  $("#pending").innerHTML = S.pending.map((p, i) => {
    const c = p.useFull || !p.canvas ? S.fullCanvas : p.canvas;
    return `<article class="pcard ${p.include ? "" : "off"}" data-i="${i}">
      <div class="ph"><img alt="" src="${c.toDataURL("image/jpeg", .75)}"><span class="num">${i + 1}</span>
        <label class="inc" aria-label="Include item ${i + 1}">${ic("check")}<input type="checkbox" data-k="include" ${p.include ? "checked" : ""}></label></div>
      <input class="input nmi" data-k="name" value="${esc(p.meta.name)}" placeholder="Name, e.g. White sneakers" aria-label="Name">
      <select class="input" data-k="category" aria-label="Category">${CATS.map(c => `<option ${c === p.meta.category ? "selected" : ""}>${c}</option>`).join("")}</select>
      <div class="tags">${[p.meta.color, p.meta.material, p.meta.formality].filter(Boolean).map(t => `<span>${esc(t)}</span>`).join("")}</div>
      ${p.canvas ? `<label class="tiny"><input type="checkbox" data-k="useFull" ${p.useFull ? "checked" : ""}> Use whole photo</label>` : ""}
    </article>`;
  }).join("");
  const n = S.pending.filter(p => p.include).length, boxed = S.pending.filter(p => p.nbox);
  if (!(S.activeBox in S.pending)) S.activeBox = 0;
  $("#boxes").innerHTML = S.pending.map((p, i) => p.nbox && p.include ? `<div class="bbox ${i === S.activeBox ? "on" : ""}" data-box="${i}" role="button" tabindex="0" style="left:${p.nbox[0] * 100}%;top:${p.nbox[1] * 100}%;width:${p.nbox[2] * 100}%;height:${p.nbox[3] * 100}%" aria-label="Item ${i + 1}: drag to move, drag corners to resize"><span><b>${i + 1}</b>${esc(p.meta.category)}</span>${i === S.activeBox ? '<i class="h nw" data-h="nw"></i><i class="h ne" data-h="ne"></i><i class="h sw" data-h="sw"></i><i class="h se" data-h="se"></i>' : ""}</div>` : "").join("");
  document.querySelectorAll(".pcard").forEach(c => c.classList.toggle("active", +c.dataset.i === S.activeBox));
  $("#foundBadge").hidden = !boxed.length; $("#foundBadge").textContent = `${boxed.length} ${boxed.length === 1 ? "piece" : "pieces"} found`;
  $("#pendCount").textContent = S.pending.length;
  $("#saveLabel").textContent = n > 1 ? `Save ${n} items to closet` : "Save to closet";
  $("#pendingActions").hidden = !S.pending.length; $("#savePending").hidden = !S.pending.length;
  $("#studioOpt").hidden = !S.pending.length || !canImageAI();
}
// Tap a box to select it; drag the selected box to move it, drag a corner to resize. The crop updates on release.
function selectBox(i, scroll){
  S.activeBox = i; renderPending();
  if (scroll) $(`.pcard[data-i="${i}"]`)?.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" });
}
let drag = null;
$("#boxes").addEventListener("pointerdown", e => {
  const el = e.target.closest("[data-box]"); if (!el) return;
  const i = +el.dataset.box;
  if (i !== S.activeBox) { selectBox(i, true); return; }
  const rect = $("#boxes").getBoundingClientRect();
  drag = { i, el, h: e.target.dataset.h || "move", x0: e.clientX, y0: e.clientY, b0: [...S.pending[i].nbox], rect, moved: false };
  el.setPointerCapture(e.pointerId); e.preventDefault();
});
$("#boxes").addEventListener("pointermove", e => {
  if (!drag) return;
  const dx = (e.clientX - drag.x0) / drag.rect.width, dy = (e.clientY - drag.y0) / drag.rect.height;
  if (Math.abs(dx) + Math.abs(dy) > .003) drag.moved = true;
  let [x, y, w, h] = drag.b0; const min = .05, cl = v => Math.max(0, Math.min(1, v));
  if (drag.h === "move") { x = cl(Math.min(x + dx, 1 - w)); y = cl(Math.min(y + dy, 1 - h)); }
  else {
    let l = x, t = y, r = x + w, b = y + h;
    if (drag.h.includes("w")) l = cl(Math.min(l + dx, r - min)); else r = cl(Math.max(r + dx, l + min));
    if (drag.h.includes("n")) t = cl(Math.min(t + dy, b - min)); else b = cl(Math.max(b + dy, t + min));
    x = l; y = t; w = r - l; h = b - t;
  }
  S.pending[drag.i].nbox = [x, y, w, h];
  Object.assign(drag.el.style, { left: x * 100 + "%", top: y * 100 + "%", width: w * 100 + "%", height: h * 100 + "%" });
});
const endDrag = () => {
  if (!drag) return;
  const p = S.pending[drag.i], moved = drag.moved; drag = null;
  if (moved) { p.canvas = cropBox(S.fullCanvas, p.nbox); p.useFull = false; renderPending(); }
};
$("#boxes").addEventListener("pointerup", endDrag);
$("#boxes").addEventListener("pointercancel", endDrag);
$("#pending").addEventListener("click", e => {
  if (e.target.closest("input,select,label")) return;
  const c = e.target.closest(".pcard"); if (c && +c.dataset.i !== S.activeBox) selectBox(+c.dataset.i, false);
});
$("#pending").addEventListener("input", e => {
  const card = e.target.closest(".pcard"); if (!card) return; const p = S.pending[card.dataset.i]; const k = e.target.dataset.k;
  if (k === "include" || k === "useFull") { p[k] = e.target.checked; renderPending(); } else if (k) p.meta[k] = e.target.value;
});
$("#discardPending").onclick = resetAdd;
function resetAdd(){ S.pending = []; S.fullCanvas = null; $("#pending").innerHTML = ""; $("#boxes").innerHTML = ""; $("#pendingActions").hidden = true; $("#savePending").hidden = true;
  $("#photoPrev").hidden = true; $("#capHint").hidden = false; status($("#addStatus"), ""); }
$("#savePending").onclick = async () => {
  const todo = S.pending.filter(p => p.include);
  if (!todo.length) { toast("Select at least one item"); return; }
  const btn = $("#savePending"); btn.disabled = true;
  let ok = 0;
  for (const p of todo) {
    const c = p.useFull || !p.canvas ? S.fullCanvas : p.canvas;
    const item = { id: newId(), ...p.meta, name: p.meta.name || p.meta.category, createdAt: Date.now(),
      blob: await blobOf(draw(c, 0, 0, c.width, c.height, 900)) };
    try { await idb.put("items", item); S.items.unshift(item); ok++; }
    catch { toast("Your device storage is full. Delete some old items."); break; }
  }
  btn.disabled = false;
  const fresh = S.items.slice(0, ok), auto = $("#autoStudio")?.checked && canImageAI();
  resetAdd(); renderRack();
  toast(`${ok} ${ok === 1 ? "item" : "items"} added to your closet`);
  go("schrank");
  if (auto && fresh.length) makeProductPhotos(fresh);
};

/* ================= Bulk import ================= */
// Pick many photos at once: each is analyzed, every detected piece is cropped and saved
// straight away, marked "New" so it can be checked later.
let bulkRun = null;
function bulkUI(done, total, found, note){
  $("#bulkBar").style.width = (total ? done / total * 100 : 0) + "%";
  $("#bulkText").textContent = `${done} of ${total} photos · ${found} ${found === 1 ? "item" : "items"} found${note ? " · " + note : ""}`;
}
async function bulkImport(files){
  files = [...files].filter(f => f.type.startsWith("image/") || /\.(jpe?g|png|heic|webp)$/i.test(f.name));
  if (!files.length) return;
  if (!hasAI()) { toast("Bulk import needs AI. Connect it in Settings."); return; }
  if (bulkRun) { toast("An import is already running"); return; }
  go("add"); resetAdd();
  const run = bulkRun = { stop: false };
  $("#capHint").hidden = true; $("#bulk").hidden = false;
  $("#bulkThumbs").innerHTML = files.map((_, i) => `<span class="wait" id="bt${i}"></span>`).join("");
  let wake = null; try { wake = await navigator.wakeLock?.request("screen"); } catch {}
  let found = 0, failed = 0, done = 0;
  bulkUI(0, files.length, 0);
  for (const [i, file] of files.entries()) {
    if (run.stop) break;
    const cell = $("#bt" + i);
    try {
      const img = await loadImg(file);
      const full = draw(img, 0, 0, img.naturalWidth, img.naturalHeight, 1568);
      cell.innerHTML = `<img alt="" src="${draw(full, 0, 0, full.width, full.height, 120).toDataURL("image/jpeg", .7)}">`; cell.className = "";
      let res;
      for (let attempt = 0; ; attempt++) {
        try { res = await llm(ANALYZE_PROMPT, await blobOf(full)); break; }
        catch (e) {
          if (e.code === "limit" && attempt < 2) { bulkUI(done, files.length, found, "waiting for the rate limit …"); await new Promise(r => setTimeout(r, 20000)); continue; }
          throw e;
        }
      }
      const pieces = (Array.isArray(res?.items) ? res.items : []).filter(f => f && f.name);
      for (const f of pieces) {
        const nbox = normBox(full, f), c = cropBox(full, nbox);
        const item = { id: newId(), name: String(f.name), category: CATS.includes(f.category) ? f.category : "Top", color: String(f.color || ""), material: String(f.material || ""),
          pattern: String(f.pattern || ""), formality: FORMAL.includes(f.formality) ? f.formality : "casual", warmth: Math.min(5, Math.max(1, Number(f.warmth) || 3)),
          waterproof: !!f.waterproof, season: Array.isArray(f.season) ? f.season.map(String) : [], tags: Array.isArray(f.tags) ? f.tags.map(String) : [],
          createdAt: Date.now(), review: true, source: file.name, blob: await blobOf(draw(c, 0, 0, c.width, c.height, 900)) };
        await idb.put("items", item); S.items.unshift(item); found++;
      }
      cell.insertAdjacentHTML("beforeend", `<b>${pieces.length}</b>`);
      renderRack();
    } catch (e) {
      failed++; cell.className = "fail"; cell.insertAdjacentHTML("beforeend", "<b>!</b>"); cell.title = e.message || "Failed";
      if (["auth", "no_key", "credit", "inactive", "no_fn"].includes(e.code)) { toast(e.message); break; }
    }
    bulkUI(++done, files.length, found);
  }
  try { await wake?.release(); } catch {}
  bulkRun = null;
  bulkUI(done, files.length, found, run.stop ? "stopped" : failed ? `${failed} failed` : "done");
  $("#bulkStop").textContent = "Close";
  $("#bulkStop").onclick = () => { $("#bulk").hidden = true; $("#capHint").hidden = false; $("#bulkStop").textContent = "Stop"; $("#bulkStop").onclick = stopBulk; };
  toast(`${found} ${found === 1 ? "item" : "items"} imported. Check them under “New”.`);
  if (found) { S.cat = "New"; renderCatChips(); renderRack(); }
}
const stopBulk = () => { if (bulkRun) { bulkRun.stop = true; $("#bulkText").textContent += " · stopping after this photo …"; } };
$("#bulkStop").onclick = stopBulk;
$("#bulkIn").onchange = e => { const f = [...e.target.files]; e.target.value = ""; bulkImport(f); };
document.addEventListener("change", e => { if (e.target.matches(".bulkPick")) { const f = [...e.target.files]; e.target.value = ""; bulkImport(f); } });
$("#reviewAll").onclick = async () => {
  for (const it of S.items.filter(i => i.review)) { delete it.review; await idb.put("items", it); }
  S.cat = "All"; renderCatChips(); renderRack(); toast("All items marked as checked");
};

/* ================= Likes & learning ================= */
function sig(ids){ const s = [...ids].sort().join("|"); let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return "o" + h.toString(36) + s.length.toString(36); }
function voteOf(ids){ return S.feedback.find(f => f.id === sig(ids))?.vote || 0; }
function voteButtons(ids){
  const v = voteOf(ids), k = esc(ids.join(","));
  return `<span class="vote"><button class="vbtn up" aria-pressed="${v === 1}" data-vote="1" data-ids="${k}" aria-label="Like">${ic("thumb-up")}</button><button class="vbtn down" aria-pressed="${v === -1}" data-vote="-1" data-ids="${k}" aria-label="Dislike">${ic("thumb-down")}</button></span>`;
}
async function castVote(btn){
  const ids = btn.dataset.ids.split(",").filter(Boolean); if (!ids.length) return;
  const want = Number(btn.dataset.vote), id = sig(ids), v = voteOf(ids) === want ? 0 : want;
  const card = btn.closest(".outfit"); const title = card?.querySelector("h2")?.textContent || "Outfit";
  let context = null; try { context = JSON.parse(card?.dataset.ctx || "null"); } catch {}
  try {
    if (v) { const f = { id, itemIds: ids, vote: v, title, context, updatedAt: Date.now() }; await idb.put("feedback", f); S.feedback = [f, ...S.feedback.filter(x => x.id !== id)]; }
    else { await idb.del("feedback", id); S.feedback = S.feedback.filter(x => x.id !== id); }
  } catch { toast("Couldn’t save your rating"); return; }
  refreshVotes(); renderRack();
  toast(v === 1 ? "Noted: you like this" : v === -1 ? "Noted: not your thing" : "Rating removed");
}
document.addEventListener("click", e => { const b = e.target.closest("[data-vote]"); if (b) castVote(b); });
function refreshVotes(){
  document.querySelectorAll(".vote").forEach(el => { const ids = el.querySelector("[data-ids]").dataset.ids.split(",").filter(Boolean); const v = voteOf(ids);
    el.querySelector(".up").setAttribute("aria-pressed", v === 1); el.querySelector(".down").setAttribute("aria-pressed", v === -1); });
  renderLearn();
}
function renderLearn(){
  const up = S.feedback.filter(f => f.vote > 0).length, dn = S.feedback.filter(f => f.vote < 0).length;
  $("#learn").textContent = up + dn ? `Your stylist has learned from ${up + dn} ${up + dn === 1 ? "rating" : "ratings"} (${up} liked, ${dn} disliked).`
    : "Like or dislike looks. The more you rate, the better they match your taste.";
}
function prefsText(){
  if (!S.feedback.length) return "No ratings yet.";
  const byId = new Map(S.items.map(i => [i.id, i])), nm = id => byId.get(id)?.name;
  const line = f => { const names = (f.itemIds || []).map(nm).filter(Boolean); return names.length ? `- ${names.join(" + ")}${f.context ? ` (${[f.context.occasion, f.context.weather].filter(Boolean).join("; ")})` : ""}` : null; };
  const likes = S.feedback.filter(f => f.vote > 0).map(line).filter(Boolean).slice(0, 20);
  const dis = S.feedback.filter(f => f.vote < 0).map(line).filter(Boolean).slice(0, 20);
  const m = new Map(); for (const f of S.feedback) for (const id of f.itemIds || []) m.set(id, (m.get(id) || 0) + f.vote);
  const sc = [...m].filter(([id]) => byId.has(id)).sort((a, b) => b[1] - a[1]);
  const fav = sc.filter(([, s]) => s >= 2).slice(0, 10).map(([id]) => nm(id));
  const meh = sc.filter(([, s]) => s <= -2).slice(-10).map(([id]) => nm(id));
  return `Liked outfits:\n${likes.join("\n") || "- none"}\nDisliked outfits:\n${dis.join("\n") || "- none"}\nFavorite items: ${fav.join(", ") || "none"}\nItems I tend to dislike: ${meh.join(", ") || "none"}`;
}

/* ================= Outfit suggestions ================= */
$("#findBtn").onclick = () => suggest();
$("#askBtn").onclick = () => suggest();
$("#wish").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); suggest(); } });
async function suggest(){
  const st = $("#findStatus"), out = $("#results");
  if (S.items.length < 2) { status(st, "Add a few items to your closet first so outfits are possible."); return; }
  // Short references (i1, i2 …) keep the prompt small and are easy for the model to copy correctly.
  const refs = new Map(), back = new Map();
  S.items.forEach((it, n) => { refs.set(it.id, "i" + (n + 1)); back.set("i" + (n + 1), it.id); });
  const closet = S.items.map(i => [refs.get(i.id), i.name, i.category, i.color, i.material, i.pattern, i.formality, "warmth " + (i.warmth || 3),
    i.waterproof ? "rainproof" : "", (i.season || []).join("/"), (i.tags || []).join(", ")].filter(Boolean).join(" | ")).join("\n");
  const ctx = { occasion: $("#occFree").value.trim() || S.occ || "Everyday", place: $("#place").value.trim(), weather: weatherText(), wish: $("#wish").value.trim() };
  S.lastCtx = ctx;
  const prompt = `You are an experienced stylist. Put together 3 different, wearable outfits from the closet below.
Occasion: ${ctx.occasion}
Place: ${ctx.place || "not specified"}
Weather: ${ctx.weather}
Wishes: ${ctx.wish || "none"}

What you know about my taste (from my past ratings):
${prefsText()}

Rules:
- Use ONLY items from the list, referenced by their id (the first field of each line, e.g. "i3").
- Every outfit is complete: top + bottom OR a dress, plus shoes if there are any in the closet. Add a jacket/coat when it’s cold, windy or rainy; prefer rainproof items in rain. If the low and high temperatures are far apart, think in layers. Add a bag and accessories when they fit.
- Respect temperature (warmth values), occasion/dress code, place and color harmony. The 3 outfits should be clearly different from each other.
- Learn from the ratings: follow the colors, silhouettes and combinations of liked outfits and happily use favorite items. Avoid combinations and patterns of disliked outfits and never suggest exactly a disliked combination. One outfit may deliberately try something new.
- If an important piece for the occasion is missing from the closet, mention it briefly in "missing".
Reply with ONLY JSON: {"outfits":[{"title":"short name","itemIds":["i1","i2"],"why":"1–2 sentences on why it works","tip":"one short styling tip"}],"missing":""}

Closet (id | name | category | color | material | pattern | style | warmth | rainproof | season | keywords):
${closet}`;
  const btn = $("#findBtn"); btn.disabled = true; $("#askBtn").disabled = true; out.innerHTML = "";
  status(st, "Your stylist is curating looks from your closet …", true);
  try {
    const res = await llm(prompt);
    const outs = (Array.isArray(res?.outfits) ? res.outfits : []).map(o => ({ title: String(o.title || "Outfit"), why: String(o.why || ""), tip: String(o.tip || ""),
      itemIds: [...new Set((Array.isArray(o.itemIds) ? o.itemIds : []).map(r => back.get(String(r).trim())).filter(Boolean))] }))
      .filter(o => o.itemIds.length && voteOf(o.itemIds) !== -1);
    if (!outs.length) { status(st, "No outfit could be made from your items. Add more pieces or change your wishes."); return; }
    S.lastResults = outs;
    status(st, "");
    out.innerHTML = `<div class="reshead"><h2 class="headline">Curated from your closet</h2><span class="label" style="color:var(--accent-deep)">${outs.length} ${outs.length === 1 ? "look" : "looks"} ready</span></div>` +
      (res.missing ? `<p class="missing"><strong>Missing from your closet:</strong> ${esc(res.missing)}</p>` : "") +
      outs.map((o, i) => outfitCard(o, ctx,
        `<button class="btn" data-save="${i}">${ic("bookmark")}<span>Save look</span></button><button class="btn ghost" data-share-res="${i}">${ic("share")}Share</button></div><div class="row" style="margin-top:8px"><button class="btn soft" data-tryon-res="${i}">${ic("hanger")}Try on me</button>`, i)).join("") +
      `<button class="btn ghost block" id="againBtn">${ic("spark")}Different suggestions</button>`;
    $("#ctxPanel").open = false;
    out.scrollIntoView({ behavior: "smooth", block: "start" });
    $("#againBtn").onclick = () => suggest();
  } catch (e) { status(st, esc(e.message || "That didn’t work.")); }
  finally { btn.disabled = false; $("#askBtn").disabled = false; }
}
const tryUrls = new WeakMap();
function tryOnUrl(o){ if (!tryUrls.has(o.tryOn)) tryUrls.set(o.tryOn, URL.createObjectURL(o.tryOn)); return tryUrls.get(o.tryOn); }
function outfitCard(o, ctx, actions, idx){
  const byId = new Map(S.items.map(i => [i.id, i]));
  const pieces = (o.itemIds || []).map(id => byId.get(id)).filter(Boolean);
  const kind = idx == null ? (ctx?.occasion || "Saved look") : idx === 0 ? "Primary recommendation" : "Alternative pairing";
  return `<article class="outfit look" data-ctx="${esc(JSON.stringify(ctx || null))}">
    <div class="top"><span class="eyebrow">${idx == null ? "" : `Look ${String(idx + 1).padStart(2, "0")} · `}${esc(kind)}</span>${voteButtons(o.itemIds || [])}</div>
    <h2>${esc(o.title)}</h2>
    ${ctx ? `<div class="ctxline">${esc([idx == null ? "" : ctx.occasion, ctx.place, ctx.weather].filter(Boolean).join(" · "))}</div>` : ""}
    ${o.tryOn instanceof Blob ? `<div class="tryon small-tryon"><img src="${tryOnUrl(o)}" alt="You wearing this look"></div>` : ""}
    <div class="pieces">${pieces.map(p => `<figure><div class="ph">${imgTag(p, p.name)}</div><figcaption><span class="label">${esc(p.category || "")}</span><span class="pn">${esc(p.name)}</span></figcaption></figure>`).join("") || `<p class="muted small">The items in this look are no longer in your closet.</p>`}</div>
    ${o.why || o.tip ? `<div class="why">${ic("bulb")}<div>${o.why ? `<p>${esc(o.why)}</p>` : ""}${o.tip ? `<p class="tip">${esc(o.tip)}</p>` : ""}</div></div>` : ""}
    <div class="row">${actions}</div></article>`;
}
$("#results").addEventListener("click", async e => {
  const sv = e.target.closest("[data-save]");
  if (sv) {
    const o = S.lastResults[sv.dataset.save]; sv.disabled = true;
    const rec = { id: newId(), ...o, context: S.lastCtx, createdAt: Date.now() };
    try { await idb.put("outfits", rec); S.outfits.unshift(rec); renderSaved(); sv.querySelector("span").textContent = "Saved"; toast("Look saved"); }
    catch { sv.disabled = false; toast("Couldn’t save the outfit"); }
  }
  const sh = e.target.closest("[data-share-res]"); if (sh) shareOutfit(S.lastResults[sh.dataset.shareRes]);
  const tr = e.target.closest("[data-tryon-res]"); if (tr) tryOn(S.lastResults[tr.dataset.tryonRes].itemIds, S.lastResults[tr.dataset.tryonRes]);
});

/* ================= Saved ================= */
function renderSaved(){
  const list = S.outfits;
  $("#savedCount").textContent = list.length ? list.length + (list.length === 1 ? " look" : " looks") : "";
  $("#savedEmpty").hidden = list.length > 0;
  $("#savedList").innerHTML = list.map(o => outfitCard(o, o.context,
    `<button class="btn soft" data-tryon="${esc(o.id)}">${ic("hanger")}Try on me</button><button class="btn ghost" data-share="${esc(o.id)}">${ic("share")}Share</button><button class="btn danger" data-del="${esc(o.id)}">Remove</button>`)).join("");
}
$("#savedList").addEventListener("click", async e => {
  const d = e.target.closest("[data-del]");
  if (d) { await idb.del("outfits", d.dataset.del); S.outfits = S.outfits.filter(o => o.id !== d.dataset.del); renderSaved(); toast("Removed"); }
  const sh = e.target.closest("[data-share]"); if (sh) shareOutfit(S.outfits.find(o => o.id === sh.dataset.share));
  const tr = e.target.closest("[data-tryon]"); if (tr) { const o = S.outfits.find(x => x.id === tr.dataset.tryon); if (o) tryOn(o.itemIds || [], o); }
});

/* ================= Share an outfit as an image ================= */
async function shareOutfit(o){
  if (!o) return;
  const byId = new Map(S.items.map(i => [i.id, i]));
  const pieces = (o.itemIds || []).map(id => byId.get(id)).filter(Boolean);
  if (!pieces.length) { toast("The items in this outfit are no longer in your closet"); return; }
  const css = getComputedStyle(document.documentElement);
  const serif = css.getPropertyValue("--serif").trim() || "Georgia, serif", sans = css.getPropertyValue("--sans").trim() || "sans-serif";
  const W = 1080, H = 1350, pad = 60, top = 190, cols = pieces.length <= 4 ? 2 : 3;
  const rows = Math.ceil(pieces.length / cols), gap = 24;
  const cw = (W - 2 * pad - gap * (cols - 1)) / cols, ch = Math.min(cw * 1.15, (H - top - pad - gap * (rows - 1)) / rows);
  const c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d");
  x.fillStyle = "#FAF9F6"; x.fillRect(0, 0, W, H);
  x.fillStyle = "#1A1918"; x.font = `500 64px ${serif}`;
  let title = o.title; while (x.measureText(title).width > W - 2 * pad && title.length > 4) title = title.slice(0, -2) + "…";
  x.fillText(title, pad, 110);
  x.fillStyle = "#B85D43"; x.font = `600 24px ${sans}`; x.fillText("FROM MY WARDROBE", pad, 156);
  for (let i = 0; i < pieces.length; i++) {
    const cx = pad + (i % cols) * (cw + gap), cy = top + Math.floor(i / cols) * (ch + gap);
    x.fillStyle = "#F2F0EC"; x.beginPath(); x.roundRect ? x.roundRect(cx, cy, cw, ch, 8) : x.rect(cx, cy, cw, ch); x.fill();
    try { const img = await loadImg(imgSrc(pieces[i]));
      const s = Math.min((cw - 32) / img.width, (ch - 70) / img.height), w = img.width * s, h = img.height * s;
      x.drawImage(img, cx + (cw - w) / 2, cy + 16 + (ch - 70 - h) / 2, w, h); } catch {}
    x.fillStyle = "#1A1918"; x.font = `500 24px ${sans}`;
    let label = pieces[i].name; while (x.measureText(label).width > cw - 32 && label.length > 4) label = label.slice(0, -2) + "…";
    x.fillText(label, cx + 16, cy + ch - 22);
  }
  const blob = await blobOf(c, .9);
  const file = new File([blob], "outfit.jpg", { type: "image/jpeg" });
  const text = [o.title, o.why].filter(Boolean).join("\n");
  try {
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: o.title, text });
    else { download(blob, "outfit.jpg"); toast("Image downloaded"); }
  } catch (e) { if (e?.name !== "AbortError") { download(blob, "outfit.jpg"); toast("Image downloaded"); } }
}

/* ================= Settings & backup ================= */
function openSettings(){
  const s = getSettings();
  const opts = Object.entries(PROVIDERS).map(([k, p]) => `<option value="${k}" ${k === s.provider ? "selected" : ""}>${esc(p.label)}</option>`).join("");
  openSheet(`
    <h2>Settings</h2>
    <label class="f" for="sProv">AI provider</label><select class="input" id="sProv">${opts}</select>
    <p class="small muted" id="sHint"></p>
    <label class="f" for="sKey" id="sKeyLabel">API key</label><input class="input" id="sKey" type="password" autocomplete="off" placeholder="Paste your key">
    <p class="small muted" id="sKeyHelp"><a id="sKeyLink" target="_blank" rel="noopener">Create a key with the provider</a>. It’s stored only on this device.</p>
    <div id="sModelWrap"><label class="f" for="sModel">Model</label><input class="input" id="sModel" value="${esc(s.model)}"></div>
    <label class="f" for="sUnits">Units</label><select class="input" id="sUnits">
      <option value="metric" ${s.units !== "imperial" ? "selected" : ""}>°C and km/h</option>
      <option value="imperial" ${s.units === "imperial" ? "selected" : ""}>°F and mph</option></select>
    <div class="row" style="margin-top:16px">
      <button class="btn" id="sSave">Save</button>
      <button class="btn ghost" id="sTest">Test connection</button>
    </div>
    <div id="sStatus"></div>
    <hr>
    <h2>Try-on photo</h2>
    <p class="small muted" id="meInfo">A full-body photo of you, used to show clothes on you. It stays on this device.</p>
    <div class="row"><button class="btn ghost" id="meSet">${ic("camera")}Set photo</button><button class="btn danger" id="meDel" hidden>Delete photo</button></div>
    <hr>
    <h2>Backup</h2>
    <p class="small muted">Your data lives only on this device. Back it up now and then, for example before you switch phones.</p>
    <div class="row">
      <button class="btn ghost" id="sExport">Download backup</button>
      <label class="btn ghost">Restore backup<input type="file" accept="application/json,.json" id="sImport" hidden></label>
    </div>
    <hr>
    <div class="row"><button class="btn danger" id="sWipe">Delete all data</button><button class="btn ghost" data-close style="margin-left:auto">Close</button></div>`);
  const sync = () => {
    const k = $("#sProv").value, p = PROVIDERS[k], cur = getSettings(), nl = k === "netlify";
    $("#sHint").textContent = p.hint;
    $("#sKeyLabel").textContent = nl ? "Access code" : "API key";
    $("#sKey").placeholder = nl ? "From your setup link" : "Paste your key";
    $("#sKey").value = nl ? cur.code : cur.key;
    $("#sKeyHelp").hidden = nl; $("#sModelWrap").hidden = nl;
    $("#sKeyLink").href = p.keyUrl; $("#sModel").placeholder = p.model || "e.g. provider/model-name:free";
  };
  $("#sProv").onchange = () => { $("#sModel").value = ""; sync(); }; sync();
  const save = () => {
    const unitsChanged = $("#sUnits").value !== getSettings().units, k = $("#sProv").value, v = $("#sKey").value.trim();
    setSettings({ provider: k, ...(k === "netlify" ? { code: v } : { key: v }), model: $("#sModel").value.trim(), units: $("#sUnits").value });
    if (unitsChanged) { setTempSlider(imperial() ? 61 : 16); S.weather = null; $("#wxCard").innerHTML = ""; if ($("#city").value.trim()) loadWeather(false); }
  };
  $("#sSave").onclick = () => { save(); toast("Settings saved"); closeSheet(); };
  $("#sTest").onclick = async () => {
    save(); status($("#sStatus"), "Testing …", true);
    try { await llm('Reply with only this JSON: {"ok": true}'); status($("#sStatus"), "Connection works."); }
    catch (e) { status($("#sStatus"), esc(e.message)); }
  };
  getMe().then(b => { if (b) { $("#meInfo").innerHTML = `<img src="${URL.createObjectURL(b)}" alt="Your try-on photo" style="width:72px;height:96px;object-fit:cover;border-radius:4px;float:left;margin-right:12px">Your try-on photo is set. It stays on this device.`; $("#meSet").lastChild.textContent = "Replace photo"; $("#meDel").hidden = false; } });
  $("#meSet").onclick = () => askForMe(() => openSettings());
  $("#meDel").onclick = async () => { await idb.del("profile", "me"); toast("Photo deleted"); openSettings(); };
  $("#sExport").onclick = exportData;
  $("#sImport").onchange = async e => { const f = e.target.files[0]; e.target.value = ""; if (f) importData(f); };
  $("#sWipe").onclick = async () => {
    if (!confirm("Delete all items, outfits and ratings? This can’t be undone.")) return;
    for (const s of ["items","outfits","feedback","profile"]) await idb.clear(s);
    urls.forEach(u => URL.revokeObjectURL(u)); urls.clear();
    S.items = []; S.outfits = []; S.feedback = []; renderAll(); closeSheet(); toast("All data deleted");
  };
}
async function exportData(){
  const items = await Promise.all(S.items.map(async ({ blob, origBlob, ...rest }) => ({ ...rest, image: blob ? await blobToDataURL(blob) : null, orig: origBlob ? await blobToDataURL(origBlob) : null })));
  const outfits = await Promise.all(S.outfits.map(async ({ tryOn, ...rest }) => ({ ...rest, tryOnImage: tryOn instanceof Blob ? await blobToDataURL(tryOn) : null })));
  const data = { app: "wardrobe", version: 2, exportedAt: new Date().toISOString(), items, outfits, feedback: S.feedback };
  download(new Blob([JSON.stringify(data)], { type: "application/json" }), `wardrobe-backup-${new Date().toISOString().slice(0, 10)}.json`);
}
// Backups from the German version ("garderobe") are accepted; their categories are translated.
const DE_CATS = { "Oberteil": "Top", "Strick": "Knitwear", "Hose": "Pants", "Rock": "Skirt", "Kleid": "Dress", "Jacke & Mantel": "Jacket & Coat", "Schuhe": "Shoes", "Tasche": "Bag", "Accessoire": "Accessory" };
const DE_FORMAL = { "sportlich": "sporty", "leger": "casual", "festlich": "formal" };
async function importData(file){
  let j;
  try { j = JSON.parse(await file.text()); if (j.app !== "wardrobe" && j.app !== "garderobe") throw 0; }
  catch { toast("This file isn’t a Wardrobe backup."); return; }
  try {
    for (const { image, orig, ...it } of j.items || []) {
      if (orig) it.origBlob = await (await fetch(orig)).blob();
      it.category = DE_CATS[it.category] || it.category; it.formality = DE_FORMAL[it.formality] || it.formality;
      await idb.put("items", { ...it, blob: image ? await (await fetch(image)).blob() : null });
    }
    for (const { tryOnImage, ...o } of j.outfits || []) await idb.put("outfits", { ...o, ...(tryOnImage ? { tryOn: await (await fetch(tryOnImage)).blob() } : {}) });
    for (const f of j.feedback || []) await idb.put("feedback", f);
    urls.forEach(u => URL.revokeObjectURL(u)); urls.clear();
    await loadAll(); closeSheet(); toast(`Restored ${(j.items || []).length} items`);
  } catch { toast("The backup couldn’t be restored completely. Is your device storage full?"); }
}

/* ================= Start ================= */
function renderAll(){ renderRack(); renderSaved(); renderLearn(); renderCtx(); }
async function loadAll(){
  const by = (a, b) => (b.createdAt || b.updatedAt || 0) - (a.createdAt || a.updatedAt || 0);
  [S.items, S.outfits, S.feedback] = await Promise.all(["items","outfits","feedback"].map(s => idb.all(s).then(r => r.sort(by))));
  renderAll();
}
updateKeyNote();
loadAll().catch(() => toast("Local storage isn’t available. Is private browsing on?"));
navigator.storage?.persist?.();
