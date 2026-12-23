# راهنمای پروکسی Cloudflare Worker برای Xray

این راهنما نشان می‌دهد چطور فایل `worker.js` این پروژه را روی Cloudflare
Workers منتشر کنید تا کلاینت‌ها از طریق یک دامنهٔ Worker به Xray وصل شوند،
بدون اینکه IP سرور Xray مشخص باشد.

```
کلاینت  ──wss──▶  Cloudflare Worker (worker.js)  ──wss/https──▶  Xray (VLESS/VMess/Trojan + WS)
```

Worker فقط جریان WebSocket را عبور می‌دهد؛ UUID/رمز کاربران را نمی‌بیند و
TLS را برای Xray خاتمه نمی‌دهد. خودِ Xray باید یک اینباند از نوع
**WebSocket** داشته باشد و مسیر (path) آن با مسیری که Worker فوروارد می‌کند
یکی باشد.

---

## ۱. پیش‌نیازها

- حساب Cloudflare (پلن رایگان برای شروع کافی است؛ برای ترافیک بالا پلن Paid
  پیشنهاد می‌شود).
- Node.js و `wrangler` روی کامپیوترتان:

  ```powershell
  npm install -g wrangler
  wrangler login
  ```

- یک دامنه/زیردامنه که به Cloudflare وصل باشد (برای دامنهٔ اختصاصی Worker)
  یا می‌توانید از دامنهٔ رایگان `*.workers.dev` استفاده کنید.
- Xray روی سرور با یک اینباند **ws** و در دسترس بودن پورت آن از سمت
  Cloudflare.

---

## ۲. ساخت اینباند WebSocket در پنل

در پنل → **اینباندها** → **+ اینباند جدید**:

| فیلد | مقدار پیشنهادی |
|---|---|
| پروتکل | `vless` (یا vmess / trojan) |
| ترنسپورت | `ws` |
| امنیت | `tls` |
| پورت | `443` |
| مسیر WS (`ws_path`) | `/ws` |
| فایل گواهی / کلید | مسیر cert و key روی سرور |

نکته‌های مهم:

1. **پورت اینباند را ۴۴۳ بگذارید.** لینک‌های اشتراک پنل، پورت اینباند را در
   لینک می‌نویسند. اگر اینباند روی ۸۴۴۳ باشد، لینک هم `:8443` می‌شود و
   کلاینت به `wss://worker:8443` وصل می‌شود که معمولاً کار نمی‌کند.
2. **امنیت را `tls` بگذارید** تا لینک ساخته‌شده `security=tls` و در نتیجه
   `wss://` باشد. Cloudflare روی پورت ۴۴۳ فقط TLS را می‌پذیرد.
3. گواهی TLS باید معتبر باشد (Let's Encrypt یا Cloudflare Origin Certificate).
4. Xray باید روی `0.0.0.0` گوش بدهد (نه `127.0.0.1`) تا Worker بتواند
   وصل شود؛ در صورت امکان فایروال را طوری تنظیم کنید که فقط IPهای
   Cloudflare مجاز باشند.
5. بهتر است رکورد DNS مربوط به سرور Xray که در `REMOTE` می‌گذارید
   **DNS-only (خاکستری)** باشد تا Worker دوباره از داخل Cloudflare به همان
   زون پروکسی نشود (جلوگیری از حلقه).

---

## ۳. تنظیم و انتشار Worker

فایل `wrangler.toml` را باز کنید و مقدار `REMOTE` را عوض کنید:

```toml
[vars]
REMOTE = "origin.example.com:443"
```

- `REMOTE` می‌تواند `host:port` یا یک URL کامل باشد:
  `wss://origin.example.com:443`، `https://1.2.3.4:8443` و…
- اگر بدون scheme بنویسید، پورت‌های ۴۴۳/۸۴۴۳/۲۰۹۶/۲۰۵۳ به‌صورت خودکار
  `https` و بقیه `http` فرض می‌شوند.
- اگر چند اینباند دارید، می‌توانید با `ROUTES` هر مسیر را به یک سرور بفرستید:

  ```toml
  ROUTES = '{"vless":"origin.example.com:443","vmess":"origin.example.com:8443"}'
  ```

  یا با تنظیمات کامل‌تر:

  ```toml
  ROUTES = '{"vless":{"remote":"origin.example.com:443","path":"/ws","hostHeader":"cdn.example.com"}}'
  ```

  بلندترین پیشوند مسیر برنده است. `path` مسیر ارسالی به Xray را override
  می‌کند (وقتی مسیر عمومی Worker با `ws_path` در Xray فرق دارد) و
  `hostHeader` هدر Host ارسالی را تغییر می‌دهد.

سپس:

```powershell
cd xray-panel-main
wrangler deploy
```

Wrangler یک آدرس مثل `https://xray-relay.<account>.workers.dev` چاپ می‌کند.

> اگر از طریق داشبورد Cloudflare کار می‌کنید: Workers & Pages → Create →
> Worker → محتوای `worker.js` را جای‌گذاری کنید → Settings → Variables →
> `REMOTE` را اضافه کنید → Deploy.

### دامنهٔ اختصاصی (اختیاری)

در `wrangler.toml` خطوط مربوط به `[[routes]]` را از حالت کامنت درآورید:

```toml
[[routes]]
pattern = "relay.example.com"
custom_domain = true
```

و رکورد DNS آن زیردامنه را در Cloudflare بسازید (Proxied).

### انتشار بدون Node.js (REST API)

اگر `wrangler` نصب نیست، اسکریپت آمادهٔ پروژه همان کار را با API انجام می‌دهد:

```powershell
# توکن را در .env.cloudflare بگذارید:  CLOUDFLARE_API_TOKEN=...
python deploy/cloudflare/deploy_worker.py --remote origin.example.com:443 --wait
```

- اسکریپت فایل `worker.js` را به‌صورت ES-module آپلود می‌کند، متغیر `REMOTE`
  (و در صورت نیاز `ROUTES` / `ORIGIN_HOST`) را به‌عنوان binding ست می‌کند،
  دامنهٔ `*.workers.dev` را فعال می‌کند و در پایان `/health` را چک می‌کند.
- با `--routes '{"vless":"origin.example.com:443"}'` چند مسیر را به سرورهای
  مختلف بفرستید و با `--dry-run` فقط ببینید چه چیزی ارسال می‌شود.
- توکن باید دسترسی **Workers Scripts: Edit** روی همان اکانت را داشته باشد.
- برای دامنهٔ اختصاصی، بعد از انتشار در داشبورد: Worker → Settings → Domains
  & Routes → Add custom domain.

---

## ۴. اتصال پنل به Worker

در پنل → **تنظیمات**:

- **دامنهٔ لینک‌های کانفیگ (public host)**: دامنهٔ Worker، مثلاً
  `xray-relay.<account>.workers.dev` یا `relay.example.com` — بدون
  `https://` و بدون اسلش انتهایی.
- **آدرس پایهٔ اشتراک (public base URL)**: آدرس عمومی خود پنل، برای ساخت
  لینک‌های `/sub/<token>`.

حالا در صفحهٔ کاربران، لینک‌ها به شکل زیر ساخته می‌شوند:

```
vless://<uuid>@relay.example.com:443?type=ws&path=%2Fws&security=tls&fp=chrome#...
```

یعنی:

- Host = دامنهٔ Worker
- Port = پورت اینباند (۴۴۳)
- Path = `ws_path` اینباند (`/ws`)
- Security = `tls` → کلاینت از `wss://` استفاده می‌کند

اگر لینک‌ها پورت یا مسیر اشتباه داشتند، مقدار پورت اینباند و `ws_path` را
بررسی کنید. اگر لینک `security=none` بود یعنی امنیت اینباند روی `tls`
تنظیم نشده است.

### آی‌پی‌های جایگزین (Clean IP)

اگر دامنهٔ Worker روی شبکهٔ بعضی کاربران باز نمی‌شود، در پنل → **آی‌پی‌ها**
فهرست آی‌پی‌های لبهٔ Cloudflare را ببینید (پیش‌فرض ۱۲ IPv4 + ۳ IPv6) یا
آی‌پی دلخواه اضافه کنید. دکمهٔ **بررسی پینگ** تأخیر هر آی‌پی را اندازه
می‌گیرد. در صفحهٔ هر کاربر، بخش **اتصال از طریق آی‌پی** برای هر آی‌پی یک
لینک آماده می‌سازد که فقط آدرس آن عوض شده و `sni`/`host` همچنان دامنهٔ
عمومی Worker است؛ به همین دلیل مسیریابی Worker و گواهی TLS تغییری نمی‌کند.

---

## ۵. تست

۱. سلامت Worker:

```powershell
curl https://relay.example.com/health
```

باید JSON با `"ok": true` برگردد. درخواست‌های HTTP عادی صفحهٔ بی‌ضرری
(camouflage) نشان می‌دهند و دربارهٔ Xray چیزی لو نمی‌دهند.

۲. تست WebSocket (با `wscat`):

```powershell
npx wscat -c "wss://relay.example.com/ws"
```

اگر اتصال برقرار شد (`Connected`)، مسیر و TLS درست است. بستن فوری توسط
Xray طبیعی است چون handshake پروتکل VLESS انجام نشده است.

۳. تست نهایی: لینک ساخته‌شده در پنل را در v2rayNG / Nekoray / Streisand
   وارد کنید و یک سایت را باز کنید.

---

## ۶. عیب‌یابی

| نشانه | علت احتمالی | راه‌حل |
|---|---|---|
| `404 No upstream configured` | نه `REMOTE` ست شده نه `ROUTES` با مسیر هم‌خوان | `REMOTE` را در Wrangler/Dashboard تنظیم و دوباره deploy کنید |
| `502 Upstream did not accept...` | Xray خاموش است، پورت بسته است یا `path` اینباند با مسیر Worker یکی نیست | `ws_path` را برابر مسیر عمومی بگذارید؛ پورت/فایروال را بررسی کنید |
| `502 Upstream connection failed` | پورت مقصد توسط Workers مجاز نیست یا DNS اشتباه است | پورت ۴۴۳ (یا ۸۰) استفاده کنید؛ `REMOTE` را با IP/دامنهٔ درست بگذارید |
| کلاینت وصل می‌شود ولی ترافیک رد نمی‌شود | `security` لینک `none` است یا پورت لینک ۸۴۴۳ است | امنیت اینباند = `tls`، پورت اینباند = `443` |
| خطای ۱۰۱۵/۵۲۳ از Cloudflare | Worker کرش کرده یا به upstream نرسیده | `wrangler tail` را اجرا کنید و لاگ خطا را ببینید |
| حلقه/تایم‌اوت | `REMOTE` روی همان دامنهٔ Proxied در Cloudflare است | رکورد DNS سرور را DNS-only کنید یا از IP استفاده کنید |

لاگ زندهٔ Worker:

```powershell
wrangler tail
```

---

## ۷. محدودیت‌ها و نکات امنیتی

- Worker به پورت‌های محدودی از اینترنت می‌تواند وصل شود؛ ۴۴۳ و ۸۰ مطمئن‌ترین
  گزینه‌ها هستند.
- ترافیک WebSocket طولانی‌مدت ممکن است به سقف مدت‌زمان/CPU پلن رایگان
  بخورد؛ برای استفادهٔ جدی پلن Paid مناسب‌تر است.
- Worker آدرس IP واقعی کاربران را به Xray نمی‌رساند؛ محدودیت IP در Xray
  بر اساس IP لبهٔ Cloudflare عمل می‌کند، نه IP کاربر. اگر به per-IP limit
  دقیق نیاز دارید، از اتصال مستقیم یا REALITY استفاده کنید.
- کلید/رمز کاربران از Worker عبور می‌کند (داخل TLS) اما Worker آن را
  ذخیره یا لاگ نمی‌کند. با این حال، برای امنیت بیشتر از پنل و Xray روی
  سرور خودتان محافظت کنید.
- اگر Worker را روی همان دامنهٔ پنل سوار کرده‌اید، مسیرهای پنل را در
  `ROUTES` جدا نگه دارید تا با مسیر websocket تداخل نکنند.

---

## ۸. حذف Worker

```powershell
wrangler delete
```

یا از داشبورد Cloudflare → Workers & Pages → Worker → Settings → Delete.
