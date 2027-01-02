#!/usr/bin/env bash
# Уеб обвивката на приложението (capacitor-shell/) — общата за Android (build-apk.yml) и iOS (build-ios.yml).
# Копира корена без бекенда, админа, плащането, документацията и другите проекти, и маха web-only кода.
# Пуска се от корена на репото. Нов root файл влиза в приложението, освен ако не е изключен тук.
set -euo pipefail
rm -rf capacitor-shell
mkdir -p capacitor-shell
rsync -a ./ capacitor-shell/ \
  --delete \
  --exclude '.git/' \
  --exclude '.github/' \
  --exclude 'node_modules/' \
  --exclude 'android/' \
  --exclude 'android-res/' \
  --exclude 'ios/' \
  --exclude 'ios-res/' \
  --exclude 'capacitor-shell/' \
  --include 'docs/' \
  --include 'docs/*.png' \
  --exclude 'docs/**' \
  --exclude 'workflows/' \
  --exclude 'KV/' \
  --exclude 'Plan1/' \
  --exclude 'Plan2/' \
  --exclude 'Protocols/' \
  --exclude 'clients/' \
  --exclude 'samples/' \
  --exclude '*.md' \
  --exclude '*.log' \
  --exclude '*.csv' \
  --exclude '*.keystore' \
  --exclude '*.py' \
  --exclude 'package.json' \
  --exclude 'package-lock.json' \
  --exclude 'twa-manifest.json' \
  --exclude 'capacitor.config.json' \
  --exclude 'wrangler.toml' \
  --exclude 'worker.js' \
  --exclude 'worker.entry.js' \
  --exclude 'app-domain.js' \
  --exclude 'i18n-server.js' \
  --exclude 'email-i18n.js' \
  --exclude 'wording/' \
  --exclude 'access-control.js' \
  --exclude 'billing.js' \
  --exclude 'rewards.js' \
  --exclude 'review/' \
  --exclude 'spend.js' \
  --exclude 'gemini-models.js' \
  --exclude 'deepseek-models.js' \
  --exclude 'iris-gate.js' \
  --exclude 'turnstile.js' \
  --exclude 'plan-review.js' \
  --exclude 'email-domain.js' \
  --exclude 'bot-check.js' \
  --exclude 'admin.html' \
  --exclude 'admin-*' \
  --exclude 'pricing.html' \
  --exclude 'brand/nutriin-wordmark-glyphs.json' \
  --exclude 'brand/nutriin-mark.json' \
  --exclude 'plan-response-schemas.js' \
  --exclude 'json-patch.js' \
  --exclude 'food-nutrition.js' \
  --exclude 'food-nutrition-data.js' \
  --exclude 'food-catalog.js' \
  --exclude 'food-catalog-data.js' \
  --exclude 'food-utils.js' \
  --exclude 'fitness/worker.js' \
  --exclude 'fitness/exercise-translate-batch.js' \
  --exclude 'scripts/' \
  --exclude 'studio.html' \
  --exclude 'studio-menu.js' \
  --exclude 'studio-food-art.js' \
  --exclude 'studio-privacy.html' \
  --exclude 'menu-lab.html' \
  --exclude 'menu-lab-privacy.html' \
  --exclude 'nutriin-specialists.html' \
  --exclude 'xb-studio.html' \
  --exclude 'studio-app/' \
  --exclude 'studio-platform/' \
  --exclude 'viber-sender/' \
  --exclude 'client_______________*.json' \
  --exclude 'Errorlist.txt' \
  --exclude 'ai_communication.txt' \
  --exclude 'aicom.txt' \
  --exclude 'dynaquest.txt' \
  --exclude 'NUTRIPLAN_FULL_TEXT_EXPORT.txt' \
  --exclude 'aix.txt' \
  --exclude '*.pdf' \
  --exclude 'loading.gif' \
  --exclude 'log1' \
  --exclude 'workererrors'
# Само за сайта: препращането biocode.website → nutriin.app (i18n.js, между web-only маркерите).
# В приложението не трябва код, който пренасочва към друг домейн — проверките за сигурност го отчитат.
python3 - <<'PY_WEBONLY'
import re
from pathlib import Path
for f in Path('capacitor-shell').rglob('*.js'):
    t = f.read_text(encoding='utf-8', errors='ignore')
    if 'web-only:start' not in t:
        continue
    n = re.sub(r'/\* web-only:start.*?/\* web-only:end \*/\n?', '', t, flags=re.S)
    f.write_text(n, encoding='utf-8')
    print('web-only removed:', f)
PY_WEBONLY
# iPhone (IOS=1 — build-ios.yml): App Store 2.5.19 — без скрити функции и без код отвън.
#  - без обновяването на APK-то;
#  - без служебните команди (между маркерите ios-strip:start/end — напр. командите в чата на плана);
#  - без страниците на другите проекти (недостъпни от приложението — не бива да са в пакета);
#  - Firebase е вграден (vendor/firebasejs/), а не се зарежда от gstatic.com.
if [ "${IOS:-}" = "1" ]; then
  rm -f capacitor-shell/app-update.js
  rm -rf capacitor-shell/xbody.html capacitor-shell/xbody-* capacitor-shell/acuity capacitor-shell/aix.html capacitor-shell/AIX \
    capacitor-shell/pep.html capacitor-shell/pep-portfolio.html "capacitor-shell/pep (1).html" capacitor-shell/reta.html \
    capacitor-shell/kids.html capacitor-shell/longevity.html capacitor-shell/lqto2026.html capacitor-shell/vaprosnikhomeo.html \
    capacitor-shell/dopamine-test.html capacitor-shell/health.html capacitor-shell/sili-i-apetit.html \
    capacitor-shell/design_presentation.html capacitor-shell/pwa-test-simple.html capacitor-shell/notifications-test.html \
    capacitor-shell/questionnaire.html capacitor-shell/studio-support.html capacitor-shell/food-catalog.html \
    capacitor-shell/neworder capacitor-shell/research_notes capacitor-shell/ai-logs capacitor-shell/dist \
    capacitor-shell/typecheck-worker-report.txt capacitor-shell/test-*.mjs capacitor-shell/CNAME
  # Страниците само за сайта (въпросникът, анализът, протоколите, EmoEat): на iPhone до тях не се стига (i18n.js
  # пренасочва към плана). В пакета остава празна страница само с пренасочването — без кода им, а връзка от писмо
  # пак отваря приложението, не грешка.
  for f in capacitor-shell/questionnaire2.html capacitor-shell/analysis.html capacitor-shell/analysis-loading.html \
    capacitor-shell/warning.html capacitor-shell/protocols.html capacitor-shell/protocol-*.html capacitor-shell/emoeat*.html; do
    [ -f "$f" ] && printf '<!doctype html>\n<html lang="bg"><head><meta charset="utf-8"><title>Nutriin</title></head><body><script src="./i18n.js"></script></body></html>\n' > "$f"
  done
  rm -f capacitor-shell/emoeat-manifest.json capacitor-shell/emoeat-profile-*.json capacitor-shell/emoeat-site.css \
    capacitor-shell/emoeat-v3.js capacitor-shell/module-landing.css capacitor-shell/module-landing.js \
    capacitor-shell/protocol-states.js \
    capacitor-shell/protocol-validate.js capacitor-shell/protocol-engine.js capacitor-shell/questionnaire-validation-bridge.js \
    capacitor-shell/agingesence.json capacitor-shell/jsconfig.json capacitor-shell/tsconfig*.json
  python3 - <<'PY_IOS_STRIP'
import re
from pathlib import Path
FB = 'https://www.gstatic.com/firebasejs/10.12.2/'
for f in list(Path('capacitor-shell').rglob('*.js')) + list(Path('capacitor-shell').rglob('*.html')):
    if 'vendor' in f.parts:
        continue
    t = f.read_text(encoding='utf-8', errors='ignore')
    n = re.sub(r'/\* ios-strip:start.*?/\* ios-strip:end \*/\n?', '', t, flags=re.S)
    n = re.sub(r'[ \t]*<!-- ios-strip:start.*?<!-- ios-strip:end -->\n?', '', n, flags=re.S)
    n = n.replace(FB, '/vendor/firebasejs/10.12.2/')
    n = re.sub(r'[ \t]*<script src="\./app-update\.js[^"]*"></script>\n?', '', n)
    if n != t:
        f.write_text(n, encoding='utf-8')
        print('ios:', f)
PY_IOS_STRIP
fi
# iPhone: входът да се стартира с initializeAuth преди първия getAuth (firebase-ios.js) — първият модул на страниците с вход.
if [ "${IOS:-}" = "1" ]; then
  python3 - <<'PY_FIREBASE_IOS'
import re
from pathlib import Path
TAG = '<script type="module" src="./firebase-ios.js"></script>'
pages = ['index.html', 'plan.html', 'profile.html', 'plan-pending.html', 'guidelines.html', 'game-analytics.html',
         'food-picker.html', 'plan-update.html', 'plan-book.html', 'quick-answer.html', 'delete-account.html']
for name in pages:
    f = Path('capacitor-shell') / name
    if not f.exists():
        continue
    t = f.read_text(encoding='utf-8')
    if TAG in t:
        continue
    m = re.search(r'<script[^>]*src="\.?/?i18n\.js[^"]*"[^>]*></script>', t)
    if not m:
        raise SystemExit(f'{name}: няма <script src="i18n.js"> — firebase-ios.js няма къде да влезе')
    f.write_text(t[:m.end()] + '\n' + TAG + t[m.end():], encoding='utf-8')
    print('firebase-ios.js →', name)
PY_FIREBASE_IOS
fi
