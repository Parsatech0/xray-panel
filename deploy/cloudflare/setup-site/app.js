(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var mode = 'token';
  var accounts = [];
  var connected = false;
  var subdomain = '';
  var deploying = false;
  var kvTouched = false;
  var lastResult = null;

  function showError(el, msg) {
    if (!el) return;
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  function randomBytes(n) {
    var arr = new Uint8Array(n);
    crypto.getRandomValues(arr);
    return arr;
  }

  function randomHex(n) {
    return Array.prototype.map.call(randomBytes(n), function (b) {
      return ('0' + b.toString(16)).slice(-2);
    }).join('');
  }

  function randomPassword() {
    var alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
    var bytes = randomBytes(16);
    var out = '';
    for (var i = 0; i < bytes.length; i++) out += alphabet[bytes[i] % alphabet.length];
    return out;
  }

  function validateAuthFields() {
    if (mode === 'token') {
      if (!$('apiToken').value.trim()) throw new Error('توکن API کلادفلر را وارد کنید.');
      return;
    }
    if (!$('email').value.trim()) throw new Error('ایمیل حساب Cloudflare را وارد کنید.');
    if (!$('globalKey').value.trim()) throw new Error('Global API Key را وارد کنید.');
  }

  function buildAuthHeaders(extra) {
    var headers = new Headers(extra || {});
    if (mode === 'token') {
      headers.set('Authorization', 'Bearer ' + $('apiToken').value.trim());
    } else {
      headers.set('X-Auth-Email', $('email').value.trim());
      headers.set('X-Auth-Key', $('globalKey').value.trim());
    }
    return headers;
  }

  async function cf(path, options) {
    options = options || {};
    var headers = buildAuthHeaders(options.headers);
    var init = { method: options.method || 'GET', headers: headers };
    if (options.body !== undefined) init.body = options.body;
    var res = await fetch('/api/cf/' + String(path).replace(/^\/+/, ''), init);
    var text = await res.text();
    var data = null;
    try { data = JSON.parse(text); } catch (e) {}
    return { res: res, status: res.status, data: data, text: text };
  }

  async function deployUpload(payload) {
    var headers = buildAuthHeaders({ 'Content-Type': 'application/json' });
    var res = await fetch('/api/deploy/upload', {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(payload),
    });
    var text = await res.text();
    var data = null;
    try { data = JSON.parse(text); } catch (e) {}
    return { res: res, status: res.status, data: data, text: text };
  }

  function apiMessage(r, title) {
    var msg = '';
    if (r.data && Array.isArray(r.data.errors) && r.data.errors.length) {
      msg = r.data.errors.map(function (e) {
        return e && e.code ? '[' + e.code + '] ' + (e.message || '') : String((e && e.message) || e);
      }).join(' | ');
    } else {
      msg = String(r.text || '').replace(/\s+/g, ' ').slice(0, 300) || ('HTTP ' + r.status);
    }
    if (r.status === 401 || r.status === 403 || msg.indexOf('10000') >= 0) {
      msg = 'دسترسی رد شد؛ توکن/کلید و دسترسی‌های Workers Scripts، Workers KV Storage و Account Settings را بررسی کنید. ' + msg;
    }
    return title + ': ' + msg;
  }

  function checkOk(r, title) {
    if (r && r.data && r.data.success === true) return r.data;
    throw new Error(apiMessage(r, title));
  }

  function setStage(stage) {
    var items = document.querySelectorAll('.stage');
    Array.prototype.forEach.call(items, function (el) {
      var n = Number(el.getAttribute('data-stage'));
      el.classList.toggle('active', n === stage);
      el.classList.toggle('done', n < stage);
    });
  }

  function updatePreview() {
    var name = ($('workerName').value || '').trim().toLowerCase() || 'xray-panel';
    var sub = subdomain || ($('workersSubdomain').value || '').trim().toLowerCase();
    var host = sub ? name + '.' + sub + '.workers.dev' : name + '.workers.dev';
    $('hostPreview').textContent = host;
    $('hostPreview2').textContent = host;
  }

  async function loadSubdomain() {
    var acct = $('accountSelect').value;
    subdomain = '';
    var existing = $('subdomainExisting');
    var wrap = $('subdomainInputWrap');
    existing.hidden = true;
    wrap.hidden = true;
    if (!acct) { updatePreview(); return; }
    existing.textContent = 'در حال بررسی...';
    existing.hidden = false;
    try {
      var r = await cf('/accounts/' + encodeURIComponent(acct) + '/workers/subdomain');
      if (r.status === 404) {
        existing.hidden = true;
        wrap.hidden = false;
      } else {
        var d = checkOk(r, 'دریافت زیردامنه Workers');
        var s = d.result && d.result.subdomain ? String(d.result.subdomain) : '';
        if (s) {
          subdomain = s;
          existing.textContent = s + '.workers.dev';
          existing.hidden = false;
          wrap.hidden = true;
        } else {
          existing.hidden = true;
          wrap.hidden = false;
        }
      }
    } catch (e) {
      showError($('connectError'), e.message || String(e));
      existing.hidden = true;
      wrap.hidden = false;
    }
    updatePreview();
  }

  async function connect() {
    if (deploying) return;
    showError($('connectError'), '');
    try { validateAuthFields(); } catch (e) { showError($('connectError'), e.message); return; }
    var btn = $('btnConnect');
    btn.disabled = true;
    btn.textContent = 'در حال بررسی...';
    connected = false;
    $('accountBox').hidden = true;
    $('stepConfig').hidden = true;
    try {
      var r = await cf('/accounts');
      var d = checkOk(r, 'دریافت حساب‌ها');
      accounts = Array.isArray(d.result) ? d.result : [];
      if (!accounts.length) throw new Error('هیچ حساب Cloudflare پیدا نشد. دسترسی Account Settings: Read توکن را بررسی کنید.');
      var sel = $('accountSelect');
      sel.innerHTML = '';
      accounts.forEach(function (a) {
        var opt = document.createElement('option');
        opt.value = a.id;
        opt.textContent = (a.name ? a.name + ' — ' : '') + a.id;
        sel.appendChild(opt);
      });
      connected = true;
      $('accountBox').hidden = false;
      await loadSubdomain();
      $('stepConfig').hidden = false;
      setStage(2);
      $('stepConfig').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      connected = false;
      showError($('connectError'), e.message || String(e));
    } finally {
      btn.disabled = false;
      btn.textContent = 'بررسی اتصال و دریافت حساب‌ها';
    }
  }

  function resetSteps() {
    var items = document.querySelectorAll('#stepList .step');
    Array.prototype.forEach.call(items, function (li) {
      li.className = 'step';
      var st = li.querySelector('.state');
      if (st) st.textContent = '';
    });
  }

  function setStep(name, status, text) {
    var li = document.querySelector('#stepList .step[data-step="' + name + '"]');
    if (!li) return;
    li.className = 'step ' + status;
    var st = li.querySelector('.state');
    if (st) st.textContent = text || '';
  }

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  async function ensureKv(acct, title) {
    var page = 1;
    while (page <= 20) {
      var r = await cf('/accounts/' + encodeURIComponent(acct) + '/storage/kv/namespaces?per_page=100&page=' + page);
      var d = checkOk(r, 'دریافت فضاهای KV');
      var items = Array.isArray(d.result) ? d.result : [];
      for (var i = 0; i < items.length; i++) {
        if (items[i] && items[i].title === title) return { id: items[i].id, title: title, created: false };
      }
      var total = d.result_info && d.result_info.total_pages ? Number(d.result_info.total_pages) : 1;
      if (!Number.isFinite(total) || page >= total) break;
      page++;
    }
    var cr = await cf('/accounts/' + encodeURIComponent(acct) + '/storage/kv/namespaces', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: title }),
    });
    var cd = checkOk(cr, 'ساخت فضای KV');
    return { id: cd.result.id, title: title, created: true };
  }

  async function waitForHealth(host) {
    var healthUrl = 'https://' + host + '/health';
    var loginUrl = 'https://' + host + '/login';
    var deadline = Date.now() + 150000;
    var last = '';
    var health = null;
    while (Date.now() < deadline) {
      try {
        if (!health) {
          var res = await fetch(healthUrl, { mode: 'cors', cache: 'no-store', credentials: 'omit' });
          last = 'HTTP ' + res.status;
          if (res.ok) {
            var parsed = await res.json();
            if (parsed && parsed.ok === true) health = parsed;
          }
        }
        if (health) {
          var lr = await fetch(loginUrl, { mode: 'cors', cache: 'no-store', credentials: 'omit' });
          last = 'login HTTP ' + lr.status;
          if (lr.status === 200) return health;
        }
      } catch (e) {
        last = String((e && e.message) || e);
      }
      await sleep(3000);
    }
    throw new Error('پنل آپلود شد اما هنوز از آدرس عمومی پاسخ نداد (' + last + '). چند لحظه بعد این آدرس را باز کنید: https://' + host + '/login');
  }

  async function deploy() {
    if (deploying) return;
    showError($('configError'), '');
    showError($('deployError'), '');

    var config;
    try {
      if (!connected) throw new Error('ابتدا روی «بررسی اتصال و دریافت حساب‌ها» بزنید.');
      var acct = $('accountSelect').value;
      if (!acct) throw new Error('حساب Cloudflare را انتخاب کنید.');
      var name = ($('workerName').value || '').trim().toLowerCase();
      if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name)) {
        throw new Error('نام Worker معتبر نیست؛ فقط حروف کوچک انگلیسی، عدد و خط تیره (حداکثر ۶۳ کاراکتر).');
      }
      var kvTitle = ($('kvTitle').value || '').trim();
      if (!kvTitle) throw new Error('نام فضای KV را وارد کنید.');
      if (kvTitle.length > 100) throw new Error('نام فضای KV بیش از حد طولانی است.');
      var sub = subdomain || ($('workersSubdomain').value || '').trim().toLowerCase();
      if (!sub) throw new Error('زیردامنه workers.dev را وارد کنید.');
      if (!/^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])?$/.test(sub)) {
        throw new Error('زیردامنه workers.dev معتبر نیست؛ ۳ تا ۶۳ کاراکتر با حروف کوچک انگلیسی، عدد و خط تیره.');
      }
      var password = $('panelPassword').value;
      if (password.length < 6) throw new Error('رمز ورود پنل باید حداقل ۶ کاراکتر باشد.');
      var seed = $('seedInitial').checked;
      var clientEmail = ($('clientEmail').value || '').trim().toLowerCase();
      if (seed && !/^[a-z0-9][a-z0-9._-]{1,31}$/.test(clientEmail)) {
        throw new Error('نام کلاینت اولیه معتبر نیست؛ ۲ تا ۳۲ کاراکتر با حروف کوچک انگلیسی، عدد، نقطه، خط تیره یا زیرخط.');
      }
      config = { acct: acct, name: name, kvTitle: kvTitle, sub: sub, password: password, seed: seed, clientEmail: clientEmail };
    } catch (e) {
      showError($('configError'), e.message || String(e));
      return;
    }

    deploying = true;
    $('btnDeploy').disabled = true;
    $('btnConnect').disabled = true;
    $('result').hidden = true;
    $('progress').hidden = false;
    resetSteps();
    setStage(3);
    $('progress').scrollIntoView({ behavior: 'smooth', block: 'start' });

    var host = config.name + '.' + config.sub + '.workers.dev';
    var seeded = null;

    try {
      setStep('subdomain', 'running', 'در حال بررسی...');
      if (!subdomain) {
        var sr = await cf('/accounts/' + encodeURIComponent(config.acct) + '/workers/subdomain', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subdomain: config.sub }),
        });
        var sd = checkOk(sr, 'ساخت زیردامنه workers.dev');
        subdomain = String((sd.result && sd.result.subdomain) || config.sub);
        $('subdomainExisting').textContent = subdomain + '.workers.dev';
        $('subdomainExisting').hidden = false;
        $('subdomainInputWrap').hidden = true;
        updatePreview();
      }
      setStep('subdomain', 'done', '✓');

      setStep('kv', 'running', 'در حال بررسی...');
      var kv = await ensureKv(config.acct, config.kvTitle);
      setStep('kv', 'done', kv.created ? 'ساخته شد' : 'موجود بود');

      setStep('source', 'running', 'در حال دریافت...');
      var infoRes = await fetch('/api/panel-source-info', { cache: 'no-store' });
      var infoText = await infoRes.text();
      var infoData = null;
      try { infoData = JSON.parse(infoText); } catch (e) {}
      if (!infoRes.ok || !infoData || infoData.ok !== true) {
        throw new Error('دریافت سورس پنل ناموفق بود: ' + String(infoText).slice(0, 220));
      }
      setStep('source', 'done', '✓');

      setStep('upload', 'running', 'در حال آپلود...');
      var panelSecret = randomHex(32);
      var up = await deployUpload({
        accountId: config.acct,
        name: config.name,
        namespaceId: kv.id,
        password: config.password,
        panelSecret: panelSecret,
      });
      checkOk(up, 'آپلود پنل روی Cloudflare');
      setStep('upload', 'done', '✓');

      setStep('route', 'running', 'در حال فعال‌سازی...');
      var en = await cf('/accounts/' + encodeURIComponent(config.acct) + '/workers/scripts/' + encodeURIComponent(config.name) + '/subdomain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true }),
      });
      checkOk(en, 'فعال‌سازی آدرس workers.dev');
      setStep('route', 'done', '✓');

      if (!config.seed) {
        setStep('seed', 'skipped', 'غیرفعال');
        seeded = { skipped: true };
      } else {
        setStep('seed', 'running', 'در حال بررسی KV...');
        try {
          var kvPath = '/accounts/' + encodeURIComponent(config.acct) + '/storage/kv/namespaces/' + encodeURIComponent(kv.id) + '/values/state';
          var current = await cf(kvPath);
          if (current.status === 404) {
            var uuid = (window.crypto && typeof crypto.randomUUID === 'function') ? crypto.randomUUID() : randomHex(16);
            if (!/^[0-9a-f-]{36}$/.test(uuid)) {
              var h = uuid;
              uuid = h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20, 32);
            }
            var subToken = randomHex(24);
            var stateObj = {
              inbounds: [{
                id: randomHex(5),
                remark: 'Xray Edge',
                protocol: 'vless',
                remote: '',
                path: '/ws',
                clients: [{
                  id: randomHex(5),
                  email: config.clientEmail,
                  uuid: uuid,
                  token: subToken,
                  created: new Date().toISOString(),
                  enabled: true,
                  expiresAt: null,
                  trafficLimitBytes: null,
                  usedBytes: 0,
                }],
              }],
              cleanIps: [],
            };
            var put = await cf(kvPath, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(stateObj),
            });
            checkOk(put, 'ذخیره کانفیگ اولیه در KV');
            seeded = { created: true, email: config.clientEmail, subUrl: 'https://' + host + '/sub/' + subToken };
            setStep('seed', 'done', 'ساخته شد');
          } else if (current.status >= 200 && current.status < 300) {
            seeded = { existing: true };
            setStep('seed', 'done', 'داده قبلی حفظ شد');
          } else {
            checkOk(current, 'بررسی وضعیت KV');
          }
        } catch (seedErr) {
          seeded = { failed: true, error: String((seedErr && seedErr.message) || seedErr).slice(0, 300) };
          setStep('seed', 'error', 'هشدار');
        }
      }

      setStep('health', 'running', 'در انتظار انتشار...');
      await waitForHealth(host);
      setStep('health', 'done', '✓');

      lastResult = {
        host: host,
        panelUrl: 'https://' + host,
        password: config.password,
        kvTitle: kv.title,
        kvCreated: kv.created,
        seeded: seeded,
        workerName: config.name,
        subdomain: config.sub,
      };
      setStage(4);
      $('progress').hidden = true;
      showResult(lastResult);
      $('result').hidden = false;
      $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      showError($('deployError'), e.message || String(e));
      var running = document.querySelector('#stepList .step.running');
      if (running) {
        var stepName = running.getAttribute('data-step');
        setStep(stepName, 'error', 'خطا');
      }
      $('deployError').scrollIntoView({ behavior: 'smooth', block: 'center' });
    } finally {
      deploying = false;
      $('btnDeploy').disabled = false;
      $('btnConnect').disabled = false;
    }
  }

  function showResult(result) {
    $('resPanelUrl').textContent = result.panelUrl;
    $('resLoginLink').textContent = result.panelUrl + '/login';
    $('resLoginLink').href = result.panelUrl + '/login';
    $('resPassword').textContent = result.password;
    $('openPanel').href = result.panelUrl + '/login';
    var subWrap = $('resSubWrap');
    var note = $('resSeedNote');
    if (result.seeded && result.seeded.created) {
      $('resSubUrl').textContent = result.seeded.subUrl;
      subWrap.hidden = false;
      note.textContent = 'کانفیگ اولیه VLESS با اینباند «Xray Edge» و کلاینت «' + result.seeded.email + '» ساخته شد. فضای KV: ' + result.kvTitle + (result.kvCreated ? ' (جدید)' : ' (موجود)') + '.';
    } else {
      subWrap.hidden = true;
      if (result.seeded && result.seeded.existing) {
        note.textContent = 'فضای KV از قبل داده داشت و دست‌نخورده باقی ماند؛ کانفیگ‌ها و لینک اشتراک را از داشبورد پنل ببینید. فضای KV: ' + result.kvTitle + '.';
      } else if (result.seeded && result.seeded.failed) {
        note.textContent = 'پنل با موفقیت نصب شد، اما ساخت کانفیگ اولیه در KV انجام نشد: ' + (result.seeded.error || '') + ' می‌توانید بعد از رفع محدودیت (مثلاً سهمیه روزانه نوشتن KV) از داشبورد پنل اینباند و کلاینت بسازید. فضای KV: ' + result.kvTitle + '.';
      } else {
        note.textContent = 'کانفیگ اولیه ساخته نشد؛ وارد داشبورد پنل شوید و اولین Inbound و Client را بسازید. فضای KV: ' + result.kvTitle + '.';
      }
    }
  }

  function resetAll() {
    lastResult = null;
    connected = false;
    subdomain = '';
    kvTouched = false;
    $('result').hidden = true;
    $('progress').hidden = true;
    $('stepConfig').hidden = true;
    $('accountBox').hidden = true;
    $('apiToken').value = '';
    $('globalKey').value = '';
    $('email').value = '';
    $('workerName').value = 'xray-panel';
    $('kvTitle').value = 'xray-panel';
    $('workersSubdomain').value = '';
    $('clientEmail').value = 'parsa';
    $('seedInitial').checked = true;
    $('clientEmailWrap').hidden = false;
    $('panelPassword').value = randomPassword();
    showError($('connectError'), '');
    showError($('deployError'), '');
    showError($('configError'), '');
    resetSteps();
    setStage(1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function copyText(text, btn) {
    var ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch (e) {}
    if (!ok) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.className = 'clipboard-proxy';
      document.body.appendChild(ta);
      ta.select();
      try { ok = document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
    }
    if (btn) {
      var old = btn.textContent;
      btn.textContent = ok ? 'کپی شد ✓' : 'ناموفق';
      setTimeout(function () { btn.textContent = old; }, 1600);
    }
  }

  function init() {
    $('panelPassword').value = randomPassword();
    updatePreview();

    var segs = document.querySelectorAll('.seg-btn');
    Array.prototype.forEach.call(segs, function (btn) {
      btn.addEventListener('click', function () {
        if (deploying) return;
        mode = btn.getAttribute('data-mode');
        Array.prototype.forEach.call(segs, function (b) {
          b.classList.toggle('active', b === btn);
        });
        $('tokenFields').hidden = mode !== 'token';
        $('globalFields').hidden = mode !== 'global';
        connected = false;
        $('accountBox').hidden = true;
        $('stepConfig').hidden = true;
        showError($('connectError'), '');
        setStage(1);
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll('[data-toggle]'), function (btn) {
      btn.addEventListener('click', function () {
        var input = $(btn.getAttribute('data-toggle'));
        if (!input) return;
        var show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.textContent = show ? 'پنهان' : 'نمایش';
      });
    });

    $('btnConnect').addEventListener('click', connect);

    $('accountSelect').addEventListener('change', function () {
      if (connected) loadSubdomain();
    });

    $('workersSubdomain').addEventListener('input', updatePreview);

    $('workerName').addEventListener('input', function () {
      if (!kvTouched) $('kvTitle').value = ($('workerName').value || '').trim().toLowerCase();
      updatePreview();
    });

    $('workerName').addEventListener('blur', function () {
      $('workerName').value = ($('workerName').value || '').trim().toLowerCase();
      if (!kvTouched) $('kvTitle').value = $('workerName').value;
      updatePreview();
    });

    $('kvTitle').addEventListener('input', function () {
      kvTouched = true;
    });

    $('btnGenPass').addEventListener('click', function () {
      $('panelPassword').value = randomPassword();
    });

    $('seedInitial').addEventListener('change', function () {
      $('clientEmailWrap').hidden = !$('seedInitial').checked;
    });

    $('btnDeploy').addEventListener('click', deploy);
    $('btnAgain').addEventListener('click', resetAll);

    Array.prototype.forEach.call(document.querySelectorAll('[data-copy-target]'), function (btn) {
      btn.addEventListener('click', function () {
        var target = $(btn.getAttribute('data-copy-target'));
        if (target) copyText(target.textContent || '', btn);
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
