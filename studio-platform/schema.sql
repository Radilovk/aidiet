-- Studio platform (many studios, one worker): Cloudflare D1, binding STUDIO_DB.
--   npx wrangler d1 create studios
--   npx wrangler d1 execute studios --remote --file=studio-platform/schema.sql

-- one row per studio: its slug is the subdomain (burgas.<domain>)
CREATE TABLE IF NOT EXISTS studios (
  id TEXT PRIMARY KEY,                 -- slug: a-z 0-9 -
  settings TEXT NOT NULL DEFAULT '{}', -- JSON, see studio-platform/settings.js
  secrets TEXT NOT NULL DEFAULT '{}',  -- JSON: the studio's Stripe keys (secret one encrypted)
  pin_hash TEXT NOT NULL,              -- the 5-digit admin code: PBKDF2
  version INTEGER NOT NULL DEFAULT 1,  -- bumped on every settings change (the app's cached copy)
  created_at INTEGER NOT NULL
);

-- a studio's clients, by phone (the Viber number): who they are, their device token, saved card and code
CREATE TABLE IF NOT EXISTS clients (
  studio_id TEXT NOT NULL,
  phone TEXT NOT NULL,                 -- +359…
  name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  token_hash TEXT NOT NULL DEFAULT '', -- the phone's own key (my hours, cancel, the saved card)
  stripe_customer TEXT NOT NULL DEFAULT '',
  card_pm TEXT NOT NULL DEFAULT '',
  card_brand TEXT NOT NULL DEFAULT '',
  card_last4 TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',       -- the code the client books with (kept until it ends)
  created_at INTEGER NOT NULL,
  PRIMARY KEY (studio_id, phone)
);

CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL,
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL,             -- the training only; the studio's buffer is kept around it
  status TEXT NOT NULL,                -- booked | canceled | noshow
  phone TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  card_pm TEXT NOT NULL DEFAULT '',
  card_last4 TEXT NOT NULL DEFAULT '',
  stripe_customer TEXT NOT NULL DEFAULT '',
  gcal_event TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'app',  -- app | admin
  late_cancel INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  changed_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS bookings_time ON bookings (studio_id, status, start_ms);
CREATE INDEX IF NOT EXISTS bookings_phone ON bookings (studio_id, phone, start_ms);

-- promo codes / packages / vouchers: each studio its own
CREATE TABLE IF NOT EXISTS codes (
  studio_id TEXT NOT NULL,
  code TEXT NOT NULL COLLATE NOCASE,
  label TEXT NOT NULL DEFAULT '',
  uses_left INTEGER,                   -- NULL: no limit
  per_client INTEGER,                  -- NULL: no limit; else hours one phone may book with it
  valid_to INTEGER,                    -- ms; NULL: no end
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (studio_id, code)
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL,
  expires_ms INTEGER NOT NULL
);

-- the client's phones for push notifications (studio app 1.2+, iOS): only what the studio changes for them / tells them
CREATE TABLE IF NOT EXISTS push_tokens (
  studio_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  token TEXT NOT NULL,                 -- APNs device token (hex)
  created_at INTEGER NOT NULL,
  PRIMARY KEY (studio_id, token)
);
CREATE INDEX IF NOT EXISTS push_tokens_phone ON push_tokens (studio_id, phone);

-- a studio with "Вход с ПИН" (settings.pinLogin): the client's own 4-digit PIN (PBKDF2). pin_hash '' = reset by the
-- studio: the next sign-in with this phone sets a new one. Studios without pinLogin never read this table.
CREATE TABLE IF NOT EXISTS client_pins (
  studio_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  pin_hash TEXT NOT NULL DEFAULT '',
  changed_at INTEGER NOT NULL,
  PRIMARY KEY (studio_id, phone)
);
CREATE INDEX IF NOT EXISTS client_pins_phone ON client_pins (phone);

-- a studio with services (settings.services): which one a booking is (its own length is the booking's end_ms)
CREATE TABLE IF NOT EXISTS booking_meta (
  booking_id TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL,
  service TEXT NOT NULL DEFAULT '',     -- the service's id
  service_name TEXT NOT NULL DEFAULT '',
  price REAL NOT NULL DEFAULT 0
);

-- offers, gifts and news from the studio (admin → Оферти): a window in the app when it opens, and — only to clients who
-- said yes in the app (promo_optin) — a phone notification. phones: the clients it is for (NULL: everybody, new ones too)
CREATE TABLE IF NOT EXISTS promos (
  id TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL,
  kind TEXT NOT NULL,                  -- gift | offer | news
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',       -- a studio code the client takes with one tap (action = code)
  action TEXT NOT NULL DEFAULT 'none', -- none | book | code
  audience TEXT NOT NULL DEFAULT '{}', -- JSON, how it was chosen (all / filter / phones)
  phones TEXT,                         -- JSON list, or NULL = everybody
  popup INTEGER NOT NULL DEFAULT 1,
  push INTEGER NOT NULL DEFAULT 0,
  pushed INTEGER NOT NULL DEFAULT 0,   -- devices the notification reached
  starts_ms INTEGER NOT NULL,
  ends_ms INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS promos_live ON promos (studio_id, active, ends_ms);
CREATE TABLE IF NOT EXISTS promo_seen (
  promo_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  seen_at INTEGER NOT NULL,
  act TEXT NOT NULL DEFAULT 'seen',    -- seen | use
  PRIMARY KEY (promo_id, phone)
);
-- the client's own yes / no to offers as phone notifications (asked in the app; off until they say yes)
CREATE TABLE IF NOT EXISTS promo_optin (
  studio_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  yes INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL,
  PRIMARY KEY (studio_id, phone)
);

-- a studio with its own calendars (settings.calendars, e.g. Тренировки / Процедури): which one a booking holds. Written
-- BEFORE its booking (so a check that sees the booking always sees its calendar); a booking without a row is in the main
-- one (the first). One person at a time in each calendar; a client never holds two hours that overlap, in any of them.
CREATE TABLE IF NOT EXISTS booking_cal (
  booking_id TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL,
  calendar TEXT NOT NULL
);

-- the client's cards and packages (settings.cards): bought before booking, in cash at the studio or with a card as the
-- guarantee (nothing is taken from it until the studio charges it in its admin page). Kept as they were sold (title,
-- items, prices): a later change of the studio's card does not change a sold one.
CREATE TABLE IF NOT EXISTS client_cards (
  id TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  card_id TEXT NOT NULL,               -- the studio's card it was sold from
  title TEXT NOT NULL,
  items TEXT NOT NULL,                 -- JSON [{ service, name, count }]
  extra TEXT NOT NULL DEFAULT '',      -- e.g. "подарък козметика"
  price REAL NOT NULL DEFAULT 0,
  cash_price REAL NOT NULL DEFAULT 0,  -- 0 = no lower price in cash
  days INTEGER NOT NULL DEFAULT 0,     -- valid N days from its activation (0 = no end)
  pay TEXT NOT NULL DEFAULT 'cash',    -- cash | card: how the client chose to pay
  status TEXT NOT NULL,                -- requested | active | canceled
  card_pm TEXT NOT NULL DEFAULT '',    -- the guarantee card (pay = card)
  card_last4 TEXT NOT NULL DEFAULT '',
  card_brand TEXT NOT NULL DEFAULT '',
  stripe_customer TEXT NOT NULL DEFAULT '',
  paid REAL NOT NULL DEFAULT 0,        -- what the studio took
  paid_how TEXT NOT NULL DEFAULT '',   -- cash | card
  payment TEXT NOT NULL DEFAULT '',    -- Stripe's PaymentIntent (charged from the card)
  refunded REAL NOT NULL DEFAULT 0,
  valid_to INTEGER,                    -- ms; set when activated
  created_at INTEGER NOT NULL,
  activated_at INTEGER,
  changed_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS client_cards_phone ON client_cards (studio_id, phone, status);
CREATE INDEX IF NOT EXISTS client_cards_status ON client_cards (studio_id, status, created_at);
-- an hour booked on a card: one of its hours (given back on a cancel in time; a no-show or a late cancel keeps it used)
CREATE TABLE IF NOT EXISTS card_uses (
  booking_id TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL,
  card TEXT NOT NULL,                  -- client_cards.id
  service TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS card_uses_card ON card_uses (card);

-- the phone's activity for the trainer (Apple Health / Health Connect, only after the client said yes in the app):
-- one summary per client and day, sent only before a booked hour (activity.js); kept 90 days, gone with "Изтрий данните ми"
CREATE TABLE IF NOT EXISTS client_activity (
  studio_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  day TEXT NOT NULL,                -- YYYY-MM-DD in the studio's time zone
  data TEXT NOT NULL,               -- JSON: steps, kcal, sleep, rhr/hrv (+ their 14-day norm), workouts in 48 h, weight
  at INTEGER NOT NULL,              -- when the phone read it
  checkin INTEGER,                  -- "Пристигнах" (ms)
  os TEXT,
  PRIMARY KEY (studio_id, phone, day)
);
CREATE INDEX IF NOT EXISTS client_activity_at ON client_activity (studio_id, at);

-- the desk (admin → Каса): what the studio sells besides the hours — its goods (with stock) and services (a single visit),
-- the sales (each with its own number, УНП, never deleted: a mistake is a storno), the shifts and the cash in / out.
-- Ready for a fiscal printer and a card terminal (fiscal / terminal columns), which are joined later.
CREATE TABLE IF NOT EXISTS pos_products (
  id TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'good',   -- good (kept in stock) | service (a single visit, a massage…: no stock)
  name TEXT NOT NULL,
  grp TEXT NOT NULL DEFAULT '',        -- the group on the desk: Напитки, Добавки…
  price REAL NOT NULL DEFAULT 0,
  vat TEXT NOT NULL DEFAULT 'Б',       -- the fiscal printer's VAT group (А 0 %, Б 20 %, Г 9 %…)
  barcode TEXT NOT NULL DEFAULT '',
  stock REAL NOT NULL DEFAULT 0,
  min_stock REAL NOT NULL DEFAULT 0,   -- below it: "малко наличност"
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  changed_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS pos_products_studio ON pos_products (studio_id, active);
CREATE TABLE IF NOT EXISTS pos_stock (
  id TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL,
  product TEXT NOT NULL,
  delta REAL NOT NULL,                 -- + in, − out
  kind TEXT NOT NULL,                  -- in (a delivery) | sale | storno | count (a stocktake) | out (written off)
  note TEXT NOT NULL DEFAULT '',
  sale_id TEXT NOT NULL DEFAULT '',
  by_name TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS pos_stock_product ON pos_stock (studio_id, product, at);
CREATE TABLE IF NOT EXISTS pos_shifts (
  id TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL,
  opened_at INTEGER NOT NULL,
  opened_by TEXT NOT NULL DEFAULT '',
  open_cash REAL NOT NULL DEFAULT 0,   -- the cash in the drawer at the start
  closed_at INTEGER,
  closed_by TEXT NOT NULL DEFAULT '',
  close_cash REAL,                     -- counted at the end
  expected_cash REAL                   -- what should have been there
);
CREATE INDEX IF NOT EXISTS pos_shifts_studio ON pos_shifts (studio_id, opened_at);
CREATE TABLE IF NOT EXISTS pos_sales (
  id TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL,
  no INTEGER NOT NULL,                 -- the studio's own running number
  unp TEXT NOT NULL,                   -- the sale's unique number (Наредба Н-18): device-operator-number
  shift_id TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'sale',   -- sale | storno (its sums negative, storno_of = the sale)
  storno_of TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  items TEXT NOT NULL,                 -- JSON [{ kind: good|service|svc|visit|card|fee, ref, name, qty, price, list, vat, card? }]
  total REAL NOT NULL,
  cash REAL NOT NULL DEFAULT 0,
  card REAL NOT NULL DEFAULT 0,
  given REAL NOT NULL DEFAULT 0,       -- the cash the client gave (the change = given − cash)
  by_name TEXT NOT NULL DEFAULT '',
  fiscal TEXT NOT NULL DEFAULT '',     -- '' (no printer) | pending | printed | failed
  fiscal_no TEXT NOT NULL DEFAULT '',
  terminal TEXT NOT NULL DEFAULT '',   -- the card terminal's answer, when one is joined
  stornoed INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS pos_sales_no ON pos_sales (studio_id, no);
CREATE INDEX IF NOT EXISTS pos_sales_at ON pos_sales (studio_id, at);
CREATE TABLE IF NOT EXISTS pos_cash (
  id TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL,
  shift_id TEXT NOT NULL,
  amount REAL NOT NULL,                -- + put in (служебно въвеждане), − taken out (служебно извеждане)
  note TEXT NOT NULL DEFAULT '',
  by_name TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL
);

-- a booked hour paid at the desk (График → „Плати“ → Каса): one sale per hour; a storno makes it unpaid again
CREATE TABLE IF NOT EXISTS pos_paid (
  booking_id TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL,
  sale_id TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS pos_paid_sale ON pos_paid (sale_id);

-- „Моето меню“ (menu.js): the client's answers (with the health ones — a separate consent), the specialist's draft and
-- the menu as it was sent. One row per client; "Изтрий данните ми" deletes it.
CREATE TABLE IF NOT EXISTS menus (
  studio_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  intake TEXT NOT NULL DEFAULT '',     -- JSON, normalizeIntake
  intake_at INTEGER NOT NULL DEFAULT 0,
  consent_at INTEGER NOT NULL DEFAULT 0,
  scale TEXT NOT NULL DEFAULT '',      -- JSON [{ t, w, fat, by }]: the last weigh-ins (XEMS)
  opts TEXT NOT NULL DEFAULT '',       -- JSON { w, kcal, meals, exclude, seed }: what the specialist changed
  draft TEXT NOT NULL DEFAULT '',
  draft_at INTEGER NOT NULL DEFAULT 0,
  menu TEXT NOT NULL DEFAULT '',
  menu_at INTEGER NOT NULL DEFAULT 0,
  seen_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (studio_id, phone)
);

-- the trainers of „Моето меню“ (trainers.js): each sees only the menus of the own group
CREATE TABLE IF NOT EXISTS trainers (
  studio_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  place TEXT NOT NULL DEFAULT '',      -- the studio the trainer works in (a label)
  code_hash TEXT NOT NULL,             -- HMAC of the 6-digit code
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (studio_id, id)
);
CREATE TABLE IF NOT EXISTS trainer_info (   -- the phone the own clients may call (trainers.js)
  studio_id TEXT NOT NULL,
  id TEXT NOT NULL,                    -- trainers.id
  phone TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (studio_id, id)
);
CREATE TABLE IF NOT EXISTS trainer_page (   -- the specialist's own page (specialist.js)
  studio_id TEXT NOT NULL,
  id TEXT NOT NULL,                    -- trainers.id
  slug TEXT NOT NULL,                  -- <host>/<slug>; never changed: it is on printed QR codes
  data TEXT NOT NULL DEFAULT '{}',     -- { role, city, about, focus, creds, insta, showTel, pics }
  email TEXT NOT NULL DEFAULT '',      -- for „имате клиент за преглед“; never public
  hidden INTEGER NOT NULL DEFAULT 0,   -- by the owner
  agreed_at INTEGER NOT NULL DEFAULT 0,-- the rules for specialists
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (studio_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS trainer_page_slug ON trainer_page (studio_id, slug);
CREATE TABLE IF NOT EXISTS trainer_apply (   -- who wants to be a specialist; deleted with the owner's answer
  studio_id TEXT NOT NULL,
  id TEXT NOT NULL,                    -- the last 9 digits of the phone
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL,
  about TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (studio_id, id)
);
CREATE TABLE IF NOT EXISTS menu_group (
  studio_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  trainer TEXT NOT NULL DEFAULT '',    -- trainers.id ('' = none)
  ask_at INTEGER NOT NULL DEFAULT 0,   -- not used (an approval by the owner, dropped 01.2027: the trainer decides)
  by_name TEXT NOT NULL DEFAULT '',    -- who changed the menu last ('' = the owner)
  by_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (studio_id, phone)
);

-- „Моето меню“, the weekly reviews: what the client said, the weight, what was changed (menu-week.js)
CREATE TABLE IF NOT EXISTS menu_ai (   -- „Моето меню“, the adviser and the photo (menu-ai.js): the consent and the day's count; no questions, no pictures
  studio_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  ok_at INTEGER NOT NULL DEFAULT 0,    -- the client's separate consent
  day TEXT NOT NULL DEFAULT '',
  asks INTEGER NOT NULL DEFAULT 0,
  photos INTEGER NOT NULL DEFAULT 0,
  bad TEXT NOT NULL DEFAULT '',        -- JSON [{ at, t }]: answers the client has reported
  PRIMARY KEY (studio_id, phone)
);
-- who got a menu in a month (menu-bill.js): the specialist pays by these. No phone: only its HMAC, so it stays after „Изтрий данните ми“
CREATE TABLE IF NOT EXISTS menu_active (
  studio_id TEXT NOT NULL,
  month TEXT NOT NULL,                 -- YYYY-MM
  who TEXT NOT NULL,
  trainer TEXT NOT NULL,               -- who led the client then
  at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (studio_id, month, who)
);
CREATE TABLE IF NOT EXISTS trainer_paid (
  studio_id TEXT NOT NULL,
  id TEXT NOT NULL,                    -- trainers.id
  month TEXT NOT NULL,                 -- YYYY-MM; '' = this one never pays
  sum REAL NOT NULL DEFAULT 0,
  at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (studio_id, id, month)
);
-- the client's questions to the specialist and the answers (menu-talk.js)
CREATE TABLE IF NOT EXISTS menu_talk (
  studio_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  at INTEGER NOT NULL,
  k TEXT NOT NULL DEFAULT '',          -- '' = to the specialist; 'own' = to the owner only
  who TEXT NOT NULL,                   -- 'c' the client, 's' the specialist or the owner
  by_name TEXT NOT NULL DEFAULT '',    -- '' = the owner
  text TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,     -- the client's: answered or read
  PRIMARY KEY (studio_id, phone, at)
);
CREATE TABLE IF NOT EXISTS menu_weeks (
  studio_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  n INTEGER NOT NULL,                  -- which week it was (1…)
  at INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL DEFAULT '',       -- JSON, reviewWeek → record
  PRIMARY KEY (studio_id, phone, n)
);

-- settings.menu = 'named': the clients the admin switched the menu on for (menu-access.js)
CREATE TABLE IF NOT EXISTS menu_named (
  studio_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (studio_id, phone)
);

-- who uses only the menu (menu-access.js): hours 0 = no booking, cards and offers until the admin opens them; 1 = opened.
-- No row: the studio's setting decides (menu = 'only' -> closed, else open)
CREATE TABLE IF NOT EXISTS menu_access (
  studio_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  hours INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (studio_id, phone)
);

-- what the studio has measured itself (menu-body.js): typed by the owner or the specialist, beside the XEMS scales
CREATE TABLE IF NOT EXISTS client_body (
  studio_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  t INTEGER NOT NULL,
  data TEXT NOT NULL DEFAULT '',       -- JSON { w, fat, mus, visc, water, waist }
  by_name TEXT NOT NULL DEFAULT '',    -- '' = the owner
  PRIMARY KEY (studio_id, phone, t)
);
-- the client's sex, year of birth and height from „Нов клиент“: the questionnaire does not ask them again
CREATE TABLE IF NOT EXISTS client_base (
  studio_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '',       -- JSON { sex, by, h }
  by_name TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (studio_id, phone)
);
