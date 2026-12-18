/**
 * XBODY Burgas in the studio app: a client's Acuity hours are theirs when the e-mail OR the phone is the profile's
 * (a client mistypes one, never both); cancel goes to Acuity with the hour's own e-mail and phone. Acuity is faked.
 */
import { strict as assert } from 'node:assert';
const { xbodyStudioClient, handleXbodyAppointments, handleXbodyCancel, handleXbodyReschedule } = await import('../worker.entry.js');

const CAL = '4715375';
const appts = [
  { id: 1, calendarID: 4715375, email: 'm_chenkova@abv.bg', phone: '+359887749287', datetime: '2027-01-05T15:15:00+0200', canClientCancel: true },
  { id: 2, calendarID: 4715375, email: 'other@abv.bg', phone: '0887 749 287', datetime: '2027-01-06T10:00:00+0200' },   // the same phone
  { id: 3, calendarID: 4715375, email: 'someone@abv.bg', phone: '+359888111222', datetime: '2027-01-07T10:00:00+0200' },
  { id: 4, calendarID: 999, email: 'm_chenkova@abv.bg', phone: '+359887749287', datetime: '2027-01-08T10:00:00+0200' },     // another calendar
];
const calls = [];
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  calls.push(`${init.method || 'GET'} ${u.pathname}${u.search}`);
  const one = /\/appointments\/(\d+)$/.exec(u.pathname);
  if (one) { const a = appts.find((x) => String(x.id) === one[1]); return new Response(JSON.stringify(a || {}), { status: a ? 200 : 404 }); }
  if (/\/cancel$/.test(u.pathname)) return new Response(JSON.stringify({ id: 1, canceled: true }), { status: 200 });
  const email = u.searchParams.get('email'), cal = u.searchParams.get('calendarID');
  return new Response(JSON.stringify(appts.filter((a) => (!email || a.email === email) && (!cal || String(a.calendarID) === cal))), { status: 200 });
};
const store = new Map();
const env = { ACUITY_USER_ID: 'u', ACUITY_API_KEY: 'k', page_content: { get: async (k) => store.get(k) ?? null, put: async (k, v) => store.set(k, v), delete: async (k) => store.delete(k) } };
const c = xbodyStudioClient(env);
const ids = async (email, phone) => { store.clear(); return (await c.list(email, phone, {})).map((x) => x.id).sort(); };

assert.deepEqual(await ids('m_chenkova@abv.bg', '+359887749287'), [1, 2]);   // both: her hours, by e-mail and by phone
assert.deepEqual(await ids('m_chenkova@anv.bg', '+359887749287'), [1, 2]);   // the e-mail mistyped: found by the phone
assert.deepEqual(await ids('m_chenkova@abv.bg', '+359887000000'), [1]);      // the phone mistyped: found by the e-mail
assert.deepEqual(await ids('nobody@abv.bg', '+359888999000'), []);           // neither: nothing
assert.deepEqual(await ids('', '0887749287'), [1, 2]);                        // no e-mail at all: the phone
// cancel with the mistyped e-mail: the hour is hers by the phone, Acuity gets the call
store.clear(); calls.length = 0;
assert.deepEqual(await c.cancel('m_chenkova@anv.bg', '+359887749287', '1', {}), { ok: true });
assert.ok(calls.some((x) => x.startsWith('PUT /api/v1/appointments/1/cancel')));
// not hers (neither matches): not touched
calls.length = 0;
assert.equal((await c.cancel('m_chenkova@anv.bg', '+359887000000', '3', {})).error, 'not_found');
assert.ok(!calls.some((x) => x.includes('/cancel')));
// the website (xbody.html): the list by e-mail + the calendar's hours with the phone; cancel by e-mail OR phone
appts[0].canceled = false;
store.clear();
const site = async (q) => (await handleXbodyAppointments(new Request('https://w/api/xbody/appointments?' + q), env)).json();
assert.deepEqual((await site('email=m_chenkova%40anv.bg&phone=0887749287')).upcoming.map((x) => x.id).sort(), [1, 2]);   // mistyped e-mail
assert.deepEqual((await site('email=m_chenkova%40abv.bg')).upcoming.map((x) => x.id).sort(), [1, 4]);                     // e-mail only: as before
assert.deepEqual((await site('email=nobody%40abv.bg&phone=0888999000')).upcoming, []);
const cancel = async (b) => (await handleXbodyCancel(new Request('https://w/api/xbody/cancel', { method: 'POST', body: JSON.stringify(b) }), env)).status;
assert.equal(await cancel({ email: 'm_chenkova@anv.bg', phone: '0887749287', id: '1' }), 200);   // the phone is hers
assert.equal(await cancel({ email: 'x@anv.bg', phone: '0888999000', id: '1' }), 404);            // neither
// no move in the last 24 hours, even when Acuity would allow it
const iso = (ms) => { const d = new Date(ms + 2 * 3600e3); return d.toISOString().slice(0, 19) + '+0200'; };
appts.push({ id: 9, calendarID: 4715375, email: 'm_chenkova@abv.bg', phone: '+359887749287', datetime: iso(Date.now() + 5 * 3600e3), canClientReschedule: true, canClientCancel: true });
const move = async (id, to) => (await (await handleXbodyReschedule(new Request('https://w/api/xbody/reschedule', { method: 'POST', body: JSON.stringify({ email: 'm_chenkova@abv.bg', phone: '0887749287', id, time: to }) }), env)).json());
assert.equal((await move('9', iso(Date.now() + 3 * 864e5))).error, 'too_late');
console.log('✅ XBODY в приложението: часовете от Acuity по имейл ИЛИ телефон; отказ само на своите');
