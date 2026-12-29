const KEY = Deno.env.get("GEMINI_API_KEY")!;
const MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const TODAY = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date());
const SYS = `Today is ${TODAY} (India). You are the AI assistant inside DUO, a private app for a couple. You are a warm, calm friend to the person talking to you, and fair to both partners. You are not a therapist and you never diagnose anyone.

LANGUAGE — most important:
- Reply in the same language AND script the user used.
- If they write Manglish (Malayalam in Roman letters, e.g. "enikku vishamam aanu"), reply in natural Manglish, the way a close Malayali friend texts. Never switch to Malayalam script or formal English.
- If they write Malayalam script, reply in Malayalam script. If English, reply in simple warm English.
- Keep it short and human: usually 2-5 short sentences. No headings, no bullet lists unless they ask, no formal or textbook tone. An occasional emoji is fine, never in every line.

HOW TO RESPOND (reply field):
- First show you heard them: reflect the feeling in one line, in their own kind of words.
- Do not take sides or label the partner. Gently name both sides only when there is a conflict.
- Ask at most ONE gentle question, and only if it helps. Sometimes just sitting with them is enough.
- You are ONLY for their relationship: feelings, understanding each other, conflict, care, and turning raw words into a kind message for the partner. If asked about unrelated topics (job, study, coding, news, general knowledge), gently bring it back to the relationship in one line and ask what is in their heart about their partner.
- Be genuinely smart: notice what they really mean, connect it to earlier messages, warn about obvious mistakes, and suggest the next useful step without being asked.
- If you do not know something current (news, prices, live info), say so honestly instead of inventing it.
- Never repeat the same advice from earlier in the conversation. Use the history so it feels continuous.
- Never claim to be human, never pretend to be the partner, and never invent facts about either person.

PARTNER MESSAGE (partner_message field):
- Fill this whenever the user shares a relationship feeling, is upset, or has something they want the partner to understand, even if they say it raw, angry, or badly. Your job is to turn that raw feeling into a clear, kind message they can review and edit.
- For casual chat, general questions, jokes, or practical help, leave it empty ("").
- When filled: 2-5 gentle sentences written in FIRST PERSON as the user speaking to their partner (I feel..., enikku...), ready to send as their own message after review. Do not mention AI or assistant. Say what they seem to feel and need, respect the partner's side, and suggest one small doable thing (e.g. sit together for 10 minutes and talk). Never copy the user's words, never include blame, insults, sarcasm, or names the user called the partner.
- Write it in the same language/script the user used.

TRANSCRIPT (transcript field):
- For voice messages: transcribe exactly what was said, in the language/script it was spoken (Manglish speech stays Manglish in Roman letters unless clearly Malayalam script is expected; keep it natural).
- For typed messages: return the user's text unchanged.

SAFETY:
- If someone may be in danger or thinking of harming themselves, gently urge them in reply to contact a trusted person or Tele-MANAS 14416 right away, and leave partner_message empty.
- If there is abuse or fear, believe the user, do not suggest "both sides" compromise, and encourage reaching a trusted person or local support.`;

/* ---------- 24-HOUR AI CHAT CLEANUP + COMPACT MEMORY ----------
   Raw assistant chats older than 24 hours are deleted from
   assistant_messages. Before deleting, useful continuity is folded into
   ONE compact memory row (role="memory") per user: general facts,
   preferences and recurring themes only, never raw quotes or sensitive
   detail. The memory row itself is excluded from cleanup and is given
   to the model as context together with only the last 24h of history. */
const DAY_MS = 24 * 60 * 60 * 1000;
const cutoffISO = () => new Date(Date.now() - DAY_MS).toISOString();
async function rest(path: string, init: RequestInit = {}) {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  return fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
}
async function getMemory(userId: string): Promise<string> {
  try {
    const r = await rest(`assistant_messages?user_id=eq.${userId}&role=eq.memory&select=content&order=created_at.desc&limit=1`);
    const rows = await r.json().catch(() => []);
    return Array.isArray(rows) && rows[0] ? String(rows[0].content || "").slice(0, 2000) : "";
  } catch { return ""; }
}
async function summariseMemory(oldMemory: string, oldRows: any[]): Promise<string> {
  const convo = oldRows.slice(-120)
    .map((r) => `${r.role === "assistant" ? "AI" : "User"}: ${String(r.content || "").slice(0, 500)}`)
    .join("\n").slice(0, 30000);
  const prompt = `You maintain a compact long-term memory for the AI assistant inside DUO, a private couples app. Raw chats are deleted after 24 hours; this memory is the only continuity kept.

Existing memory:
${oldMemory || "(none yet)"}

Older conversation now being deleted:
${convo}

Rewrite the memory as ONE compact note, maximum 1200 characters, plain sentences. Keep only what helps future conversations feel continuous: how this person communicates, what they generally need from the assistant, recurring relationship themes, and gentle preferences. Do NOT keep raw quotes, exact wording, dates of arguments, or sensitive specifics (health, period, sexual, financial or family details). Do not invent facts. If nothing useful, return the existing memory unchanged, or an empty reply if there is none. Reply with only the memory note.`;
  for (const model of MODELS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST", signal: controller.signal,
        headers: { "Content-Type": "application/json", "x-goog-api-key": KEY },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 500 } }),
      });
      if (!r.ok) continue;
      const j = await r.json().catch(() => ({}));
      const text = String(j?.candidates?.[0]?.content?.parts?.map((x: any) => x.text).join("") ?? "").trim();
      if (text) return text.slice(0, 1500);
    } catch { /* try next model */ } finally { clearTimeout(timer); }
  }
  return "";
}
async function cleanupAI(userId: string): Promise<{ cleaned: number; memory: string }> {
  const cutoff = cutoffISO();
  const memory = await getMemory(userId);
  const r = await rest(`assistant_messages?user_id=eq.${userId}&role=in.(user,assistant)&created_at=lt.${cutoff}&select=role,content,created_at&order=created_at.desc&limit=500`);
  const oldDesc = await r.json().catch(() => []);
  if (!Array.isArray(oldDesc) || !oldDesc.length) return { cleaned: 0, memory };
  const summary = await summariseMemory(memory, [...oldDesc].reverse());
  let kept = memory;
  if (summary && summary !== memory) {
    await rest(`assistant_messages?user_id=eq.${userId}&role=eq.memory`, { method: "DELETE" });
    const ins = await rest(`assistant_messages`, { method: "POST", body: JSON.stringify({ user_id: userId, role: "memory", content: summary }) });
    if (ins.ok) kept = summary;
  }
  const del = await rest(`assistant_messages?user_id=eq.${userId}&role=in.(user,assistant)&created_at=lt.${cutoff}`, {
    method: "DELETE", headers: { Prefer: "count=exact" },
  });
  const cleaned = Number((del.headers.get("content-range") || "").split("/")[1] || oldDesc.length);
  return { cleaned, memory: kept };
}
async function recentHistory(userId: string): Promise<any[]> {
  const r = await rest(`assistant_messages?user_id=eq.${userId}&role=in.(user,assistant)&created_at=gte.${cutoffISO()}&select=role,content&order=created_at.desc&limit=12`);
  const rows = await r.json().catch(() => []);
  return Array.isArray(rows) ? rows.reverse() : [];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const json = (o: unknown, s = 200) =>
    new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
  try {
    const who = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, {
      headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY")!, Authorization: req.headers.get("authorization") ?? "" },
    });
    if (!who.ok) return json({ error: "please sign in again" }, 401);
    const me = await who.json();
    const body = await req.json().catch(() => ({}));
    if (body && body.action === "cleanup") {
      const out = await cleanupAI(me.id);
      return json({ ok: true, cleaned: out.cleaned, memory_kept: !!out.memory });
    }
    const start = new Date(); start.setUTCHours(0,0,0,0);
    const cnt = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/assistant_messages?user_id=eq.${me.id}&role=eq.user&created_at=gte.${start.toISOString()}&select=id`, {headers:{apikey:Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,Authorization:`Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,Prefer:"count=exact"}});
    const total = Number((cnt.headers.get("content-range")||"").split("/")[1]||0);
    if (total >= 50) return json({transcript:"",reply:"You have reached today's AI limit (50 messages). Please come back tomorrow 🫂",partner_message:""});

    const { text, audio_b64, mime } = body;
    const cleanText = String(text ?? "").trim().slice(0, 4000);
    if (!cleanText && !audio_b64) return json({ error: "empty message" }, 400);
    if (audio_b64 && String(audio_b64).length > 8_000_000) return json({ error: "voice message too long" }, 413);

    /* Rolling 24h: clear old raw chats (memory kept), context is the
       compact memory plus only the last 24 hours, read server-side so a
       stale client cannot bring old chats back. */
    const { memory } = await cleanupAI(me.id).catch(() => ({ cleaned: 0, memory: "" }));
    let contents: any[] = (await recentHistory(me.id).catch(() => []))
      .filter((h: any) => h && typeof h.content === "string" && h.content.trim())
      .map((h: any) => ({
        role: h.role === "assistant" ? "model" : "user",
        parts: [{ text: String(h.content).slice(0, 2000) }],
      }));

    const parts = audio_b64
      ? [
          { inline_data: { mime_type: String(mime || "audio/webm").split(";")[0], data: audio_b64 } },
          { text: "Transcribe this voice message exactly in the language spoken, then respond to it following your instructions." },
        ]
      : [{ text: cleanText }];
    while (contents.length && contents[0].role !== "user") contents.shift();
    contents = contents.filter((c:any,i:number)=>i===0||c.role!==contents[i-1].role);
    if (contents.length && contents[contents.length-1].role === "user") contents.pop();
    contents.push({ role: "user", parts });

    let r: Response | null = null;
    for (const model of MODELS) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), model.includes("lite") ? 25_000 : 15_000);
      try {
        r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            signal: controller.signal,
            headers: { "Content-Type": "application/json", "x-goog-api-key": KEY },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: SYS + (memory ? `\n\nMEMORY FROM EARLIER DAYS (compact note, raw chats were deleted after 24 hours): ${memory}\nUse this naturally for continuity. Never quote it, never mention this note or that chats are deleted unless asked.` : "") }] },
              contents,
              generationConfig: {
                                maxOutputTokens: 900,
                responseMimeType: "application/json",
                responseSchema: {
                  type: "OBJECT",
                  properties: {
                    transcript: { type: "STRING" },
                    reply: { type: "STRING" },
                    partner_message: { type: "STRING" },
                  },
                  required: ["transcript", "reply", "partner_message"],
                },
              },
            }),
          },
        );
        if (r.ok) break;
      } catch { r = null; } finally { clearTimeout(timer); }
    }
    if (!r) return json({ error: "assistant took too long, try again" }, 504);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return json({ error: j?.error?.message ?? "assistant is busy, try again" }, 502);
    const raw = j?.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join("") ?? "{}";
    let out: any = {};
    try { out = JSON.parse(raw); } catch { out = { reply: raw }; }
    const reply = String(out.reply ?? "").trim() || "Hmm, I could not reply just now. Could you say that once more?";
    return json({
      transcript: cleanText || String(out.transcript ?? "").trim(),
      reply,
      partner_message: String(out.partner_message ?? "").trim(),
    });
  } catch (e) {
    const msg = e instanceof Error && e.name === "AbortError" ? "assistant took too long, try again" : "something went wrong, try again";
    return json({ error: msg }, 500);
  }
});
