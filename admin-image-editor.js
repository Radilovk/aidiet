/*
 * Редактор на изображения за админ панела: подравняване с пръсти (влачене, щипване, колелце), увеличение/намаление,
 * кроп по точната пропорция на мястото и компресия в най-малкия подходящ формат (WebP; резервно JPEG/PNG).
 *
 *   AdminImageEditor.open(file, { width, height, maxBytes, title }) → Promise<{ dataUrl, mime, bytes, width, height } | null>
 *   - width/height: целевият размер (пропорцията е заключена). Без тях — избор на пропорция (1:1, 4:3, 16:9, 3:4).
 *   - maxBytes: горна граница на крайния файл; качеството/размерът се свалят, докато се събере.
 *   - null → отказ.
 *   AdminImageEditor.parseSize('1920 × 1080 px') → { width, height } | null
 */
(function () {
    'use strict';

    var RATIOS = [['1:1', 1, 1], ['4:3', 4, 3], ['16:9', 16, 9], ['3:4', 3, 4]];
    var MAX_SIDE_DEFAULT = 1200;

    function parseSize(text) {
        var m = /(\d{2,5})\s*[×xX]\s*(\d{2,5})/.exec(String(text || ''));
        return m ? { width: +m[1], height: +m[2] } : null;
    }

    function css() {
        if (document.getElementById('aieStyle')) return;
        var st = document.createElement('style');
        st.id = 'aieStyle';
        st.textContent =
            '.aie-ov{position:fixed;inset:0;z-index:100000;background:rgba(15,20,25,.82);display:flex;align-items:center;justify-content:center;padding:12px}' +
            '.aie-box{background:#fff;color:#1b2430;border-radius:16px;width:min(760px,100%);max-height:100%;overflow:auto;padding:16px;font-family:inherit;box-sizing:border-box}' +
            '.aie-box h3{margin:0 0 4px;font-size:1.05rem}' +
            '.aie-hint{font-size:.78rem;color:#6b7683;margin:0 0 10px}' +
            '.aie-stage{position:relative;margin:0 auto;border-radius:10px;overflow:hidden;touch-action:none;cursor:grab;user-select:none;-webkit-user-select:none;' +
            'background:conic-gradient(#e9edf1 25%,#f8fafb 0 50%,#e9edf1 0 75%,#f8fafb 0) 0 0/16px 16px;outline:2px solid #1b2430}' +
            '.aie-stage:active{cursor:grabbing}' +
            '.aie-stage img{position:absolute;left:0;top:0;transform-origin:0 0;max-width:none;pointer-events:none;-webkit-user-drag:none}' +
            '.aie-grid{position:absolute;inset:0;pointer-events:none;background:linear-gradient(90deg,transparent 33.2%,rgba(255,255,255,.55) 33.3%,transparent 33.5%,transparent 66.5%,rgba(255,255,255,.55) 66.6%,transparent 66.8%),' +
            'linear-gradient(0deg,transparent 33.2%,rgba(255,255,255,.55) 33.3%,transparent 33.5%,transparent 66.5%,rgba(255,255,255,.55) 66.6%,transparent 66.8%)}' +
            '.aie-row{display:flex;align-items:center;gap:8px;margin-top:10px;flex-wrap:wrap}' +
            '.aie-row input[type=range]{flex:1;min-width:140px}' +
            '.aie-btn{border:0;border-radius:10px;padding:9px 14px;font-size:.85rem;cursor:pointer;background:#e9edf1;color:#1b2430}' +
            '.aie-btn.pri{background:#2e8b57;color:#fff;font-weight:600}' +
            '.aie-btn.on{outline:2px solid #2e8b57}' +
            '.aie-btn[disabled]{opacity:.55;cursor:default}' +
            '.aie-info{font-size:.78rem;color:#6b7683;margin-left:auto}';
        document.head.appendChild(st);
    }

    function loadImage(file) {
        return new Promise(function (res, rej) {
            var url = URL.createObjectURL(file), img = new Image();
            img.onload = function () { res({ img: img, url: url }); };
            img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('Файлът не е снимка.')); };
            img.src = url;
        });
    }

    function hasAlpha(canvas) {
        var c = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
        var s = Math.max(1, Math.floor(Math.min(w, h) / 64)), d;
        try { d = c.getImageData(0, 0, w, h).data; } catch (_) { return false; }
        for (var y = 0; y < h; y += s) for (var x = 0; x < w; x += s) if (d[(y * w + x) * 4 + 3] < 250) return true;
        return false;
    }

    function toBlob(canvas, type, q) {
        return new Promise(function (res) { canvas.toBlob(function (b) { res(b); }, type, q); });
    }

    // Най-малкият подходящ файл: WebP (при прозрачност — също WebP, резервно PNG), иначе JPEG; качеството се сваля до maxBytes.
    async function encode(canvas, maxBytes) {
        var alpha = hasAlpha(canvas), best = null, cur = canvas;
        for (var shrink = 0; shrink < 6; shrink++) {
            var types = alpha ? ['image/webp', 'image/png'] : ['image/webp', 'image/jpeg'];
            for (var ti = 0; ti < types.length; ti++) {
                var type = types[ti], qs = type === 'image/png' ? [undefined] : [0.82, 0.74, 0.66, 0.58, 0.5];
                for (var qi = 0; qi < qs.length; qi++) {
                    var b = await toBlob(cur, type, qs[qi]);
                    if (!b || b.type !== type) break;            // браузърът не поддържа формата → следващия
                    if (!best || b.size < best.size) best = b;
                    if (!maxBytes || b.size <= maxBytes) return finish(b, cur);
                }
                if (best && best.type === type && (!maxBytes || best.size <= maxBytes)) break;
            }
            var nw = Math.round(cur.width * 0.85), nh = Math.round(cur.height * 0.85);
            if (nw < 64 || nh < 64) break;
            var c2 = document.createElement('canvas'); c2.width = nw; c2.height = nh;
            c2.getContext('2d').drawImage(cur, 0, 0, nw, nh);
            cur = c2;
        }
        if (!best) throw new Error('Браузърът не може да компресира снимката.');
        return finish(best, cur);
    }

    function finish(blob, canvas) {
        return new Promise(function (res, rej) {
            var r = new FileReader();
            r.onload = function () { res({ dataUrl: r.result, mime: blob.type, bytes: blob.size, width: canvas.width, height: canvas.height }); };
            r.onerror = function () { rej(new Error('Неуспешно четене.')); };
            r.readAsDataURL(blob);
        });
    }

    async function open(file, opts) {
        opts = opts || {};
        css();
        var loaded = await loadImage(file), img = loaded.img;
        var nw = img.naturalWidth, nh = img.naturalHeight;
        var fixed = opts.width && opts.height;
        var ratio = fixed ? opts.width / opts.height : 1;
        var maxBytes = opts.maxBytes || 0;

        return new Promise(function (resolve) {
            var ov = document.createElement('div'); ov.className = 'aie-ov';
            ov.innerHTML =
                '<div class="aie-box" role="dialog" aria-modal="true">' +
                '<h3></h3><p class="aie-hint">Влачи със пръст за позиция · щипни или завърти колелцето за увеличение · кадърът е точно каквото ще се покаже.</p>' +
                '<div class="aie-stage"><img alt=""><div class="aie-grid"></div></div>' +
                '<div class="aie-row aie-ratios" style="display:none"></div>' +
                '<div class="aie-row"><button type="button" class="aie-btn" data-z="-">−</button>' +
                '<input type="range" min="0" max="1000" value="0" aria-label="Увеличение">' +
                '<button type="button" class="aie-btn" data-z="+">+</button>' +
                '<button type="button" class="aie-btn" data-z="fill">Запълни</button>' +
                '<button type="button" class="aie-btn" data-z="fit">Цяла снимка</button></div>' +
                '<div class="aie-row"><span class="aie-info"></span>' +
                '<button type="button" class="aie-btn" data-a="cancel">Отказ</button>' +
                '<button type="button" class="aie-btn pri" data-a="ok">Изрежи и качи</button></div></div>';
            document.body.appendChild(ov);
            ov.querySelector('h3').textContent = opts.title || 'Подреди изображението';
            var stage = ov.querySelector('.aie-stage'), el = stage.querySelector('img'), slider = ov.querySelector('input[type=range]'),
                info = ov.querySelector('.aie-info'), okBtn = ov.querySelector('[data-a=ok]');
            el.src = loaded.url;
            var S = { w: 0, h: 0, min: 1, max: 1, k: 1, x: 0, y: 0 };   // k — мащаб на оригинала в кадъра; x,y — позиция на лявия горен ъгъл
            var timer = 0;

            function layout() {
                var avail = Math.min(ov.clientWidth - 56, 700), maxH = Math.max(160, ov.clientHeight - 260);
                var w = avail, h = w / ratio;
                if (h > maxH) { h = maxH; w = h * ratio; }
                S.w = Math.round(w); S.h = Math.round(h);
                stage.style.width = S.w + 'px'; stage.style.height = S.h + 'px';
                var cover = Math.max(S.w / nw, S.h / nh), contain = Math.min(S.w / nw, S.h / nh);
                var oldFrac = S.max > S.min ? (S.k - S.min) / (S.max - S.min) : 0;
                S.min = contain; S.max = Math.max(cover * 5, contain * 1.0001);
                setK(S.min + oldFrac * (S.max - S.min), S.w / 2, S.h / 2, true);
            }
            function clamp() {
                var iw = nw * S.k, ih = nh * S.k;
                // картината винаги покрива кадъра там, където е по-голяма; по-малка — остава в рамките му
                S.x = iw >= S.w ? Math.min(0, Math.max(S.w - iw, S.x)) : Math.min(S.w - iw, Math.max(0, S.x));
                S.y = ih >= S.h ? Math.min(0, Math.max(S.h - ih, S.y)) : Math.min(S.h - ih, Math.max(0, S.y));
            }
            function apply() {
                clamp();
                el.style.transform = 'translate(' + S.x + 'px,' + S.y + 'px) scale(' + S.k + ')';
                slider.value = S.max > S.min ? Math.round((S.k - S.min) / (S.max - S.min) * 1000) : 0;
                schedule();
            }
            function setK(k, px, py, center) {
                k = Math.min(S.max, Math.max(S.min, k));
                if (center && !S.x && !S.y) { S.x = (S.w - nw * k) / 2; S.y = (S.h - nh * k) / 2; }
                else { var ix = (px - S.x) / S.k, iy = (py - S.y) / S.k; S.x = px - ix * k; S.y = py - iy * k; }
                S.k = k; apply();
            }
            function fill() { S.k = Math.max(S.w / nw, S.h / nh); S.x = (S.w - nw * S.k) / 2; S.y = (S.h - nh * S.k) / 2; apply(); }
            function fit() { S.k = S.min; S.x = (S.w - nw * S.k) / 2; S.y = (S.h - nh * S.k) / 2; apply(); }

            function render() {
                // размер на изхода: целевият, но не по-голям от наличните пиксели на изрязаната част (без раздуване)
                var srcW = S.w / S.k, outW, outH;
                if (fixed) { outW = Math.min(opts.width, Math.max(32, Math.round(srcW))); outH = Math.round(outW / ratio); }
                else { outW = Math.min(opts.maxSide || MAX_SIDE_DEFAULT, Math.max(32, Math.round(srcW))); outH = Math.round(outW / ratio); }
                var c = document.createElement('canvas'); c.width = outW; c.height = outH;
                var g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
                var f = outW / S.w;
                g.drawImage(img, S.x * f, S.y * f, nw * S.k * f, nh * S.k * f);
                return c;
            }
            function schedule() {
                clearTimeout(timer);
                timer = setTimeout(async function () {
                    try { var r = await encode(render(), maxBytes); info.textContent = r.width + '×' + r.height + ' · ' + r.mime.replace('image/', '').toUpperCase() + ' · ' + Math.max(1, Math.round(r.bytes / 1024)) + ' KB'; }
                    catch (_) { info.textContent = ''; }
                }, 350);
            }

            // ── Пръсти: влачене с един, щипване с два ──
            var ptrs = new Map(), pinch = null;
            stage.addEventListener('pointerdown', function (e) {
                stage.setPointerCapture(e.pointerId);
                ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
                if (ptrs.size === 2) pinch = pinchState();
            });
            stage.addEventListener('pointermove', function (e) {
                var p = ptrs.get(e.pointerId); if (!p) return;
                if (ptrs.size === 1) { S.x += e.clientX - p.x; S.y += e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; apply(); }
                else if (ptrs.size === 2 && pinch) {
                    p.x = e.clientX; p.y = e.clientY;
                    var cur = pinchState(), r = stage.getBoundingClientRect();
                    var k = Math.min(S.max, Math.max(S.min, pinch.k * cur.d / pinch.d));
                    var ix = (pinch.cx - r.left - pinch.x) / pinch.k, iy = (pinch.cy - r.top - pinch.y) / pinch.k;
                    S.k = k; S.x = cur.cx - r.left - ix * k; S.y = cur.cy - r.top - iy * k; apply();
                }
            });
            function up(e) { ptrs.delete(e.pointerId); pinch = ptrs.size === 2 ? pinchState() : null; }
            stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
            function pinchState() {
                var a = Array.from(ptrs.values()), p = a[0], q = a[1];
                return { d: Math.max(1, Math.hypot(p.x - q.x, p.y - q.y)), cx: (p.x + q.x) / 2, cy: (p.y + q.y) / 2, k: S.k, x: S.x, y: S.y };
            }
            stage.addEventListener('wheel', function (e) {
                e.preventDefault();
                var r = stage.getBoundingClientRect();
                setK(S.k * Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
            }, { passive: false });
            slider.addEventListener('input', function () { setK(S.min + (slider.value / 1000) * (S.max - S.min), S.w / 2, S.h / 2); });
            ov.addEventListener('click', function (e) {
                var z = e.target.closest && e.target.closest('[data-z]'), a = e.target.closest && e.target.closest('[data-a]');
                if (z) {
                    var v = z.getAttribute('data-z');
                    if (v === '+') setK(S.k * 1.15, S.w / 2, S.h / 2);
                    else if (v === '-') setK(S.k / 1.15, S.w / 2, S.h / 2);
                    else if (v === 'fill') fill(); else fit();
                } else if (a) {
                    if (a.getAttribute('data-a') === 'cancel') close(null); else done();
                } else if (e.target === ov) close(null);
            });
            function onKey(e) { if (e.key === 'Escape') close(null); }
            document.addEventListener('keydown', onKey);

            if (!fixed) {
                var rb = ov.querySelector('.aie-ratios'); rb.style.display = 'flex';
                rb.innerHTML = '<span style="font-size:.8rem;color:#6b7683">Пропорция:</span>' + RATIOS.map(function (r, i) {
                    return '<button type="button" class="aie-btn' + (i === 0 ? ' on' : '') + '" data-r="' + i + '">' + r[0] + '</button>';
                }).join('');
                rb.addEventListener('click', function (e) {
                    var b = e.target.closest('[data-r]'); if (!b) return;
                    var r = RATIOS[+b.getAttribute('data-r')]; ratio = r[1] / r[2];
                    rb.querySelectorAll('.aie-btn').forEach(function (x) { x.classList.remove('on'); }); b.classList.add('on');
                    S.x = 0; S.y = 0; layout(); fill();
                });
            }

            async function done() {
                okBtn.disabled = true; okBtn.textContent = 'Обработка…';
                try { var r = await encode(render(), maxBytes); close(r); }
                catch (err) { okBtn.disabled = false; okBtn.textContent = 'Изрежи и качи'; info.textContent = err.message; }
            }
            function close(result) {
                document.removeEventListener('keydown', onKey); window.removeEventListener('resize', layout);
                clearTimeout(timer); ov.remove(); URL.revokeObjectURL(loaded.url); resolve(result);
            }
            window.addEventListener('resize', layout);
            layout(); fill();
        });
    }

    window.AdminImageEditor = { open: open, parseSize: parseSize };
})();
