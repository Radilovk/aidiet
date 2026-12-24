/* Google Play (Android Publisher API) with the secret PLAY_SERVICE_ACCOUNT_JSON.
     check    — what this account may do; the only write is an empty draft, deleted at once
     internal — AAB_PATH → the internal testing track (nobody but the testers in Play Console sees it)
     closed   — the build of the internal track → a DRAFT in the closed track (alpha); the owner starts it in Play Console
     testers  — the Google group of the closed track (Play refuses groups on the internal one) (the owner's choice of group; TESTERS_GROUP)
     listing  — the store page: texts (studio-app/play/listing.json) and pictures (studio-app/play/*.png)
   There is no "production" here on purpose: that is the owner's decision each time.
   The key and the account's e-mail are never printed (the repository and its logs are public). */
import { createSign } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
const PKG = 'com.biocode.studios', DIR = 'studio-app/play/';
const action = process.argv[2] || 'check';
const say = (k, v) => console.log(`PLAY ${k}: ${v}`);
const stop = (k, v) => { say(k, v); process.exit(1); };
let k;
try { k = JSON.parse(process.env.PLAY_SERVICE_ACCOUNT_JSON || ''); } catch { stop('secret', 'missing or not JSON'); }
if (k.type !== 'service_account' || !k.private_key || !k.client_email) stop('secret', 'not a service account key');
const hide = (s) => String(s).split(k.client_email).join('<account>').split(k.project_id || '\0').join('<project>').replace(/\b\d{9,}\b/g, '<id>').replace(/\s+/g, ' ').slice(0, 500);
const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const jwt = `${b({ alg: 'RS256', typ: 'JWT' })}.${b({ iss: k.client_email, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3000, scope: 'https://www.googleapis.com/auth/androidpublisher' })}`;
const assertion = `${jwt}.${createSign('RSA-SHA256').update(jwt).sign(k.private_key, 'base64url')}`;
const t = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) })).json();
if (!t.access_token) stop('sign-in', 'refused: ' + hide(t.error_description || t.error));
say('sign-in', 'OK');

const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/' + PKG;
const UP = 'https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/' + PKG;
async function call(method, url, body, type) {
  const r = await fetch(url, { method, headers: { Authorization: 'Bearer ' + t.access_token, ...(body ? { 'Content-Type': type || 'application/json' } : {}) }, body: body && !type ? JSON.stringify(body) : body });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(hide(`${r.status} ${(d.error && d.error.message) || ''}`)), { status: r.status });
  return d;
}
let edit;
try { edit = (await call('POST', `${API}/edits`, {})).id; } catch (e) {
  if (e.status === 404) { say('app', 'NOT CREATED YET in Play Console (or no first upload)'); if (action === 'internal') console.log('::warning::Приложението още го няма в Play Console: пакетът е готов в Artifacts, но не е качен.'); process.exit(0); }
  if (e.status === 403 || e.status === 401) say('app', 'NO RIGHTS for this account: ' + e.message);
  else say('app', e.message);
  process.exit(action === 'check' ? 0 : 1);
}
try {
  const tracks = (await call('GET', `${API}/edits/${edit}/tracks`)).tracks || [];
  for (const x of tracks) say('track ' + x.track, (x.releases || []).map((r) => `${r.name || ''} ${r.status} [${(r.versionCodes || []).join(',')}]`).join(' · ') || 'empty');
  if (action === 'internal') {
    const v = await call('POST', `${UP}/edits/${edit}/bundles?uploadType=media`, readFileSync(process.env.AAB_PATH), 'application/octet-stream');
    say('bundle', `uploaded, versionCode ${v.versionCode}`);
    const notes = JSON.parse(readFileSync(DIR + 'listing.json', 'utf8'));
    const put = (status) => call('PUT', `${API}/edits/${edit}/tracks/internal`, { track: 'internal', releases: [{ name: process.env.V_NAME || undefined, versionCodes: [String(v.versionCode)], status,
      releaseNotes: Object.entries(notes).map(([language, x]) => ({ language, text: x.news })) }] });
    // an app that was never published takes only a draft release; Play says so at the commit
    await put('completed');
    try { await call('POST', `${API}/edits/${edit}:commit`); say('internal', 'released to the testers'); } catch (e) {
      if (!/draft/i.test(e.message)) throw e;
      await put('draft'); await call('POST', `${API}/edits/${edit}:commit`); say('internal', 'saved as a DRAFT (the app is not set up in Play Console yet)');
    }
    edit = '';
  } else if (action === 'closed') {
    const rel = (name) => (tracks.find((x) => x.track === name) || {}).releases || [];
    const from = rel('internal').find((r) => r.status === 'completed' && (r.versionCodes || []).length);
    if (!from) throw new Error('no released build in the internal track');
    const code = from.versionCodes[0], live = rel('alpha').filter((r) => r.status !== 'draft');
    if (live.some((r) => (r.versionCodes || []).includes(code))) say('closed', `${code} is already there`);
    else {
      const notes = JSON.parse(readFileSync(DIR + 'listing.json', 'utf8'));
      await call('PUT', `${API}/edits/${edit}/tracks/alpha`, { track: 'alpha', releases: [...live, { name: from.name, versionCodes: [code], status: 'draft',
        releaseNotes: Object.entries(notes).map(([language, x]) => ({ language, text: x.news })) }] });
      await call('POST', `${API}/edits/${edit}:commit`); edit = '';
      say('closed', `${from.name} [${code}] saved as a draft`);
    }
  } else if (action === 'testers') {
    const group = process.env.TESTERS_GROUP || 'xbstudio@googlegroups.com';
    for (const track of ['alpha']) {
      const had = (await call('GET', `${API}/edits/${edit}/testers/${track}`)).googleGroups || [];
      if (!had.includes(group)) await call('PUT', `${API}/edits/${edit}/testers/${track}`, { googleGroups: [...had, group] });
      say('testers ' + track, `${new Set([...had, group]).size} group(s), ours is in`);
    }
    await call('POST', `${API}/edits/${edit}:commit`); edit = '';
    say('testers', 'saved');
  } else if (action === 'listing') {
    const L = JSON.parse(readFileSync(DIR + 'listing.json', 'utf8'));
    const shots = readdirSync(DIR).filter((f) => /^shot-\d.*\.png$/.test(f)).sort();
    for (const [lang, x] of Object.entries(L)) {
      await call('PUT', `${API}/edits/${edit}/listings/${lang}`, { language: lang, title: x.title, shortDescription: x.short, fullDescription: x.full });
      for (const [kind, files] of [['icon', ['icon.png']], ['featureGraphic', ['feature.png']], ['phoneScreenshots', shots]]) {
        await call('DELETE', `${API}/edits/${edit}/listings/${lang}/${kind}`);
        for (const f of files) await call('POST', `${UP}/edits/${edit}/listings/${lang}/${kind}?uploadType=media`, readFileSync(DIR + f), 'image/png');
      }
      say('listing ' + lang, `texts, icon, feature graphic, ${shots.length} screenshots`);
    }
    await call('POST', `${API}/edits/${edit}:commit`); edit = '';
    say('listing', 'saved');
  }
} catch (e) { say(action, 'FAILED ' + e.message); process.exitCode = 1; } finally {
  if (edit) { await call('DELETE', `${API}/edits/${edit}`).catch(() => {}); say('draft', 'deleted, nothing changed'); }
}
