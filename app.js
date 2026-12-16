(() => {
const CFG = window.DUO_CONFIG;
const $ = (id) => document.getElementById(id);
const sb = supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
});

let user = null, me = null, couple = null, partner = null;
let chatSub = null, moodSub = null, coupleSub = null;
let signup = false;
const urlCache = {};
const MOODS = [["😊","സന്തോഷം"],["🥰","സ്നേഹം"],["😐","ഓക്കെ"],["😴","ക്ഷീണം"],["😔","സങ്കടം"],["😠","ദേഷ്യം"],["😰","ടെൻഷൻ"],["🤒","വയ്യ"]];
const TAGS = ["വിശക്കുന്നു","നല്ല സിനിമ കണ്ടു","മിസ് ചെയ്യുന്നു","കാണണം","ഉറക്കം വരുന്നു","തിരക്കിലാണ്","ഒറ്റയ്ക്കിരിക്കണം","വിളിക്കൂ"];
let selMood = null, selTags = new Set();

function show(id) {
  ["auth", "pair", "home"].forEach((s) => $(s).classList.toggle("hide", s !== id));
}
function toast(t) {
  const d = document.createElement("div");
  d.className = "toast"; d.textContent = t; document.body.appendChild(d);
  setTimeout(() => d.remove(), 2800);
}
function initial(n) { return (n || "?").trim().charAt(0).toUpperCase(); }
function setAvatar(el, p) {
  el.innerHTML = "";
  if (p && p.avatar_url) { const i = document.createElement("img"); i.src = p.avatar_url; el.appendChild(i); }
  else el.textContent = initial(p && p.name);
}
function fmt(t) { return new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); }
function rid() { return (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)); }

/* ---------- AUTH ---------- */
$("a-toggle").onclick = () => {
  signup = !signup;
  $("a-name").classList.toggle("hide", !signup);
  $("a-go").textContent = signup ? "Create account" : "Sign in";
  $("a-toggle").textContent = signup ? "അക്കൗണ്ട് ഉണ്ട്, സൈൻ ഇൻ" : "പുതിയ അക്കൗണ്ട് ഉണ്ടാക്കാം";
  $("a-err").textContent = "";
};
$("a-go").onclick = async () => {
  const email = $("a-email").value.trim(), password = $("a-pass").value;
  $("a-err").textContent = "";
  if (!email || password.length < 6) { $("a-err").textContent = "ഇമെയിലും 6+ അക്ഷര പാസ്‌വേഡും വേണം"; return; }
  $("a-go").disabled = true;
  let r;
  if (signup) r = await sb.auth.signUp({ email, password, options: { data: { name: $("a-name").value.trim() } } });
  else r = await sb.auth.signInWithPassword({ email, password });
  $("a-go").disabled = false;
  if (r.error) { $("a-err").textContent = r.error.message; return; }
  if (signup && !r.data.session) { $("a-err").textContent = "ഇമെയിൽ വെരിഫൈ ചെയ്യൂ, എന്നിട്ട് സൈൻ ഇൻ ചെയ്യൂ"; return; }
  boot();
};
async function logout() { await sb.auth.signOut(); cleanup(); show("auth"); }
$("p-out").onclick = logout; $("p-logout").onclick = logout;

function cleanup() {
  [chatSub, moodSub, coupleSub].forEach((s) => s && sb.removeChannel(s));
  chatSub = moodSub = coupleSub = null; user = me = couple = partner = null;
  $("chat").innerHTML = ""; $("ai-log").innerHTML = "";
}

/* ---------- BOOT ---------- */
// signing out would lose a device identity for good, so there is no sign out
["p-out", "p-logout"].forEach((id) => $(id).classList.add("hide"));
$("p-logout").closest(".card").classList.add("hide");
function showStartError(msg) {
  ["a-name", "a-email", "a-pass", "a-toggle"].forEach((id) => $(id).classList.add("hide"));
  $("a-err").textContent = "തുറക്കാൻ പറ്റിയില്ല: " + msg;
  $("a-go").textContent = "വീണ്ടും ശ്രമിക്കൂ";
  $("a-go").onclick = () => { $("a-err").textContent = ""; boot(); };
  show("auth");
}
async function boot() {
  let { data } = await sb.auth.getSession();
  if (!data.session) {
    // no login screen: a private identity is created for this device
    const r = await sb.auth.signInAnonymously();
    if (r.error) { showStartError(r.error.message); return; }
    data = r.data;
  }
  user = data.session.user;
  let { data: p } = await sb.from("profiles").select("*").eq("id", user.id).maybeSingle();
  if (!p) { await sb.from("profiles").insert({ id: user.id, name: user.user_metadata?.name || "" }); p = { id: user.id, name: "" }; }
  me = p;
  await loadCouple();
}
async function loadCouple() {
  const { data } = await sb.from("couples").select("*").or(`user_a.eq.${user.id},user_b.eq.${user.id}`);
  couple = (data || []).find((c) => c.user_b) || (data && data[0]);
  if (couple && couple.user_b) { await enterHome(); return; }
  show("pair");
  if (couple) showKey(couple.invite_key);
  if (coupleSub) sb.removeChannel(coupleSub);
  coupleSub = sb.channel("couple-wait").on("postgres_changes", { event: "UPDATE", schema: "public", table: "couples" },
    (pl) => { if (pl.new.user_b) loadCouple(); }).subscribe();
}
function showKey(k) {
  $("my-key").textContent = k;
  $("my-key-wrap").classList.remove("hide"); $("pair-choose").classList.add("hide");
}
$("make-key").onclick = async () => {
  $("p-err").textContent = "";
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let key = ""; const a = new Uint8Array(8); crypto.getRandomValues(a);
  a.forEach((n) => (key += alphabet[n % alphabet.length]));
  const { data, error } = await sb.from("couples").insert({ user_a: user.id, invite_key: key }).select().single();
  if (error) { $("p-err").textContent = error.message; return; }
  couple = data; showKey(key); loadCouple();
};
$("use-key").onclick = async () => {
  $("p-err").textContent = "";
  const k = $("enter-key").value.trim();
  if (k.length < 6) { $("p-err").textContent = "കീ അടിക്കൂ"; return; }
  const { error } = await sb.rpc("redeem_key", { k });
  if (error) { $("p-err").textContent = error.message.includes("invalid") ? "കീ തെറ്റാണ് അല്ലെങ്കിൽ ഉപയോഗിച്ചു" : error.message; return; }
  loadCouple();
};
$("share-key").onclick = async () => {
  const text = `DUO-യിൽ എന്നോടൊപ്പം ചേരൂ. നമ്മുടെ കീ: ${couple.invite_key}`;
  if (navigator.share) { try { await navigator.share({ text }); } catch (e) {} }
  else { try { await navigator.clipboard.writeText(text); toast("കോപ്പി ചെയ്തു"); } catch (e) {} }
};

/* ---------- TRY WITHOUT PARTNER ---------- */
const tryBtn = document.createElement("button");
tryBtn.className = "link"; tryBtn.textContent = "✨ പങ്കാളി ഇല്ലാതെ അസിസ്റ്റൻ്റ് ടെസ്റ്റ് ചെയ്യൂ";
tryBtn.onclick = async () => {
  if (coupleSub) { sb.removeChannel(coupleSub); coupleSub = null; }
  couple = null; partner = { id: null, name: "ടെസ്റ്റ്" };
  show("home"); renderHeader(); renderProfile();
  document.querySelector('nav button[data-v="ai"]').click();
  document.querySelector("nav").classList.add("hide"); // chat and mood need a partner
  await loadAI();
};
$("p-err").before(tryBtn);

/* ---------- HOME ---------- */
async function enterHome() {
  if (coupleSub) { sb.removeChannel(coupleSub); coupleSub = null; }
  const pid = couple.user_a === user.id ? couple.user_b : couple.user_a;
  const { data } = await sb.from("profiles").select("*").eq("id", pid).maybeSingle();
  partner = data || { id: pid, name: "" };
  show("home");
  renderHeader(); renderProfile();
  buildMoodUI();
  await loadChat(); await loadPartnerMood(); await loadAI();
  subscribeAll();
}
function renderHeader() {
  setAvatar($("h-av"), partner);
  $("h-name").textContent = partner.name || "പങ്കാളി";
  $("h-sub").textContent = "DUO";
}
function renderProfile() {
  setAvatar($("p-av"), me); $("p-name").value = me.name || ""; $("p-email").textContent = user.email;
}
document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => {
  document.querySelectorAll("nav button").forEach((x) => x.classList.toggle("on", x === b));
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("on", v.id === "v-" + b.dataset.v));
  if (b.dataset.v === "chat") { scrollBottom("chat"); markSeen(); }
  if (b.dataset.v === "ai") scrollBottom("ai-log");
}));
function scrollBottom(id) { const e = $(id); requestAnimationFrame(() => (e.scrollTop = e.scrollHeight)); }

/* ---------- PROFILE ---------- */
$("p-save").onclick = async () => {
  const name = $("p-name").value.trim();
  const { error } = await sb.from("profiles").update({ name }).eq("id", user.id);
  if (error) return toast(error.message);
  me.name = name; renderProfile(); toast("സേവ് ചെയ്തു");
};
$("p-pick").onclick = () => $("p-file").click();
$("p-file").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const blob = await shrink(f, 512);
  const path = `${user.id}/avatar-${Date.now()}.jpg`;
  const up = await sb.storage.from("avatars").upload(path, blob, { contentType: "image/jpeg" });
  if (up.error) return toast(up.error.message);
  const url = sb.storage.from("avatars").getPublicUrl(path).data.publicUrl;
  await sb.from("profiles").update({ avatar_url: url }).eq("id", user.id);
  me.avatar_url = url; renderProfile(); toast("ഫോട്ടോ മാറ്റി");
};
function shrink(file, max) {
  return new Promise((res, rej) => {
    const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => { URL.revokeObjectURL(u); b ? res(b) : rej(new Error("img")); }, "image/jpeg", 0.85);
    };
    img.onerror = () => rej(new Error("img")); img.src = u;
  });
}

/* ---------- CHAT ---------- */
async function loadChat() {
  const { data } = await sb.from("messages").select("*").eq("couple_id", couple.id).order("created_at", { ascending: false }).limit(300);
  $("chat").innerHTML = "";
  for (const m of (data || []).reverse()) await addMsg(m);
  scrollBottom("chat");
  markSeen();
}
function ticks(m) { return m.read_at ? " ✓✓ കണ്ടു" : m.delivered_at ? " ✓✓" : " ✓"; }
function setStatus(m) {
  const t = document.querySelector(`[data-id="${m.id}"] small`);
  if (t && m.sender === user.id) t.textContent = fmt(m.created_at) + ticks(m);
}
function markSeen() {
  if (!couple || !couple.user_b) return;
  const open = !document.hidden && $("v-chat").classList.contains("on");
  sb.rpc("mark_messages", { c: couple.id, seen: open }).then(() => {}, () => {});
}
// fallback when realtime is slow or off: fetch recent rows and update
let syncing = false;
async function sync() {
  if (!couple || !couple.user_b || document.hidden || syncing) return;
  syncing = true;
  try {
    const { data } = await sb.from("messages").select("*").eq("couple_id", couple.id).order("created_at", { ascending: false }).limit(30);
    let fresh = false;
    for (const m of (data || []).reverse()) {
      if (document.querySelector(`[data-id="${m.id}"]`)) setStatus(m);
      else { await addMsg(m); fresh = true; }
    }
    if (fresh) scrollBottom("chat");
    markSeen();
  } finally { syncing = false; }
}
setInterval(sync, 4000);
document.addEventListener("visibilitychange", sync);
async function signed(path) {
  if (urlCache[path]) return urlCache[path];
  const { data } = await sb.storage.from("media").createSignedUrl(path, 3600);
  return (urlCache[path] = data && data.signedUrl);
}
async function addMsg(m) {
  if (document.querySelector(`[data-id="${m.id}"]`)) return;
  const d = document.createElement("div");
  d.className = "msg " + (m.sender === user.id ? "me" : "them"); d.dataset.id = m.id;
  $("chat").appendChild(d); // add first so a second copy is never created while media loads
  if (m.kind === "text") d.append(document.createTextNode(m.body));
  else if (m.kind === "photo") { const i = document.createElement("img"); i.src = await signed(m.media_path); d.append(i); }
  else if (m.kind === "voice") { const a = document.createElement("audio"); a.controls = true; a.src = await signed(m.media_path); d.append(a); }
  const t = document.createElement("small"); t.textContent = fmt(m.created_at) + (m.sender === user.id ? ticks(m) : ""); d.append(t);
}
async function sendMsg(row) {
  const { data, error } = await sb.from("messages").insert({ couple_id: couple.id, sender: user.id, ...row }).select().single();
  if (error) { toast(error.message); return false; }
  await addMsg(data); scrollBottom("chat");
  return true;
}
$("c-send").onclick = async () => {
  const body = $("c-text").value.trim(); if (!body) return;
  $("c-text").value = ""; autosize($("c-text"));
  if (!(await sendMsg({ kind: "text", body }))) { $("c-text").value = body; autosize($("c-text")); }
};
$("c-text").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && window.innerWidth > 700) { e.preventDefault(); $("c-send").click(); } });
$("c-text").addEventListener("input", (e) => autosize(e.target));
function autosize(t) { t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 110) + "px"; }

$("c-photo").onclick = () => $("c-file").click();
$("c-file").onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try {
    const blob = await shrink(f, 1280);
    const path = `${couple.id}/${rid()}.jpg`;
    const up = await sb.storage.from("media").upload(path, blob, { contentType: "image/jpeg" });
    if (up.error) return toast(up.error.message);
    await sendMsg({ kind: "photo", media_path: path });
  } catch (err) { toast("ഫോട്ടോ അയക്കാൻ പറ്റിയില്ല"); }
};

/* recorder */
let rec = null;
async function startRec(btn) {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || "";
    const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : {});
    const chunks = [];
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((res) => (mr.onstop = () => { stream.getTracks().forEach((t) => t.stop()); res(new Blob(chunks, { type: mr.mimeType || "audio/webm" })); }));
    mr.start(); btn.classList.add("rec"); btn.textContent = "⏹";
    rec = { mr, done, btn };
  } catch (e) { toast("മൈക്ക് അനുമതി വേണം"); }
}
async function stopRec() {
  const r = rec; rec = null; r.mr.stop(); r.btn.classList.remove("rec"); r.btn.textContent = "🎙️";
  return r.done;
}
$("c-mic").onclick = async () => {
  if (!rec) return startRec($("c-mic"));
  const blob = await stopRec();
  if (blob.size < 1000) return;
  const ext = blob.type.includes("mp4") ? "m4a" : "webm";
  const path = `${couple.id}/${rid()}.${ext}`;
  const up = await sb.storage.from("media").upload(path, blob, { contentType: blob.type });
  if (up.error) return toast(up.error.message);
  await sendMsg({ kind: "voice", media_path: path });
};

/* ---------- MOOD ---------- */
function buildMoodUI() {
  const g = $("mood-grid"); g.innerHTML = "";
  MOODS.forEach(([e, n]) => {
    const b = document.createElement("button"); b.innerHTML = `${e}<small>${n}</small>`;
    b.onclick = () => { selMood = e + " " + n; [...g.children].forEach((x) => x.classList.toggle("on", x === b)); };
    g.appendChild(b);
  });
  const c = $("tag-chips"); c.innerHTML = "";
  TAGS.forEach((t) => {
    const b = document.createElement("button"); b.className = "chip"; b.textContent = t;
    b.onclick = () => { selTags.has(t) ? selTags.delete(t) : selTags.add(t); b.classList.toggle("on"); };
    c.appendChild(b);
  });
}
$("mood-save").onclick = async () => {
  if (!selMood) return toast("മൂഡ് തിരഞ്ഞെടുക്കൂ");
  const { error } = await sb.from("moods").insert({ couple_id: couple.id, user_id: user.id, mood: selMood, note: $("mood-note").value.trim(), tags: [...selTags] });
  if (error) return toast(error.message);
  toast("അറിയിച്ചു 💚"); $("mood-note").value = "";
};
async function loadPartnerMood() {
  const { data } = await sb.from("moods").select("*").eq("couple_id", couple.id).eq("user_id", partner.id).order("created_at", { ascending: false }).limit(1);
  renderPartnerMood(data && data[0]);
}
function renderPartnerMood(m) {
  const box = $("partner-mood"); box.innerHTML = "";
  const h = document.createElement("h3"); h.textContent = (partner.name || "പങ്കാളി") + " ഇപ്പോൾ"; box.append(h);
  if (!m) { const w = document.createElement("div"); w.className = "wait"; w.textContent = "ഇതുവരെ ഒന്നും പങ്കിട്ടിട്ടില്ല"; box.append(w); return; }
  const big = document.createElement("div"); big.className = "big"; big.textContent = m.mood.split(" ")[0]; box.append(big);
  const l = document.createElement("div"); l.style.textAlign = "center"; l.style.fontWeight = "700"; l.textContent = m.mood.split(" ").slice(1).join(" "); box.append(l);
  (m.tags || []).forEach((t) => { const c = document.createElement("span"); c.className = "chip on tag"; c.textContent = t; box.append(c); });
  if (m.note) { const n = document.createElement("p"); n.textContent = m.note; box.append(n); }
  const s = document.createElement("small"); s.style.color = "var(--mute)"; s.textContent = new Date(m.created_at).toLocaleString(); box.append(s);
}

/* ---------- ASSISTANT ---------- */
let aiHistory = [];
async function loadAI() {
  const { data } = await sb.from("assistant_messages").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(30);
  aiHistory = (data || []).reverse().map((r) => ({ role: r.role, content: r.content }));
  $("ai-log").innerHTML = "";
  if (!aiHistory.length) aiBubble("them", "ഹായ് 💚 മനസ്സിൽ എന്താണ്? ടൈപ്പ് ചെയ്യാം, അല്ലെങ്കിൽ 🎙️ അമർത്തി പറയാം.");
  aiHistory.forEach((h) => aiBubble(h.role === "user" ? "me" : "them", h.content));
  scrollBottom("ai-log");
}
function aiBubble(who, text) {
  const d = document.createElement("div"); d.className = "msg " + who; d.textContent = text;
  $("ai-log").appendChild(d); scrollBottom("ai-log"); return d;
}
async function askAI(payload, spoken) {
  const wait = aiBubble("them", "…");
  const { data, error } = await sb.functions.invoke("assistant", { body: { ...payload, history: aiHistory } });
  if (error || !data || data.error) {
    let why = (data && data.error) || (error && error.message) || "error";
    try { const j = await error.context.json(); why = `${error.context.status}: ${j.error || j.message || why}`; } catch (e) {}
    wait.textContent = "ക്ഷമിക്കണം, ഇപ്പോൾ മറുപടി തരാൻ പറ്റുന്നില്ല. (" + why + ")"; return;
  }
  wait.textContent = data.reply;
  const send = document.createElement("button"); send.className = "chip"; send.textContent = "💌 പങ്കാളിക്ക് അയക്കൂ";
  send.onclick = async () => { send.disabled = true; if (await sendMsg({ kind: "text", body: data.transcript })) toast("അയച്ചു"); else send.disabled = false; };
  if (couple) wait.after(send);
  if (payload.audio_b64) { const last = [...$("ai-log").querySelectorAll(".msg.me")].pop(); if (last) last.textContent = data.transcript; }
  aiHistory.push({ role: "user", content: data.transcript }, { role: "assistant", content: data.reply });
  await sb.from("assistant_messages").insert([{ user_id: user.id, role: "user", content: data.transcript }, { user_id: user.id, role: "assistant", content: data.reply }]);
  if (spoken && window.speechSynthesis) { const u = new SpeechSynthesisUtterance(data.reply); u.lang = "ml-IN"; speechSynthesis.speak(u); }
}
$("ai-send").onclick = async () => {
  const text = $("ai-text").value.trim(); if (!text) return;
  $("ai-text").value = ""; autosize($("ai-text"));
  aiBubble("me", text); await askAI({ text }, false);
};
$("ai-mic").onclick = async () => {
  if (!rec) return startRec($("ai-mic"));
  const blob = await stopRec();
  if (blob.size < 1000) return;
  const b64 = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.readAsDataURL(blob); });
  aiBubble("me", "🎙️ …");
  await askAI({ audio_b64: b64, mime: blob.type }, true);
};

/* ---------- REALTIME ---------- */
function subscribeAll() {
  chatSub = sb.channel("msgs").on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `couple_id=eq.${couple.id}` },
    async (pl) => { if (pl.new.sender !== user.id) { await addMsg(pl.new); scrollBottom("chat"); markSeen(); } })
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages", filter: `couple_id=eq.${couple.id}` },
    (pl) => setStatus(pl.new)).subscribe();
  moodSub = sb.channel("moods").on("postgres_changes", { event: "INSERT", schema: "public", table: "moods", filter: `couple_id=eq.${couple.id}` },
    (pl) => { if (pl.new.user_id === partner.id) { renderPartnerMood(pl.new); toast((partner.name || "പങ്കാളി") + ": " + pl.new.mood); } }).subscribe();
}

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
boot();
})();
