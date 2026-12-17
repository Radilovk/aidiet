/* The admin's text helper ("Подобри" / "Напиши" over a text field): the model knows two contexts —
   the text's own (what the owner wrote, what this field is for, how long, in what form) and the business's
   (the studio, its services and prices, where the text is shown: the app, the web page, a notification).
   Bulgarian text a client reads → Gemini Flash (the worker's hook, the daily budget checked). Instructions in English. */

// each field: where the client sees it, what it is for, its form and length
export const AI_FIELDS = {
  about: { max: 600, where: 'the studio\'s "About us" section, inside "Информация" in the mobile app and on the studio web page',
    goal: 'introduce the studio: what it offers, for whom, what makes it different, a warm invitation', form: '1–3 short paragraphs, plain prose' },
  terms: { max: 12000, where: 'the rules the client reads and accepts before the first booking (app and web)',
    goal: 'clear, fair booking rules: booking, cancelling and moving in time, being late, not showing up, payment, health notes',
    form: 'numbered points, one rule per point, short sentences; legal clarity, polite and neutral, never threatening', strict: true },
  notice: { max: 300, where: 'a banner at the very top of the app and the web page, read at a glance',
    goal: 'one important, practical piece of news (closed tomorrow, changed hours)', form: '1–2 short sentences, the key fact (date, time) first' },
  promo: { max: 300, where: 'a pop-up message in the app and a phone notification to clients who agreed to offers',
    goal: 'a gift, a discount or news that makes the client want to come; one clear call to action', form: '1–3 short sentences, friendly and concrete; no ALL CAPS, at most one emoji' },
  card: { max: 1200, where: 'the description of a prepaid card / package in the app\'s card shop',
    goal: 'what the card includes, for whom it suits, why it pays off', form: '2–4 short sentences or a short list; numbers exactly as given' },
  svcAbout: { max: 160, where: 'one line under the service name in the service picker of the app and the web page',
    goal: 'the single strongest benefit of the service', form: 'one line, no full stop at the end, under 90 characters if possible' },
  svcText: { max: 4000, where: 'the service\'s own page in the app and on the web (opened from the service picker)',
    goal: 'explain the service: what happens, how it works, how long, for whom, what to expect, what to bring',
    form: 'short paragraphs (2–5), each one idea; plain prose, easy to scan on a phone' },
  svcEffects: { max: 2000, where: 'a list of effects on the service\'s page, each line shown with a tick',
    goal: 'the benefits a client can expect', form: 'one effect per line, 3–7 lines, each 2–7 words, no bullets or numbers, no full stops' },
  faq: { max: 1200, where: 'an answer in "Чести въпроси" (FAQ) of the app and the web page', goal: 'answer the question directly and helpfully',
    form: 'the answer first, then 1–2 sentences of detail' },
};

const clip = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);

// the business around every text: the studio, its address, services and prices, and the fields next to this one
function businessBlock(settings, near, skipAbout) {
  const s = settings || {};
  const cur = s.currency || 'EUR';
  const services = (s.services || []).slice(0, 12).map((x) => `- ${clip(x.name, 60)} · ${x.minutes || ''} min · ${x.price ? x.price + ' ' + cur : 'price not set'}${x.about ? ' · ' + clip(x.about, 120) : ''}`).join('\n');
  const around = (Array.isArray(near) ? near : []).slice(0, 12).map((p) => `- ${clip(p && p.label, 60)}: ${clip(p && p.value, 300)}`).filter((l) => !/: $/.test(l)).join('\n');
  return `THE BUSINESS
- Studio: ${clip(s.brand && s.brand.name, 80)}${s.brand && s.brand.tagline ? ' — ' + clip(s.brand.tagline, 160) : ''}
- Address: ${clip(s.address, 200) || 'not given'}
- Services:\n${services || '- none yet'}
${s.texts && s.texts.about && !skipAbout ? `- About the studio: ${clip(s.texts.about, 600)}\n` : ''}${around ? `THE SURROUNDING FIELDS (the same form, what this text belongs to)\n${around}\n` : ''}`;
}

export function aiTextPrompt(settings, b) {
  const f = AI_FIELDS[b.field];
  const text = String(b.text || '').slice(0, f.max * 2).trim();
  const task = text
    ? 'Rewrite the owner\'s text below so it reads well: grammatically flawless Bulgarian, correct punctuation and typography („…“ quotes, – dash, non-breaking units like „20 мин“), well ordered, representative and warm. Keep every fact, number, name, price, date and promise exactly; do not add facts, prices, guarantees or medical claims that are not given. If it is already good, change little.'
    : 'Write a first draft for this field from the business context below. Use only facts given here (names, durations, prices, address); where a fact is missing, write around it — never invent numbers, prices, dates or medical claims.';
  return `You are the copywriter of a fitness / wellness studio. Output language: Bulgarian (formal "Вие" to the client, capitalised in direct address only where natural).
TASK: ${task}

THE FIELD
- Shown: ${f.where}
- Purpose: ${f.goal}
- Form: ${f.form}
- Hard limit: ${f.max} characters${f.strict ? '\n- These are rules the client accepts: precise, unambiguous, no marketing language.' : ''}

${businessBlock(settings, b.near, b.field === 'about')}STYLE: modern, calm and confident, like a premium app in 2026; short sentences; no clichés („уникален“, „невероятен“), no exclamation marks in a row, no hashtags, no markdown (no **, #, bullets unless the form asks for lines). Gender-neutral wording toward the client.

${text ? `THE OWNER'S TEXT\n"""\n${text}\n"""\n` : ''}Answer with the final text only — no quotes around it, no comments.`;
}

// the model's answer → clean text for the field (no markdown, no wrapping quotes, the limit kept)
export function cleanAiText(field, out) {
  const f = AI_FIELDS[field];
  let t = String(out || '').replace(/\r/g, '').trim();
  t = t.replace(/^```[a-z]*\n?|```$/g, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#+\s*/gm, '').trim();
  if (/^["„“].*["“”]$/s.test(t) && !/["„“]/.test(t.slice(1, -1))) t = t.slice(1, -1).trim();
  if (field === 'svcEffects') t = t.split('\n').map((l) => l.replace(/^\s*(?:[-•*✓✔]|\d+[.)])\s*/, '').replace(/[.;]\s*$/, '').trim()).filter(Boolean).slice(0, 10).join('\n');
  if (field === 'svcAbout') t = t.split('\n')[0].replace(/\.\s*$/, '');
  t = t.replace(/\n{3,}/g, '\n\n');
  if (t.length > f.max) { const cut = t.slice(0, f.max); const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('\n')); t = (end > f.max * 0.6 ? cut.slice(0, end + 1) : cut).trim(); }
  return t;
}

/* the whole service page at once ("Подобри страницата"): the one-liner, the description, the effects and the FAQ
   rewritten together, so they read as one text — no repeats between them, one voice. JSON in, JSON out. */
export function aiPagePrompt(settings, b) {
  const p = b.page || {};
  const faq = (Array.isArray(p.faq) ? p.faq : []).slice(0, 12).map((x) => ({ q: clip(x && x.q, 200), a: String((x && x.a) || '').slice(0, 1200) }));
  const empty = !p.about && !p.text && !p.effects && !faq.some((x) => x.q || x.a);
  return `You are the copywriter of a fitness / wellness studio. Output language: Bulgarian (formal "Вие").
TASK: ${empty ? 'Write a first draft of this service\'s page from the business context. Use only the facts given; never invent numbers, prices, dates or medical claims.'
    : 'Edit this service\'s page as ONE text: grammatically flawless Bulgarian, correct punctuation and typography („…“, –, „20 мин“), well ordered, representative and warm. The parts must not repeat each other and must speak in one voice. Keep every fact, number, price and promise; add none. Where a part is empty, write it from the other parts and the context. If something is already good, change little.'}

THE PAGE — shown in the app and on the studio web page, opened from the service picker:
- "about": one line under the service name in the picker — its single strongest benefit; under 90 characters if possible, max 160, no full stop
- "text": the description — what happens, how it works, how long, for whom, what to expect, what to bring; 2–5 short paragraphs separated by a blank line, max 4000
- "effects": the benefits, one per line, 3–7 lines of 2–7 words, no bullets, no full stops (shown each with a tick)
- "faq": the frequently asked questions, the SAME number and order as given; improve each question's wording and answer it (answer first, then 1–2 sentences)

${businessBlock(settings, b.near)}STYLE: modern, calm, confident, like a premium app in 2026; short sentences; no clichés, no hashtags, no markdown.

THE PAGE NOW (JSON)
${JSON.stringify({ about: clip(p.about, 160), text: String(p.text || '').slice(0, 4000), effects: String(p.effects || '').slice(0, 2000), faq })}

Answer with JSON only: {"about": "...", "text": "...", "effects": "line\\nline", "faq": [{"q": "...", "a": "..."}]}`;
}

export function cleanAiPage(out, before) {
  let o; try { o = typeof out === 'string' ? JSON.parse(String(out).replace(/^```(?:json)?\s*|\s*```$/g, '')) : out; } catch (_) { return null; }
  if (!o || typeof o !== 'object') return null;
  const n = Array.isArray(before && before.faq) ? before.faq.length : 0;
  const faq = (Array.isArray(o.faq) ? o.faq : []).slice(0, n).map((x) => ({ q: cleanAiText('svcAbout', x && x.q).slice(0, 200) || '', a: cleanAiText('faq', x && x.a) }));
  const res = { about: cleanAiText('svcAbout', o.about), text: cleanAiText('svcText', o.text), effects: cleanAiText('svcEffects', o.effects), faq };
  return res.about || res.text || res.effects ? res : null;
}
