const KEY = Deno.env.get("GEMINI_API_KEY")!;
const MODELS = ["gemini-3.8-flash", "gemini-3.5-flash-lite"];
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const json = (o: unknown, s = 200) =>
    new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
  try {
    const who = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, {
      headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY")!, Authorization: req.headers.get("authorization") ?? "" },
    });
    if (!who.ok) return json({ error: "please sign in again" }, 401);

    const { text, audio_b64, mime, history } = await req.json();
    const cleanText = String(text ?? "").trim().slice(0, 4000);
    if (!cleanText && !audio_b64) return json({ error: "empty message" }, 400);
    if (audio_b64 && String(audio_b64).length > 8_000_000) return json({ error: "voice message too long" }, 413);

    const contents = (Array.isArray(history) ? history : [])
      .slice(-30)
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
              systemInstruction: { parts: [{ text: SYS }] },
              contents,
              generationConfig: {
                temperature: 0.8,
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
    const reply = String(out.reply ?? "").trim() || "Hmm, enikku ippol reply tharaan pattiyilla. Onnu koodi parayamo?";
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
