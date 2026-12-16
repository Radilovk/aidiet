#!/usr/bin/env node
/**
 * App Store Connect API from GitHub Actions (studio-app-apple.yml), with the owner's API key kept in GitHub secrets.
 *
 *   node scripts/apple-connect.mjs check       is the key valid? lists the apps of the account
 *   node scripts/apple-connect.mjs bundle-id   registers the app's Bundle ID (appId in studio-app/capacitor.config.json)
 *   node scripts/apple-connect.mjs status      the app, its versions and builds (state of each)
 *   node scripts/apple-connect.mjs certs       the distribution certificates and App Store profiles of the account
 *   node scripts/apple-connect.mjs metadata    fills the store page (texts, URLs, category, age rating, free price, review notes, newest build)
 *   node scripts/apple-connect.mjs screenshots uploads studio-app/store/*.png (1290x2796) as the iPhone screenshots of version 1.0
 *   node scripts/apple-connect.mjs submit      checks everything and sends version 1.0 for App Review (only on the owner's explicit go)
 *   node scripts/apple-connect.mjs availability [fix]   in which countries the app is on sale; fix = all countries (and new ones)
 *   node scripts/apple-connect.mjs new-version <x.y>   a new App Store version (after the previous one is on sale)
 *   node scripts/apple-connect.mjs capability  the Bundle ID gets Push Notifications + Associated Domains (the app's entitlements)
 *   node scripts/apple-connect.mjs delete-cert <id>   deletes one certificate (e.g. a leftover of a failed run)
 *
 * Env: APPSTORE_KEY_ID, APPSTORE_ISSUER_ID, APPSTORE_KEY_P8 (the text of AuthKey_XXXX.p8). Nothing secret is printed.
 */
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const { APPSTORE_KEY_ID: KEY_ID, APPSTORE_ISSUER_ID: ISSUER, APPSTORE_KEY_P8: P8 } = process.env;
// APP_CONFIG: Capacitor конфигурацията на приложението, от корена (по подразбиране — студиото; Nutriin: capacitor.config.json)
const cfg = JSON.parse(readFileSync(new URL(`../${process.env.APP_CONFIG || 'studio-app/capacitor.config.json'}`, import.meta.url), 'utf8'));
const BUNDLE = cfg.appId;
const APP_NAME = cfg.appName;
// Nutriin (APP_CONFIG=capacitor.config.json): клиентското приложение за iPhone — текстовете от ios-res/APP-STORE-SUBMISSION.md
const IS_NUTRIIN = BUNDLE === 'com.biocode.nutriplan';
const NUTRIIN = {
  subtitle: 'Your meal plan, day by day',
  promo: 'Your personal Nutriin plan in your pocket: today\'s meals, simple check-offs, gentle reminders and progress — synced with Apple Health.',
  description: [
    'Nutriin is the companion app for your Nutriin account. Sign in with your profile to follow your personal meal plan every day.',
    '',
    '• Today\'s meals with recipes, portions and easy swaps',
    '• Check off meals, water and movement in a tap',
    '• Gentle reminders for meals and your evening check-in (works offline)',
    '• Progress over the weeks: consistency, weight trend and the changes that matter for your goal',
    '• Rewards for consistency',
    '• Apple Health: steps, sleep, weight and heart rate from your iPhone and Apple Watch keep your daily goals realistic (optional, read-only)',
    '• Ask the assistant about your plan or snap a photo of your plate (with your permission; powered by AI)',
    '• Save your plan as a PDF',
    '',
    'An account is required. Nutriin provides general nutrition and lifestyle guidance. It is not a medical service and does not diagnose or treat any condition — talk to your doctor before changing your diet if you have a health condition, are pregnant or take medication.',
    '',
    'The app is available in English, Bulgarian, German, Spanish and Russian.',
  ].join('\n'),
  keywords: 'meal plan,nutrition,healthy eating,habits,food diary,meal reminders,recipes,wellness,apple health',
  support: 'https://nutriin.app/help.html',
  marketing: 'https://nutriin.app/',
  privacy: 'https://nutriin.app/privacy-policy.html',
  secondaryCategory: 'FOOD_AND_DRINK',
  screenshots: '../ios-res/store/',
  notes: [
    'Nutriin is the companion app for an existing Nutriin account. Accounts and personal meal plans are created on our',
    'website; the app is where customers follow their plan day to day. No digital goods, subscriptions or upgrades are',
    'sold or advertised in the app, and there are no links or calls to action to buy them elsewhere (3.1.1, 3.1.3(f)).',
    '',
    'Since the previous submission (Guideline 2.5.19) we removed the in-app web content updater, the server-controlled',
    'tester mode and all developer/diagnostic commands. All code ships in the binary; the app downloads only the user\'s',
    'data (plan, progress) as JSON. There are no hidden, dormant or remotely enabled features: everything is listed below.',
    '',
    'Sign in with the demo account from Sign-In Information. Tabs at the bottom: My Plan, Guidelines, Progress, Profile.',
    '',
    'MY PLAN',
    '1. Today: meals with times, portions and recipes (tap a meal). A meal can be checked off from its time onward.',
    '   "Another dish" swaps a meal for an equivalent one; "My foods and products" lets the user mark liked/disliked foods.',
    '2. Short morning and evening check-ins (sleep, water, activity, mood) and a weekly review (weight, how it went);',
    '   the plan\'s portions are adjusted from these answers. A daily tip is shown as one line.',
    '3. Assistant (chat) and "Analyse food" (photo of a plate): answers about the user\'s own plan. Before any data is',
    '   sent, "How Nutriin uses AI" names the providers (Google Gemini, OpenAI, Anthropic) and asks for permission;',
    '   "Not now" keeps the rest of the app working (5.1.2(i)).',
    'GUIDELINES',
    '4. Personal recommendations: nutrition, activity, sleep, psychological tips and supplements. A supplement name can',
    '   open a partner store in Safari that sells physical products (3.1.3(e)/3.1.5); nothing is sold in the app.',
    'PROGRESS',
    '5. Weekly engagement per day, progress toward the goal, and rewards for consistency (levels, points). Reward codes',
    '   apply only to physical supplements; the invite card shows a personal code to share with friends (no prices).',
    'PROFILE',
    '6. Client card: questionnaire answers (editable; a change can rebuild the plan), lab results and other documents',
    '   (photo, PDF or manual entry), and data from wearables/scales (screenshot or file).',
    '7. Devices -> "Connect Apple Health" (optional, read-only: steps, sleep, weight, heart rate, workouts). Used only to',
    '   adjust daily activity and sleep guidance; never written to Health, never used for advertising, not in iCloud (5.1.3).',
    '8. "Download the whole plan" (PDF), "Help and contact", sign out, and "Delete account" (5.1.1(v)).',
    '9. Notifications: only local reminders, scheduled on the device, for the user\'s own meals and check-ins (no push).',
    '   Permission is asked when the user turns reminders on; the app works without them.',
    '',
    'Nutriin provides general nutrition guidance, not medical advice; plans for people with health conditions are reviewed',
    'by a nutritionist from our team before they are shown. The interface is in English, Bulgarian, German, Spanish and',
    'Russian (the language switch is in the menu).',
  ].join('\n'),
};

function fail(msg) { console.error(`::error::${msg}`); process.exit(1); }
if (!KEY_ID || !ISSUER || !P8) fail('Липсват GitHub секрети: APPSTORE_KEY_ID, APPSTORE_ISSUER_ID, APPSTORE_KEY_P8 (виж studio-app/README.md, стъпка 3).');

const b64u = (b) => Buffer.from(b).toString('base64url');
function jwt() {
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'ES256', kid: KEY_ID, typ: 'JWT' }));
  const body = b64u(JSON.stringify({ iss: ISSUER, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' }));
  const key = createPrivateKey({ key: P8.replace(/\\n/g, '\n'), format: 'pem' });
  return `${head}.${body}.${b64u(sign('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' }))}`;
}

async function api(method, path, body) {
  const resp = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${jwt()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await resp.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch (_) { data = { raw: text.slice(0, 300) }; }
  if (!resp.ok) {
    const assoc = (data.errors || []).flatMap((e) => Object.values((e.meta && e.meta.associatedErrors) || {}).flat())
      .map((a) => `${a.code || ''}: ${a.detail || a.title || ''}`);
    const why = [...(data.errors || []).map((e) => `${e.code || ''} ${e.title || ''}: ${e.detail || ''}`.trim()), ...assoc].join(' | ') || data.raw || '';
    const err = new Error(`${method} ${path} → ${resp.status} ${why}`);
    err.status = resp.status;
    throw err;
  }
  return data;
}

const [action] = process.argv.slice(2);
try {
  if (action === 'check') {
    const r = await api('GET', '/v1/apps?limit=20&fields[apps]=name,bundleId,sku');
    console.log('✓ Ключът работи.');
    console.log(r.data.length ? r.data.map((a) => `  • ${a.attributes.name} (${a.attributes.bundleId})`).join('\n') : '  (още няма приложения в акаунта)');
  } else if (action === 'bundle-id') {
    const found = await api('GET', `/v1/bundleIds?filter[identifier]=${encodeURIComponent(BUNDLE)}&limit=5`);
    const hit = found.data.find((b) => b.attributes.identifier === BUNDLE);
    if (hit) {
      console.log(`✓ Bundle ID ${BUNDLE} вече е регистриран (${hit.attributes.name}).`);
    } else {
      const made = await api('POST', '/v1/bundleIds', { data: { type: 'bundleIds', attributes: { identifier: BUNDLE, name: APP_NAME.replace(/[^A-Za-z0-9 ]/g, ' '), platform: 'IOS' } } });
      console.log(`✓ Регистрирах Bundle ID ${made.data.attributes.identifier}.`);
    }
    console.log(`\nСледваща стъпка (само ти): App Store Connect → My Apps → + → New App: платформа iOS, име „${APP_NAME}“, език Bulgarian, Bundle ID ${BUNDLE}, SKU ${APP_NAME.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-1.`);
  } else if (action === 'status') {
    const apps = await api('GET', `/v1/apps?filter[bundleId]=${encodeURIComponent(BUNDLE)}`);
    const app = apps.data[0];
    if (!app) { console.log(`Още няма приложение с Bundle ID ${BUNDLE} (направи „New App“ в App Store Connect).`); process.exit(0); }
    console.log(`Приложение: ${app.attributes.name} (id ${app.id})`);
    const vers = await api('GET', `/v1/apps/${app.id}/appStoreVersions?limit=10`);
    for (const v of vers.data) console.log(`  версия ${v.attributes.versionString} — ${v.attributes.appStoreState || v.attributes.appVersionState}`);
    const builds = await api('GET', `/v1/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=5`);
    for (const b of builds.data) console.log(`  build ${b.attributes.version} — ${b.attributes.processingState}${b.attributes.expired ? ' (изтекъл)' : ''}`);
    if (!builds.data.length) console.log('  (още няма качен build)');
    // why a build is invalid: the upload record and the build's own state
    try {
      const ups = await api('GET', `/v1/apps/${app.id}/buildUploads?limit=5`);
      for (const u of ups.data) {
        console.log(`  качване ${u.attributes.cfBundleShortVersionString}(${u.attributes.cfBundleVersion}) — ${JSON.stringify(u.attributes.state)}`);
      }
    } catch (e) { console.log(`  (качванията не се четат: ${String(e.message).slice(0, 200)})`); }
    for (const b of builds.data.slice(0, 2)) {
      try {
        const d = await api('GET', `/v1/builds/${b.id}?include=buildBundles,buildBetaDetail`);
        for (const x of d.included || []) console.log(`  build ${b.attributes.version} · ${x.type} ${JSON.stringify(x.attributes).slice(0, 500)}`);
      } catch (e) { console.log(`  (build ${b.attributes.version}: ${String(e.message).slice(0, 200)})`); }
    }
  } else if (action === 'certs') {
    const certs = await api('GET', '/v1/certificates?limit=50&fields[certificates]=name,certificateType,displayName,serialNumber,expirationDate');
    console.log(certs.data.length ? 'Сертификати:' : 'Няма сертификати.');
    for (const c of certs.data) console.log(`  • ${c.id} · ${c.attributes.certificateType} · ${c.attributes.displayName || c.attributes.name} · до ${c.attributes.expirationDate}`);
    const profs = await api('GET', '/v1/profiles?limit=50&fields[profiles]=name,profileType,profileState,expirationDate');
    console.log(profs.data.length ? 'Профили:' : 'Няма профили.');
    for (const p of profs.data) console.log(`  • ${p.id} · ${p.attributes.profileType} · ${p.attributes.name} · ${p.attributes.profileState}`);
  } else if (action === 'metadata') {
    const app = (await api('GET', `/v1/apps?filter[bundleId]=${encodeURIComponent(BUNDLE)}`)).data[0];
    if (!app) fail('Няма приложение в App Store Connect (направи „New App“).');
    const locale = app.attributes.primaryLocale || 'en-US';
    const step = async (name, fn) => { try { const r = await fn(); console.log(`✓ ${name}${r ? ` — ${r}` : ''}`); } catch (e) { console.log(`✗ ${name}: ${String(e.message).slice(0, 400)}`); } };
    const T = IS_NUTRIIN ? NUTRIIN : {
      subtitle: 'Appointments and reminders',
      promo: 'Book your studio appointment in seconds and get a reminder on your phone.',
      description: 'Book an appointment at your studio in seconds. Enter the code your studio gave you and you will see only your studio: its free days and hours — only really free hours are shown, your own and past appointments are marked in the calendar. The app reminds you a few hours before your appointment with a notification on your phone, and in “My profile” you can move or cancel it, see the studio’s address, hours and directions, and read its rules. Studios that use the XEMS training system also offer a training profile (so the trainer can set up your sessions safely), your progress from the studio’s scale and trainings, and daily nutrition guidance. The app is in Bulgarian. You can delete your data at any time.',
      keywords: 'booking,appointment,studio,training,fitness,EMS,reminder,schedule,progress',
      support: 'https://biocode.website/studio-support.html',
      privacy: 'https://biocode.website/studio-privacy.html',
      notes: [
        'The app has no accounts or logins. It is a booking utility for fitness/EMS studios: studios are added by the operator;',
        'a client picks a studio and books an appointment that takes place ON SITE at the studio (a physical service — payment is',
        'made in person, Guideline 3.1.3(e); no In-App Purchase is used and nothing digital is sold).',
        '',
        'How to test (all labels are in Bulgarian):',
        '1. Open the app. Choose "Demo Studio" in the list (or type the code "demo" and tap "Отвори").',
        '2. First open: enter any name, e-mail and phone (e.g. "Test User", test@example.com, 0888123456), tick the rules box',
        '   ("Приемам правилата и условията"), tap "Продължи".',
        '3. Tap a day in bold, then one or more free hours. A dark bar appears at the bottom: tap "Запази", then "Запази N часа".',
        '4. In the confirmation, tap "Включи напомнянията": only then the app asks to allow notifications (fully usable if',
        '   declined). It schedules local reminders on the device for that appointment (the evening before at 19:00 and',
        '   4 hours before) — not push notifications, normal alerts that respect Focus / Do Not Disturb; never used for marketing.',
        '   Optional, off by default: "Моят профил" -> "Напомняния" -> "Моята седмица" (a Sunday-evening overview of the week).',
        '   Push notifications (APNs, the same permission): only when the studio itself books or cancels an appointment for the user,',
        '   or sends a service message (e.g. "closed tomorrow") to users who have appointments ahead. Never marketing.',
        '   Studio links (https://biocode.website/studio.html?...) open in the app when it is installed (Associated Domains).',
        '   Tapping a reminder opens the full-screen "Твоята тренировка" (the appointment, a countdown, directions, change/cancel).',
        '5. "Моят профил" (button at the bottom right) -> "Моите часове" -> "Промени" to move or cancel an appointment.',
        '6. "Моят профил" -> "Моите данни" -> "Изтрий данните ми" deletes the user\'s data (Guideline 5.1.1(v)).',
        '',
        'Training profile, progress and nutrition (only in studios that use the XEMS training system; Demo Studio has it on):',
        '7. "Моят профил" -> "Профил за тренировките": sex, birth year, height, weight, goal, activity, focus areas. The question',
        '   "is there a medical reason not to train with EMS" is optional; if answered, a SEPARATE consent tick is required before',
        '   anything is sent, and it goes only to that studio for a safe session (no diagnosis, no medical claims).',
        '8. "Хранене": daily calories, protein and water as general guidance from the profile and the studio scale (not a diet or',
        '   treatment). "Моите цели и план" opens the client\'s results (body analysis, trainings) from the studio after a training or a weigh-in.',
        'This data is used only for the user\'s own trainings: no ads, no tracking, no analytics, not shared with third parties',
        'other than the studio\'s own training system. It is described in the privacy policy and in the App Privacy answers.',
        '',
        'Apple Health (read only, optional): "Моят профил" -> "Лични данни и известия" -> "Активност за треньора" -> "Свържи Apple Health".',
        'Only after that tap, and only in the 3 hours before the user\'s own booked appointment, the app reads a day summary',
        '(steps, sleep, resting heart rate, HRV, workouts, weight) and sends it only to the user\'s studio so the trainer can set',
        'the EMS session intensity. Since 1.4 this also works with the app closed: HealthKit background delivery (new steps),',
        'a background app refresh and a silent push from the studio server 10 minutes before the appointment (no alert, no',
        'sound, only to clients who connected Apple Health) wake the app, which reads and sends the summary without any screen,',
        'so the client does not have to open the app before each session. Nothing is read or sent outside that window or',
        'without the consent. No ads, never shared or sold, never written to Health. "Спри и изтрий" stops it and deletes it at once.',
        '',
        'Privacy policy, support and rules: "Моят профил" and the buttons at the top of the studio page.',
        'The only notifications are reminders for the user\'s own booked appointments.',
        'The studios\' own admin tools are web-only and are not part of this app.',
        'Contact: radilov.k@gmail.com',
      ].join('\n'),
    };
    await step('съдържание от трети страни (права)', async () => { await api('PATCH', `/v1/apps/${app.id}`, { data: { type: 'apps', id: app.id, attributes: { contentRightsDeclaration: 'USES_THIRD_PARTY_CONTENT' } } }); });
    // app info: categories, subtitle, privacy URL, age rating
    const infos = (await api('GET', `/v1/apps/${app.id}/appInfos`)).data;
    const info = infos.find((i) => !/READY_FOR_SALE|REMOVED/.test(i.attributes.appStoreState || '')) || infos[0];
    await step('категории', async () => { await api('PATCH', `/v1/appInfos/${info.id}`, { data: { type: 'appInfos', id: info.id, relationships: {
      primaryCategory: { data: { type: 'appCategories', id: 'HEALTH_AND_FITNESS' } }, secondaryCategory: { data: { type: 'appCategories', id: T.secondaryCategory || 'LIFESTYLE' } } } } }); });
    await step('подзаглавие и политика за поверителност', async () => {
      const locs = (await api('GET', `/v1/appInfos/${info.id}/appInfoLocalizations`)).data;
      const loc = locs.find((l) => l.attributes.locale === locale) || locs[0];
      await api('PATCH', `/v1/appInfoLocalizations/${loc.id}`, { data: { type: 'appInfoLocalizations', id: loc.id, attributes: { subtitle: T.subtitle, privacyPolicyUrl: T.privacy } } });
    });
    await step('възрастов рейтинг (всичко „няма“)', async () => {
      const ar = (await api('GET', `/v1/appInfos/${info.id}/ageRatingDeclaration`)).data;
      const none = ['alcoholTobaccoOrDrugUseOrReferences', 'contests', 'gamblingSimulated', 'horrorOrFearThemes', 'matureOrSuggestiveThemes', 'medicalOrTreatmentInformation',
        'profanityOrCrudeHumor', 'sexualContentGraphicAndNudity', 'sexualContentOrNudity', 'violenceCartoonOrFantasy', 'violenceRealistic', 'violenceRealisticProlongedGraphicOrSadistic'];
      const no = ['gambling', 'unrestrictedWebAccess', 'lootBox', 'messagingAndChat', 'parentalControls', 'ageAssurance', 'advertising', 'userGeneratedContent', 'healthOrWellnessTopics'];
      const attributes = {}; none.forEach((k) => { attributes[k] = 'NONE'; }); no.forEach((k) => { attributes[k] = false; });
      // Nutriin: общи хранителни насоки (не лечение) — „рядко/леко“ медицинска информация и уелнес теми
      if (IS_NUTRIIN) { attributes.medicalOrTreatmentInformation = 'INFREQUENT_OR_MILD'; attributes.healthOrWellnessTopics = true; }
      // Apple adds required questions over time: whatever it reports as missing is answered "no"
      for (let i = 0; i < 12; i++) {
        try { await api('PATCH', `/v1/ageRatingDeclarations/${ar.id}`, { data: { type: 'ageRatingDeclarations', id: ar.id, attributes } }); return; }
        catch (e) {
          const named = [...String(e.message).matchAll(/attribute '(\w+)'/g)].map((m) => m[1]);
          if (!named.length) throw e;
          let changed = false;
          for (const k of named) {   // new question -> "no"; a question that wants a level instead of yes/no -> "NONE"
            const next = k === 'medicalOrTreatmentInformation' && attributes[k] === 'INFREQUENT_OR_MILD' ? 'INFREQUENT'   // новото име на нивото
              : k in attributes ? (typeof attributes[k] === 'boolean' ? 'NONE' : attributes[k]) : false;
            if (next !== attributes[k]) { attributes[k] = next; changed = true; }
          }
          if (!changed) throw e;
        }
      }
    });
    await step('цена: безплатно', async () => {
      const pts = (await api('GET', `/v1/apps/${app.id}/appPricePoints?filter[territory]=USA&limit=200`)).data;
      const free = pts.find((p) => Number(p.attributes.customerPrice) === 0);
      if (!free) throw new Error('няма безплатна ценова точка');
      await api('POST', '/v1/appPriceSchedules', { data: { type: 'appPriceSchedules', relationships: {
        app: { data: { type: 'apps', id: app.id } }, baseTerritory: { data: { type: 'territories', id: 'USA' } }, manualPrices: { data: [{ type: 'appPrices', id: '${p1}' }] } } },
        included: [{ type: 'appPrices', id: '${p1}', attributes: { startDate: null }, relationships: { appPricePoint: { data: { type: 'appPricePoints', id: free.id } } } }] });
    });
    // version: texts, build, review notes
    const vers = (await api('GET', `/v1/apps/${app.id}/appStoreVersions?limit=10`)).data;
    const ver = vers.find((v) => /PREPARE_FOR_SUBMISSION|DEVELOPER_REJECTED|REJECTED/.test(v.attributes.appStoreState || v.attributes.appVersionState || '')) || vers[0];
    if (!ver) fail('Няма версия за подготвяне.');
    console.log(`Версия ${ver.attributes.versionString} (${ver.attributes.appStoreState || ver.attributes.appVersionState})`);
    await step('описание, ключови думи, поддръжка', async () => {
      const locs = (await api('GET', `/v1/appStoreVersions/${ver.id}/appStoreVersionLocalizations`)).data;
      const loc = locs.find((l) => l.attributes.locale === locale) || locs[0];
      await api('PATCH', `/v1/appStoreVersionLocalizations/${loc.id}`, { data: { type: 'appStoreVersionLocalizations', id: loc.id, attributes: {
        description: T.description, keywords: T.keywords, promotionalText: T.promo, supportUrl: T.support, marketingUrl: T.marketing || 'https://biocode.website/studio-support.html',
        ...(vers.length > 1 ? { whatsNew: process.env.WHATS_NEW || 'Activity for the trainer now works without opening the app: once you have connected Apple Health, your day reaches your trainer before your session by itself. Nutrition tips also use your steps and weight from Apple Health.' } : {}) } } });
    });
    await step('авторско право', async () => {
      await api('PATCH', `/v1/appStoreVersions/${ver.id}`, { data: { type: 'appStoreVersions', id: ver.id, attributes: { copyright: `${new Date().getFullYear()} Biocode` } } });
    });
    await step('най-новият готов build към версията', async () => {
      const builds = (await api('GET', `/v1/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=5`)).data;
      const b = builds.find((x) => x.attributes.processingState === 'VALID' && !x.attributes.expired);
      if (!b) throw new Error('още няма обработен build (изчакай обработката в Apple)');
      await api('PATCH', `/v1/appStoreVersions/${ver.id}/relationships/build`, { data: { type: 'builds', id: b.id } });
      return `build ${b.attributes.version}`;
    });
    await step('бележки за ревюиращия', async () => {
      let rd; try { rd = (await api('GET', `/v1/appStoreVersions/${ver.id}/appStoreReviewDetail`)).data; } catch (_) { rd = null; }
      // contact of the person Apple may call: GitHub secret REVIEW_CONTACT = "First|Last|+359...|email" (the repo is public)
      const [cf, cl, cp, ce] = String(process.env.REVIEW_CONTACT || '').split('|').map((x) => x.trim());
      const contact = cf && cl && cp && ce ? { contactFirstName: cf, contactLastName: cl, contactPhone: cp, contactEmail: ce } : {};
      if (!contact.contactEmail && rd && !rd.attributes.contactEmail) throw new Error('липсва секрет REVIEW_CONTACT (Име|Фамилия|телефон|имейл)');
      // Nutriin иска вход: демо акаунтът (име и парола) се въвежда само в App Store Connect — тук не се пипа
      const demo = { demoAccountRequired: IS_NUTRIIN };
      if (rd) await api('PATCH', `/v1/appStoreReviewDetails/${rd.id}`, { data: { type: 'appStoreReviewDetails', id: rd.id, attributes: { notes: T.notes, ...demo, ...contact } } });
      else await api('POST', '/v1/appStoreReviewDetails', { data: { type: 'appStoreReviewDetails', attributes: { notes: T.notes, ...demo, ...contact },
        relationships: { appStoreVersion: { data: { type: 'appStoreVersions', id: ver.id } } } } });
    });
    console.log(IS_NUTRIIN
      ? '\nОстава (само ти, в App Store Connect): App Privacy въпросник; App Review → Sign-in required: демо акаунтът (имейл и парола).'
      : '\nОстава (само ти, в App Store Connect): App Privacy въпросник, DSA (не съм търговец), контакт за ревюто (име, телефон), скрийншоти.');
  } else if (action === 'demo') {
    // Демо акаунтът за ревюто (scripts/ios-review-demo.mjs): имейл и парола в Sign-in information на версията
    const { DEMO_EMAIL: name, DEMO_PASSWORD: password } = process.env;
    if (!name || !password) fail('Липсват DEMO_EMAIL / DEMO_PASSWORD.');
    const app = (await api('GET', `/v1/apps?filter[bundleId]=${encodeURIComponent(BUNDLE)}`)).data[0];
    if (!app) fail('Няма приложение в App Store Connect.');
    const vers = (await api('GET', `/v1/apps/${app.id}/appStoreVersions?limit=10`)).data;
    const ver = vers.find((v) => /PREPARE_FOR_SUBMISSION|DEVELOPER_REJECTED|REJECTED/.test(v.attributes.appStoreState || ''));
    if (!ver) fail('Няма версия за подготвяне.');
    let rd; try { rd = (await api('GET', `/v1/appStoreVersions/${ver.id}/appStoreReviewDetail`)).data; } catch (_) { rd = null; }
    const attributes = { demoAccountRequired: true, demoAccountName: name, demoAccountPassword: password };
    if (rd) await api('PATCH', `/v1/appStoreReviewDetails/${rd.id}`, { data: { type: 'appStoreReviewDetails', id: rd.id, attributes } });
    else await api('POST', '/v1/appStoreReviewDetails', { data: { type: 'appStoreReviewDetails', attributes, relationships: { appStoreVersion: { data: { type: 'appStoreVersions', id: ver.id } } } } });
    console.log(`✓ демо акаунтът е в App Store Connect (версия ${ver.attributes.versionString})`);
  } else if (action === 'demo-check') {
    // Работи ли демо акаунтът от App Store Connect: вход с имейла и паролата оттам (Firebase) и планът в профила.
    // Паролата не се печата.
    const app = (await api('GET', `/v1/apps?filter[bundleId]=${encodeURIComponent(BUNDLE)}`)).data[0];
    if (!app) fail('Няма приложение в App Store Connect.');
    const vers = (await api('GET', `/v1/apps/${app.id}/appStoreVersions?limit=10`)).data;
    const ver = vers[0];
    const rd = (await api('GET', `/v1/appStoreVersions/${ver.id}/appStoreReviewDetail`)).data;
    const { demoAccountName: email, demoAccountPassword: password } = rd.attributes;
    if (!email || !password) fail('В App Store Connect няма демо акаунт.');
    console.log(`Версия ${ver.attributes.versionString} (${ver.attributes.appStoreState}) · демо акаунт ${email.replace(/^(.).*(@.*)$/, '$1***$2')}`);
    const FIREBASE_WEB_KEY = 'AIzaSyAZvIAAzP-6CBzQlQvoJTy-Iq24fBAPrJY';   // публичният ключ на сайта (firebase config)
    const si = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FIREBASE_WEB_KEY}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Referer: 'https://nutriin.app/' },
      body: JSON.stringify({ email, password, returnSecureToken: true }) });
    const sj = await si.json().catch(() => ({}));
    if (!si.ok) fail(`Входът НЕ работи: ${(sj.error && sj.error.message) || si.status} — паролата в App Store Connect не е вярна.`);
    console.log('✓ входът работи (имейлът и паролата от App Store Connect)');
    const userId = `fb_${sj.localId}`;
    const pr = await fetch(`https://aidiet.radilov-k.workers.dev/api/user/profile?userId=${encodeURIComponent(userId)}&email=${encodeURIComponent(email)}`, {
      headers: { Authorization: `Bearer ${sj.idToken}` } });
    const pj = await pr.json().catch(() => ({}));
    const plan = pj.plan || pj.profile?.plan || pj.dietPlan || null;
    const days = plan && plan.weekPlan ? Object.keys(plan.weekPlan).length : 0;
    if (!pr.ok || !days) fail(`Профилът няма план (${pr.status}, ключове: ${Object.keys(pj).slice(0, 12).join(', ')}).`);
    console.log(`✓ планът е в профила: ${days} дни`);
  } else if (action === 'review') {
    // Състоянието на ревюто и всичко, което API-то дава за отказа (връзките на ресурсите — за нови крайни точки)
    const app = (await api('GET', `/v1/apps?filter[bundleId]=${encodeURIComponent(BUNDLE)}`)).data[0];
    if (!app) fail('Няма приложение в App Store Connect.');
    const subs = (await api('GET', `/v1/apps/${app.id}/reviewSubmissions?limit=5&include=items`)).data;
    for (const sub of subs) {
      console.log(`подаване ${sub.id}: ${JSON.stringify(sub.attributes)}`);
      console.log(`  връзки: ${Object.keys(sub.relationships || {}).join(', ')}`);
      const items = await api('GET', `/v1/reviewSubmissions/${sub.id}/items`).catch((e) => ({ data: [], e: e.message }));
      for (const it of items.data) {
        console.log(`  елемент ${it.id}: ${JSON.stringify(it.attributes)} · връзки: ${Object.keys(it.relationships || {}).join(', ')}`);
        for (const [rel, v] of Object.entries(it.relationships || {})) {
          if (!/appStoreVersion$/.test(rel) && v.links && v.links.related) {
            const r = await api('GET', v.links.related.replace('https://api.appstoreconnect.apple.com', '')).catch((e) => ({ e: e.message }));
            console.log(`    ${rel}: ${JSON.stringify(r.data || r.e).slice(0, 1500)}`);
          }
        }
      }
      for (const [rel, v] of Object.entries(sub.relationships || {})) {
        if (rel !== 'items' && rel !== 'app' && v.links && v.links.related) {
          const r = await api('GET', v.links.related.replace('https://api.appstoreconnect.apple.com', '')).catch((e) => ({ e: e.message }));
          console.log(`  ${rel}: ${JSON.stringify(r.data || r.e).slice(0, 1500)}`);
        }
      }
    }
    const vers = (await api('GET', `/v1/apps/${app.id}/appStoreVersions?limit=3`)).data;
    for (const v of vers) console.log(`версия ${v.attributes.versionString}: ${v.attributes.appStoreState} / ${v.attributes.appVersionState || ''} · връзки: ${Object.keys(v.relationships || {}).join(', ')}`);
  } else if (action === 'testflight') {
    // an internal TestFlight group with every team member who may test (their Apple ID gets the TestFlight invitation)
    const app = (await api('GET', `/v1/apps?filter[bundleId]=${encodeURIComponent(BUNDLE)}`)).data[0];
    if (!app) fail('Няма приложение в App Store Connect.');
    const groups = (await api('GET', `/v1/apps/${app.id}/betaGroups?limit=50`)).data;
    let g = groups.find((x) => x.attributes.isInternalGroup);
    if (!g) {
      g = (await api('POST', '/v1/betaGroups', { data: { type: 'betaGroups', attributes: { name: 'Вътрешни тестери', isInternalGroup: true, hasAccessToAllBuilds: true },
        relationships: { app: { data: { type: 'apps', id: app.id } } } } })).data;
      console.log('✓ вътрешна група „Вътрешни тестери“ (всички build-ове)');
    } else console.log(`✓ групата „${g.attributes.name}“ вече има`);
    const users = (await api('GET', '/v1/users?limit=50')).data.filter((u) => (u.attributes.roles || []).some((r) => ['ADMIN', 'ACCOUNT_HOLDER', 'APP_MANAGER', 'DEVELOPER'].includes(r)));
    for (const u of users) {
      const em = u.attributes.username;
      try {
        await api('POST', '/v1/betaTesters', { data: { type: 'betaTesters', attributes: { email: em, firstName: u.attributes.firstName, lastName: u.attributes.lastName },
          relationships: { betaGroups: { data: [{ type: 'betaGroups', id: g.id }] } } } });
        console.log(`✓ тестер: ${u.attributes.firstName} ${u.attributes.lastName} (${em.replace(/^(.).*(@.*)$/, '$1***$2')})`);
      } catch (e) { console.log(`• ${em.replace(/^(.).*(@.*)$/, '$1***$2')}: ${String(e.message).slice(0, 160)}`); }
    }
  } else if (action === 'screenshots') {
    const app = (await api('GET', `/v1/apps?filter[bundleId]=${encodeURIComponent(BUNDLE)}`)).data[0];
    if (!app) fail('Няма приложение в App Store Connect.');
    const vers = (await api('GET', `/v1/apps/${app.id}/appStoreVersions?limit=10`)).data;
    const ver = vers.find((v) => /PREPARE_FOR_SUBMISSION|DEVELOPER_REJECTED|REJECTED/.test(v.attributes.appStoreState || '')) || vers[0];
    const locs = (await api('GET', `/v1/appStoreVersions/${ver.id}/appStoreVersionLocalizations`)).data;
    const loc = locs.find((l) => l.attributes.locale === (app.attributes.primaryLocale || 'en-US')) || locs[0];
    const type = 'APP_IPHONE_67';
    const sets = (await api('GET', `/v1/appStoreVersionLocalizations/${loc.id}/appScreenshotSets`)).data;
    let set = sets.find((x) => x.attributes.screenshotDisplayType === type);
    if (!set) set = (await api('POST', '/v1/appScreenshotSets', { data: { type: 'appScreenshotSets', attributes: { screenshotDisplayType: type },
      relationships: { appStoreVersionLocalization: { data: { type: 'appStoreVersionLocalizations', id: loc.id } } } } })).data;
    for (const old of (await api('GET', `/v1/appScreenshotSets/${set.id}/appScreenshots`)).data) await api('DELETE', `/v1/appScreenshots/${old.id}`);
    const dir = new URL(IS_NUTRIIN ? NUTRIIN.screenshots : '../studio-app/store/', import.meta.url);
    const files = readdirSync(dir).filter((f) => /^\d.*\.png$/.test(f)).sort();
    for (const f of files) {
      const buf = readFileSync(new URL(f, dir));
      const sh = await api('POST', '/v1/appScreenshots', { data: { type: 'appScreenshots', attributes: { fileName: f, fileSize: buf.length },
        relationships: { appScreenshotSet: { data: { type: 'appScreenshotSets', id: set.id } } } } });
      for (const op of sh.data.attributes.uploadOperations) {
        const resp = await fetch(op.url, { method: op.method, headers: Object.fromEntries(op.requestHeaders.map((h) => [h.name, h.value])), body: buf.subarray(op.offset, op.offset + op.length) });
        if (!resp.ok) throw new Error(`качване на ${f}: ${resp.status}`);
      }
      await api('PATCH', `/v1/appScreenshots/${sh.data.id}`, { data: { type: 'appScreenshots', id: sh.data.id, attributes: { uploaded: true, sourceFileChecksum: createHash('md5').update(buf).digest('hex') } } });
      console.log(`✓ ${f}`);
    }
    console.log(`Качени ${files.length} скрийншота (${type}).`);
  } else if (action === 'submit') {
    const app = (await api('GET', `/v1/apps?filter[bundleId]=${encodeURIComponent(BUNDLE)}`)).data[0];
    if (!app) fail('Няма приложение в App Store Connect.');
    const vers = (await api('GET', `/v1/apps/${app.id}/appStoreVersions?limit=10`)).data;
    const ver = vers.find((v) => /PREPARE_FOR_SUBMISSION|DEVELOPER_REJECTED|REJECTED/.test(v.attributes.appStoreState || ''));
    if (!ver) fail(`Няма версия, готова за подаване (${vers.map((v) => v.attributes.appStoreState).join(', ') || 'няма версии'}).`);
    const problems = [];
    const b = (await api('GET', `/v1/appStoreVersions/${ver.id}/build`).catch(() => ({ data: null }))).data;
    if (!b) problems.push('няма прикачен build');
    else if (b.attributes.processingState !== 'VALID') problems.push(`build ${b.attributes.version} е ${b.attributes.processingState}`);
    const locs = (await api('GET', `/v1/appStoreVersions/${ver.id}/appStoreVersionLocalizations`)).data;
    const loc = locs.find((l) => l.attributes.locale === (app.attributes.primaryLocale || 'en-US')) || locs[0];
    if (!loc.attributes.description) problems.push('няма описание');
    const sets = (await api('GET', `/v1/appStoreVersionLocalizations/${loc.id}/appScreenshotSets`)).data;
    let shots = 0; for (const x of sets) shots += (await api('GET', `/v1/appScreenshotSets/${x.id}/appScreenshots`)).data.length;
    if (!shots) problems.push('няма скрийншоти');
    const rd = (await api('GET', `/v1/appStoreVersions/${ver.id}/appStoreReviewDetail`).catch(() => ({ data: null }))).data;
    if (!rd || !rd.attributes.contactEmail || !rd.attributes.contactPhone || !rd.attributes.notes) problems.push('липсва контакт или бележки за ревюиращия');
    if (IS_NUTRIIN && rd && (!rd.attributes.demoAccountName || !rd.attributes.demoAccountPassword)) problems.push('липсва демо акаунтът (App Review → Sign-in required: имейл и парола)');
    if (problems.length) fail(`Не е готово за подаване: ${problems.join('; ')}.`);
    console.log(`✓ проверките минаха: build ${b.attributes.version}, ${shots} скрийншота, контакт и бележки`);
    await api('PATCH', `/v1/appStoreVersions/${ver.id}`, { data: { type: 'appStoreVersions', id: ver.id, attributes: { releaseType: 'AFTER_APPROVAL' } } })
      .then(() => console.log('✓ публикуване: веднага след одобрение'), (e) => console.log(`• releaseType: ${String(e.message).slice(0, 160)}`));
    // След отказ: същото подаване (UNRESOLVED_ISSUES) — елементите се отбелязват като оправени и се подава отново
    let sub = (await api('GET', `/v1/apps/${app.id}/reviewSubmissions?filter[platform]=IOS&filter[state]=UNRESOLVED_ISSUES&limit=5`).catch(() => ({ data: [] }))).data[0];
    if (sub) {
      const items = (await api('GET', `/v1/reviewSubmissions/${sub.id}/items?limit=20`)).data;
      for (const it of items) {
        if (it.attributes.state === 'REJECTED' || it.attributes.state === 'UNRESOLVED_ISSUES') {
          await api('PATCH', `/v1/reviewSubmissionItems/${it.id}`, { data: { type: 'reviewSubmissionItems', id: it.id, attributes: { resolved: true } } })
            .then(() => console.log(`✓ елемент ${it.id}: отбелязан като оправен`), (e) => console.log(`• елемент ${it.id}: ${String(e.message).slice(0, 200)}`));
        }
      }
      const again = await api('PATCH', `/v1/reviewSubmissions/${sub.id}`, { data: { type: 'reviewSubmissions', id: sub.id, attributes: { submitted: true } } });
      console.log(`✓ ПОДАДЕНО ОТНОВО за ревю (състояние: ${again.data.attributes.state}).`);
      process.exit(0);
    }
    if (!sub) sub = (await api('GET', `/v1/apps/${app.id}/reviewSubmissions?filter[platform]=IOS&filter[state]=READY_FOR_REVIEW&limit=5`).catch(() => ({ data: [] }))).data[0];
    if (!sub) sub = (await api('POST', '/v1/reviewSubmissions', { data: { type: 'reviewSubmissions', attributes: { platform: 'IOS' }, relationships: { app: { data: { type: 'apps', id: app.id } } } } })).data;
    await api('POST', '/v1/reviewSubmissionItems', { data: { type: 'reviewSubmissionItems', relationships: {
      reviewSubmission: { data: { type: 'reviewSubmissions', id: sub.id } }, appStoreVersion: { data: { type: 'appStoreVersions', id: ver.id } } } } })
      .catch((e) => { if (!/already|exists|duplicate/i.test(e.message)) throw e; });
    const done = await api('PATCH', `/v1/reviewSubmissions/${sub.id}`, { data: { type: 'reviewSubmissions', id: sub.id, attributes: { submitted: true } } });
    console.log(`✓ ПОДАДЕНО за ревю (състояние: ${done.data.attributes.state}).`);
  } else if (action === 'availability') {
    const app = (await api('GET', `/v1/apps?filter[bundleId]=${encodeURIComponent(BUNDLE)}`)).data[0];
    if (!app) fail('Няма приложение в App Store Connect.');
    // fix = every country; a list of country codes (e.g. BGR or BGR,GRC) = only those
    const arg = String(process.argv[3] || '').trim().toUpperCase();
    const fix = arg === 'FIX';
    const only = !fix && /^[A-Z]{3}(,[A-Z]{3})*$/.test(arg) ? arg.split(',') : null;
    // -CHN (или -CHN,RUS) — всички държави без тези (Китай иска държавни регистрации за AI и сигурност)
    const except = !fix && /^-[A-Z]{3}(,[A-Z]{3})*$/.test(arg) ? arg.slice(1).split(',') : null;
    let av = null;
    try { av = (await api('GET', `/v1/apps/${app.id}/appAvailabilityV2`)).data; } catch (e) { if (e.status !== 404) throw e; }
    let ta = [];
    if (av) {
      for (let next = `/v2/appAvailabilities/${av.id}/territoryAvailabilities?limit=200&include=territory`; next;) {
        const r = await api('GET', next.replace('https://api.appstoreconnect.apple.com', ''));
        ta = ta.concat(r.data);
        next = r.links && r.links.next;
      }
    }
    const terrOf = (t) => (t.relationships && t.relationships.territory && t.relationships.territory.data && t.relationships.territory.data.id) || '';
    const on = ta.filter((t) => t.attributes.available).length;
    console.log(av ? `Наличност: в ${on} от ${ta.length} държави (${ta.filter((t) => t.attributes.available).map(terrOf).slice(0, 12).join(', ') || 'никъде'}); нови държави автоматично: ${av.attributes.availableInNewTerritories ? 'да' : 'не'}` : 'Наличност: не е зададена (приложението не се продава никъде).');
    if (except) {
      if (!av) fail('Първо пусни availability с fix (за да се създаде наличността).');
      let n = 0;
      for (const t of ta) {
        const id = terrOf(t);
        if (!id) fail('Не се чете държавата на запис за наличност — нищо повече не е променено.');
        const want = !except.includes(id);
        if (t.attributes.available !== want) { await api('PATCH', `/v1/territoryAvailabilities/${t.id}`, { data: { type: 'territoryAvailabilities', id: t.id, attributes: { available: want } } }); n++; }
      }
      console.log(`✓ на продажба навсякъде без: ${except.join(', ')} (${n} промени)`);
      process.exit(0);
    }
    if (only) {
      if (!av) fail('Първо пусни availability с fix (за да се създаде наличността), после с кода на държавата.');
      let n = 0;
      for (const t of ta) {
        const id = terrOf(t);
        if (!id) fail('Не се чете държавата на запис за наличност — нищо повече не е променено.');
        const want = only.includes(id);
        if (t.attributes.available !== want) { await api('PATCH', `/v1/territoryAvailabilities/${t.id}`, { data: { type: 'territoryAvailabilities', id: t.id, attributes: { available: want } } }); n++; }
      }
      console.log(`✓ на продажба само в: ${only.join(', ')} (${n} промени)`);
      process.exit(0);
    }
    if (!fix) process.exit(0);
    if (!av) {
      const terr = (await api('GET', '/v1/territories?limit=200')).data;
      await api('POST', '/v2/appAvailabilities', { data: { type: 'appAvailabilities', attributes: { availableInNewTerritories: true },
        relationships: { app: { data: { type: 'apps', id: app.id } }, territoryAvailabilities: { data: terr.map((t) => ({ type: 'territoryAvailabilities', id: `\${${t.id}}` })) } } },
        included: terr.map((t) => ({ type: 'territoryAvailabilities', id: `\${${t.id}}`, attributes: { available: true }, relationships: { territory: { data: { type: 'territories', id: t.id } } } })) });
      console.log(`✓ на продажба във всички ${terr.length} държави`);
    } else {
      let n = 0;
      for (const t of ta.filter((x) => !x.attributes.available)) {
        await api('PATCH', `/v1/territoryAvailabilities/${t.id}`, { data: { type: 'territoryAvailabilities', id: t.id, attributes: { available: true } } }); n++;
      }
      console.log(`✓ включени още ${n} държави (общо ${ta.length})`);
    }
  } else if (action === 'new-version') {
    const vs = String(process.argv[3] || '').trim();
    if (!/^\d+\.\d+(\.\d+)?$/.test(vs)) fail('Дай номер на версията, напр. 1.1');
    const app = (await api('GET', `/v1/apps?filter[bundleId]=${encodeURIComponent(BUNDLE)}`)).data[0];
    if (!app) fail('Няма приложение в App Store Connect.');
    const vers = (await api('GET', `/v1/apps/${app.id}/appStoreVersions?limit=10`)).data;
    const open = vers.find((v) => /PREPARE_FOR_SUBMISSION|DEVELOPER_REJECTED|REJECTED/.test(v.attributes.appStoreState || ''));
    if (open) { console.log(`Вече има версия за подготвяне: ${open.attributes.versionString} (${open.attributes.appStoreState}).`); process.exit(0); }
    const made = await api('POST', '/v1/appStoreVersions', { data: { type: 'appStoreVersions', attributes: { platform: 'IOS', versionString: vs, releaseType: 'AFTER_APPROVAL' },
      relationships: { app: { data: { type: 'apps', id: app.id } } } } });
    console.log(`✓ нова версия ${made.data.attributes.versionString} (${made.data.attributes.appStoreState})`);
  } else if (action === 'capability') {
    // the Bundle ID's capabilities that the app's entitlements need (studio-app/ios-extra/App.entitlements): push and the
    // studio links. Both are switched on through Apple's API; the App Store profile made for each build then carries them.
    const found = await api('GET', `/v1/bundleIds?filter[identifier]=${encodeURIComponent(BUNDLE)}&limit=5&include=bundleIdCapabilities`);
    const bid = found.data.find((b) => b.attributes.identifier === BUNDLE);
    if (!bid) fail(`Няма Bundle ID ${BUNDLE}.`);
    const have = (found.included || []).filter((c) => c.type === 'bundleIdCapabilities').map((c) => c.attributes.capabilityType);
    // APP_CAPABILITIES: за Nutriin — HEALTHKIT,ASSOCIATED_DOMAINS,PUSH_NOTIFICATIONS (build-ios.yml); студиото — по подразбиране
    const wanted = (process.env.APP_CAPABILITIES || 'PUSH_NOTIFICATIONS,ASSOCIATED_DOMAINS').split(',').map((x) => x.trim()).filter(Boolean);
    for (const type of wanted) {
      if (have.includes(type)) { console.log(`✓ ${type}`); continue; }
      await api('POST', '/v1/bundleIdCapabilities', { data: { type: 'bundleIdCapabilities', attributes: { capabilityType: type },
        relationships: { bundleId: { data: { type: 'bundleIds', id: bid.id } } } } });
      console.log(`✓ ${type} — включено сега`);
    }
    // the Team ID (public: it is in every signed app) for .well-known/apple-app-site-association — spaced, since the
    // same value is also a GitHub secret and the log would hide it
    if (bid.attributes.seedId) console.log(`Team ID (без интервалите): ${bid.attributes.seedId.split('').join(' ')}`);
  } else if (action === 'cancel') {
    // takes a version that waits for review back (Apple has not started): a newer build can then be attached and
    // the same version submitted again — one review, not two
    const app = (await api('GET', `/v1/apps?filter[bundleId]=${encodeURIComponent(BUNDLE)}`)).data[0];
    const subs = (await api('GET', `/v1/apps/${app.id}/reviewSubmissions?filter[platform]=IOS&limit=10`)).data;
    const open = subs.filter((x) => /WAITING_FOR_REVIEW|READY_FOR_REVIEW/.test(x.attributes.state || ''));
    if (!open.length) { console.log('Няма подаване, което чака ревю (' + subs.map((x) => x.attributes.state).join(', ') + ').'); process.exit(0); }
    for (const x of open) {
      await api('PATCH', `/v1/reviewSubmissions/${x.id}`, { data: { type: 'reviewSubmissions', id: x.id, attributes: { canceled: true } } });
      console.log(`✓ отменено подаване ${x.id} (${x.attributes.state})`);
    }
  } else if (action === 'delete-cert') {
    const id = String(process.argv[3] || '').trim();
    if (!/^[A-Z0-9]{6,20}$/.test(id)) fail('Дай id на сертификат (от действието certs).');
    await api('DELETE', `/v1/certificates/${id}`);
    console.log(`✓ Изтрит сертификат ${id}`);
  } else {
    fail('действие: check | bundle-id | status | certs | metadata | testflight | screenshots | submit | cancel | availability | new-version | capability | delete-cert');
  }
} catch (e) {
  console.log(String(e.message).split(' | ').join('\n  • '));   // целият отказ, по ред (анотацията се реже)
  fail(String(e.message).slice(0, 600));
}
