/* Google Play access check: signs in with PLAY_SERVICE_ACCOUNT_JSON and asks what this account may see. Publishes nothing:
   the only write is an empty draft edit, deleted at once. The key and the account's e-mail are never printed (public logs). */
import { createSign } from 'node:crypto';
const raw = process.env.PLAY_SERVICE_ACCOUNT_JSON || '';
const out = (k, v) => console.log(`PLAY ${k}: ${v}`);
if (!raw.trim()) { out('secret', 'MISSING'); process.exit(0); }
let k;
try { k = JSON.parse(raw); } catch { out('secret', 'present, but not valid JSON'); process.exit(0); }
if (k.type !== 'service_account' || !k.private_key || !k.client_email) { out('secret', 'JSON, but not a service account key'); process.exit(0); }
out('secret', 'service account key OK');
const hide = (s) => String(s).split(k.client_email).join('<account>').split(k.project_id || '\0').join('<project>').replace(/\b\d{9,}\b/g, '<id>').replace(/\s+/g, ' ').slice(0, 260);
const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const body = `${b({ alg: 'RS256', typ: 'JWT' })}.${b({ iss: k.client_email, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 600,
  scope: 'https://www.googleapis.com/auth/androidpublisher https://www.googleapis.com/auth/playdeveloperreporting' })}`;
let sig;
try { sig = createSign('RSA-SHA256').update(body).sign(k.private_key, 'base64url'); } catch { out('sign-in', 'the private key is damaged'); process.exit(0); }
const t = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${body}.${sig}` }) })).json();
if (!t.access_token) { out('sign-in', 'REFUSED ' + hide(t.error_description || t.error)); process.exit(0); }
out('sign-in', 'OK');
const call = async (method, url) => {
  const r = await fetch(url, { method, headers: { Authorization: 'Bearer ' + t.access_token } });
  const d = await r.json().catch(() => ({}));
  return { s: r.status, d, m: d.error ? hide(`${d.error.status || ''} ${d.error.message || ''}`) : '' };
};
const apps = await call('GET', 'https://playdeveloperreporting.googleapis.com/v1beta1/apps:search?pageSize=50');
out('apps visible', apps.s === 200 ? (apps.d.apps || []).map((a) => a.packageName).join(', ') || 'none' : `${apps.s} ${apps.m}`);
for (const p of ['com.biocode.studios', 'com.biocode.nutriplan']) {
  const base = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${p}`;
  const e = await call('POST', `${base}/edits`);
  if (e.s !== 200) { out(p, `${e.s} ${e.m}`); continue; }
  const tr = await call('GET', `${base}/edits/${e.d.id}/tracks`), li = await call('GET', `${base}/edits/${e.d.id}/listings`);
  out(p, `edit OK · tracks ${tr.s} ${(tr.d.tracks || []).map((x) => x.track).join(',')} · listings ${li.s}`);
  out(p, `draft deleted ${(await call('DELETE', `${base}/edits/${e.d.id}`)).s}`);
}
