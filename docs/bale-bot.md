# راه‌اندازی پنل از پیام‌رسان بله (Bale Setup Bot)

این قابلیت برای کاربرانی است که به سایت‌های خارجی (از جمله سایت راه‌انداز وب) دسترسی ندارند و می‌خواهند پنل Xray را از داخل **بله** راه‌اندازی کنند. ربات بله فقط برای **راه‌اندازی و استقرار** است؛ VPN یا پروکسی نیست و کانفیگ‌های کاربران را توزیع نمی‌کند.

دو مسیر پشتیبانی می‌شود:

| دستور در بله | نتیجه |
|---|---|
| `/cloudflare` | ساخت یا به‌روزرسانی پنل Workers در حساب Cloudflare خودتان (بدون سرور) |
| `/vps` | ساخت یک دستور نصب یک‌بارمصرف برای نصب پنل پایتونی روی VPS (اوبونتو/دبیان) با دامنه، HTTPS، Xray، nginx و اولین کانفیگ VLESS/WS |
| `/status` | نمایش مرحلهٔ فعلی |
| `/retry` | تلاش دوباره پس از خطا |
| `/cancel` | لغو عملیات و پاک کردن وضعیت |
| `/help` | راهنما |

ربات فقط در **چت خصوصی** کار می‌کند. پیام‌های حاوی توکن Cloudflare و رمز عبور پس از خواندن (در صورت امکان در بله) حذف می‌شوند و وضعیت گفتگو به‌صورت رمزنگاری‌شده و موقت در KV نگهداری می‌شود.

---

## ۱. ساخت ربات در بله

1. در بله به **[botfather@](https://ble.ir/botfather)** پیام دهید.
2. با دستور `/newbot` (یا گزینهٔ ساخت ربات) یک ربات بسازید و نام و یوزرنیم آن را انتخاب کنید.
3. توکن ربات (شبیه `123456789:...`) را از BotFather بگیرید. این توکن مثل رمز عبور است؛ آن را در چت، لاگ یا گیت قرار ندهید.

> ربات را می‌توانید بعداً با `/revoke` در BotFather باطل کنید و توکن جدید بسازید.

---

## ۲. استقرار سایت راه‌انداز و اتصال ربات

زیرساخت این بخش همان Worker سایت راه‌انداز (`xray-panel-setup`) است که مسیرهای بله به آن اضافه شده‌اند:

- `POST /bale/webhook/<BALE_WEBHOOK_SECRET>` — دریافت آپدیت‌های بله (وب‌هوک)
- `GET /bale/vps-config/<token>` — دریافت رمزنگاری‌شدهٔ تنظیمات VPS (یک‌بارمصرف، ۱ ساعت اعتبار)
- `GET /bale/bootstrap.sh` — اسکریپت نصب VPS (از مخزن GitHub با fallback به jsDelivr)
- `GET /bale/repo.tar.gz` — پروکسی آرشیو سورس پروژه برای VPS

### روش الف — وب‌هوک (پیش‌نهادی)

روی رایانه‌ای که توکن Cloudflare شما در `.env.cloudflare` (گیت‌ایگنور شده) هست:

```bash
# توکن ربات را در متغیر محیطی بگیرید تا در history ذخیره نشود:
read -rs BALE_BOT_TOKEN && export BALE_BOT_TOKEN

python deploy/cloudflare/deploy_setup.py
```

اسکریپت `deploy_setup.py` این کارها را انجام می‌دهد:

1. توکن ربات را با `getMe` در Bale بررسی می‌کند (توکن هرگز چاپ نمی‌شود).
2. فضای KV با نام `xray-panel-bale-state` را بازاستفاده یا ایجاد می‌کند و به‌عنوان `BALE_STATE` به Worker وصل می‌کند.
3. `BALE_BOT_TOKEN` و `BALE_WEBHOOK_SECRET` (تصادفی) را به‌صورت Secret و `BALE_SETUP_ORIGIN` را به‌صورت plain binding روی Worker تنظیم می‌کند.
4. `setup-worker.js` را روی Worker با نام `xray-panel-setup` آپلود می‌کند (یا `--name` دلخواه) و `workers.dev` را فعال می‌کند.
5. وب‌هوک بله را روی `https://<worker>/bale/webhook/<secret>` ثبت می‌کند و منوی دستورهای ربات را با `setMyCommands` تنظیم می‌کند.
6. مقادیر `BALE_*` و `BALE_SETUP_KV_ID` را در `.env.cloudflare` ذخیره می‌کند تا اجرای بعدی همان ربات/KV را بازاستفاده کند. (توکن‌ها، secretها و آدرس وب‌هوک چاپ نمی‌شوند.)

اگر بعداً بخواهید توکن ربات را عوض کنید، کافی است دوباره با `BALE_BOT_TOKEN` جدید اجرا کنید؛ `BALE_WEBHOOK_SECRET` و KV قبلی حفظ می‌شوند.

### روش ب — نظرسنجی زمان‌بندی‌شده (بدون وب‌هوک)

اگر وب‌هوک بله به هر دلیلی به Worker نرسید (مثلاً دامنهٔ `workers.dev` از سمت بله در دسترس نبود یا از دامنهٔ اختصاصی پشت پروکسی استفاده می‌کنید)، می‌توانید از حالت Polling استفاده کنید:

```bash
python deploy/cloudflare/deploy_setup.py --transport polling
```

در این حالت اسکریپت `deleteWebhook` را صدا می‌زند و یک Cron Trigger هر دقیقه روی Worker فعال می‌کند؛ Worker با `getUpdates` و offset ذخیره‌شده در KV پیام‌ها را دریافت می‌کند. بین وب‌هوک و Polling فقط یکی باید فعال باشد؛ همان اسکریپت خودش حالت دیگر را غیرفعال می‌کند. برای برگشت به وب‌هوک: `--transport webhook`.

> Cron در پلن رایگان Workers با فاصلهٔ حداقل یک دقیقه کار می‌کند؛ Polling کمی کندتر از وب‌هوک است.

### محدود کردن دسترسی (اختیاری ولی توصیه‌شده)

ربات بله به‌طور پیش‌فرض برای هر کسی که یوزرنیمش را پیدا کند پاسخ می‌دهد (با توکن/حساب خودش). اگر می‌خواهید فقط شما بتوانید از آن استفاده کنید، شناسهٔ چت عددی خود را در `BALE_ALLOWED_CHATS` قرار دهید (چند شناسه با کاما):

```bash
python deploy/cloudflare/deploy_setup.py --bale-allowed-chats '123456789'
```

شناسهٔ چت خود را می‌توانید از پیام‌های لاگ ربات یا یک ابزار سادهٔ `getUpdates` ببینید؛ یا موقتاً ربات را بدون محدودیت راه بیندازید و پس از دریافت `chat.id` در پیام‌های خود، آن را تنظیم کنید.

### معادل دستی (در صورت نیاز)

اگر نمی‌خواهید از `deploy_setup.py` استفاده کنید، می‌توانید Worker را با `wrangler` یا REST API آپلود کنید و این bindingها را تنظیم کنید:

| نام | نوع | توضیح |
|---|---|---|
| `BALE_STATE` | KV namespace | نگهداری وضعیت رمزنگاری‌شدهٔ گفتگوها و توکن‌های VPS |
| `BALE_BOT_TOKEN` | Secret | توکن ربات از BotFather |
| `BALE_WEBHOOK_SECRET` | Secret | رشتهٔ تصادفی طولانی (مثلاً ۴۸ کاراکتر هگز) در مسیر وب‌هوک |
| `BALE_SETUP_ORIGIN` | Plain text | آدرس کامل Worker، مثل `https://xray-panel-setup.parsatech0-panel.workers.dev` |
| `BALE_ALLOWED_CHATS` | Plain text (اختیاری) | شناسه‌های چت مجاز، جداشده با کاما |
| `BALE_STATE_KEY` | Secret (اختیاری) | کلید جدا برای رمزنگاری؛ پیش‌فرض از `BALE_WEBHOOK_SECRET` مشتق می‌شود |

سپس وب‌هوک را ثبت کنید (آدرس کامل شامل secret است؛ آن را جایی عمومی نگذارید):

```bash
curl -sS -X POST "https://tapi.bale.ai/bot<BOT_TOKEN>/setWebhook" \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://<setup-worker>/bale/webhook/<BALE_WEBHOOK_SECRET>"}'
```

بررسی وضعیت وب‌هوک:

```bash
curl -sS "https://tapi.bale.ai/bot<BOT_TOKEN>/getWebhookInfo"
```

---

## ۳. راه‌اندازی از بله — مسیر Cloudflare Workers

در چت خصوصی با ربات:

1. `/cloudflare` را بفرستید.
2. یک API Token از Cloudflare با دسترسی‌های زیر بسازید و بفرستید:
   - Account → **Workers Scripts: Edit**
   - Account → **Workers KV Storage: Edit**
   - Account → **Account Settings: Read**
   (ربات فقط API Token را می‌پذیرد، نه Global API Key.)
3. اگر چند حساب دارید، شمارهٔ حساب را انتخاب کنید (در صورت یکی بودن، خودکار انتخاب می‌شود).
4. نام Worker را بفرستید (`/skip` = نام پیش‌فرض `xray-panel`).
5. زیردامنهٔ `workers.dev` موجود استفاده می‌شود؛ اگر وجود ندارد، یک زیردامنه انتخاب کنید (یا در صورت نبودن، ربات می‌سازد).
6. رمز ورود پنل را بفرستید (حداقل ۶ کاراکتر) یا `/random` برای رمز تصادفی ۱۶ کاراکتری.
7. بگویید کانفیگ اولیه ساخته شود یا نه: `بله` یا `خیر`.

ربات سپس Worker را آپلود می‌کند، آدرس `workers.dev` را فعال می‌کند، فضای KV هم‌نام را بازاستفاده/ایجاد می‌کند و در صورت خالی بودن، اینباند `Xray Edge` (VLESS+WS) و کلاینت `parsa` را می‌سازد. در پایان آدرس پنل، رمز ورود، نام KV و لینک اشتراک (در صورت ساخته شدن) را می‌فرستد و وضعیت گفتگو را پاک می‌کند.

نکته‌ها:
- اگر آدرس جدید `workers.dev` در ابتدا `404` داد، ۳۰ تا ۹۰ ثانیه صبر کنید.
- اگر سهمیهٔ روزانهٔ نوشتن KV تمام شده باشد، خود پنل ساخته می‌شود ولی ساخت کانفیگ اولیه هشدار می‌دهد؛ بعد از ریست سهمیه (۰۰:۰۰ UTC) از داشبورد پنل اینباند و کلاینت بسازید.
- اگر Worker/KV با همان نام از قبل داده داشته باشد، داده‌ها دست‌نخورده می‌مانند (رمز پنل روی Worker آپلودشده به‌روزرسانی می‌شود).
- پس از پایان کار، توکن Cloudflare را در داشبورد باطل/چرخش کنید.

---

## ۴. راه‌اندازی از بله — مسیر VPS

در چت خصوصی با ربات:

1. `/vps` را بفرستید.
2. دامنهٔ پنل را بفرستید؛ مثلاً `panel.example.com` (بدون `https://` و بدون مسیر).
3. رمز عبور مدیر پنل (نام کاربری `admin`) را بفرستید (حداقل ۸ کاراکتر انگلیسی/عدد/نماد و بدون فاصله) یا `/random`.

ربات یک دستور آمادهٔ یک‌خطی می‌فرستد:

```bash
curl -fsSL https://<setup-worker>/bale/bootstrap.sh | sudo bash -s -- \
  --setup-url https://<setup-worker> --token <توکن-یک‌بارمصرف>
```

این دستور را روی **VPS اوبونتو/دبیان** (معمولاً با کاربر `root` یا `sudo`) اجرا کنید. اگر کاربر root هستید و `sudo` نصب نیست، می‌توانید `sudo ` را از دستور حذف کنید.

### پیش‌نیازهای VPS

- Ubuntu 22.04/24.04 یا Debian 11/12 (Fresh server توصیه می‌شود) با دسترسی root یا sudo
- رکورد **A** دامنه به IP همان سرور اشاره کند
- پورت‌های **80** و **443** روی سرور باز باشند (فایروال ابری و ufw)
- Xray از قبل روی سرور نصب نباشد یا حداقل پورت/کانفیگ تداخلی نداشته باشد (اسکریپت در صورت وجود `/usr/local/bin/xray` از آن استفاده می‌کند)
- دسترسی خروجی سرور برای دانلود بسته‌ها/مخزن و دریافت گواهی Let's Encrypt

### اسکریپت `deploy/bootstrap.sh` چه می‌کند؟

1. تنظیمات رمزنگاری‌شده را از `GET /bale/vps-config/<token>` می‌گیرد؛ این توکن یک‌بارمصرف است و حداکثر ۱ ساعت اعتبار دارد (همراه با `--dry-run` فقط اعتبارسنجی می‌شود، ولی توکن مصرف می‌شود).
2. بسته‌های `python3`, `python3-venv`, `python3-pip`, `curl`, `tar`, `gzip`, `nginx`, `certbot`, `sudo` را نصب می‌کند.
3. در صورت نبودن، Xray-core را با اسکریپت رسمی XTLS نصب می‌کند.
4. سورس پروژه را از Worker (مسیر `/bale/repo.tar.gz`) یا در صورت خطا از GitHub می‌گیرد و در `/opt/xray-panel` قرار می‌دهد؛ `.env` و دیتابیس موجود را بازنویسی نمی‌کند.
5. `.env` امن با `SECRET_KEY` تصادفی می‌نویسد/به‌روزرسانی می‌کند: `PUBLIC_TLS=1`, `PUBLIC_PORT=443`, `XRAY_SYSTEMCTL_SUDO=1`.
6. سرویس `xray-panel` (venv + systemd) را نصب و یک قانون محدود sudoers در `/etc/sudoers.d/xray-panel-xray` ایجاد می‌کند تا کاربر `xraypanel` فقط بتواند سرویس `xray` را start/stop/restart کند.
7. مدیر `admin` با رمز انتخابی، اینباند `Xray Edge` (VLESS + WS روی `127.0.0.1:10000` با مسیر `/ws`)، کلاینت `parsa` و تنظیمات عمومی (`public_host`, `public_base_url`) را می‌سازد و `config.json` را می‌نویسد.
8. سرویس‌های `xray` و `xray-panel` را راه‌اندازی/ری‌استارت می‌کند.
9. nginx را تنظیم می‌کند: `https://<domain>/ws` → Xray روی `127.0.0.1:10000` و `https://<domain>/` → پنل روی `127.0.0.1:8080`.
10. گواهی Let's Encrypt را با webroot می‌گیرد، کانفیگ HTTPS نهایی را فعال می‌کند و `https://<domain>/login` را بررسی می‌کند.

رمز عبور مدیر در دستور نصب یا فایل‌های سرور نوشته نمی‌شود و توسط اسکریپت چاپ نمی‌شود؛ فقط از طریق متغیر محیطی به seeder پاس داده می‌شود. با این حال خود رمز در پیام چت بله با شما ارسال می‌شود (در چت خصوصی).

پس از نصب:

- آدرس ورود: `https://<domain>/login`
- نام کاربری: `admin`
- رمز: همان رمزی که در بله فرستادید
- پنل را باز کنید؛ در صفحهٔ کلاینت، لینک/لینک اشتراک `parsa` را ببینید (آدرس عمومی روی ۴۴۳ و TLS advertise می‌شود).
- تمدید خودکار گواهی: بستهٔ certbot تایمر تمدید نصب می‌کند؛ برای بررسی: `certbot renew --dry-run`

### نکته‌ها و رفع اشکال VPS

| مشکل | بررسی |
|---|---|
| `Could not fetch setup configuration` | توکن منقضی یا مصرف شده است؛ دوباره `/vps` را در بله بزنید |
| خطای دریافت گواهی Let's Encrypt | رکورد A دامنه به IP سرور اشاره کند و پورت 80 از اینترنت باز باشد |
| `nginx -t` یا پورت اشغال | سرویس/سایت دیگری روی 80/443 یا دامنهٔ یکسان نباشد |
| Xray یا پنل بالا نیامد | `systemctl status xray`, `systemctl status xray-panel`, `journalctl -u xray-panel -n 100` |
| تغییرات پنل روی Xray اعمال نمی‌شود | دکمهٔ ری‌استارت Xray در داشبورد باید با قانون sudoers کار کند؛ وجود `/etc/sudoers.d/xray-panel-xray` و `XRAY_SYSTEMCTL_SUDO=1` در `.env` را بررسی کنید |
| دانلود سورس از GitHub ناموفق | دسترسی خروجی VPS یا مسیر `/bale/repo.tar.gz` روی Worker را بررسی کنید |

---

## ۵. امنیت و حریم خصوصی

- **فقط چت خصوصی:** پیام‌های گروه/کانال نادیده گرفته می‌شوند.
- **حذف پیام‌های حساس:** پیام توکن Cloudflare و رمز عبور و همچنین توکن‌های نامعتبر (که ممکن است بخشی از توکن واقعی باشند) با `deleteMessage` حذف می‌شوند (بله حذف پیام‌های ورودی در چت خصوصی را تا ۴۸ ساعت پشتیبانی می‌کند).
- **وضعیت رمزنگاری‌شده:** وضعیت گفتگو با AES-GCM و کلید مشتق‌شده از `BALE_WEBHOOK_SECRET` (یا `BALE_STATE_KEY`) در `BALE_STATE` ذخیره می‌شود. TTL وضعیت گفتگو ۳۰ دقیقه و TTL تنظیمات VPS ۱ ساعت است. توکن VPS پس از اولین خواندن معتبر حذف می‌شود.
- **عدم ذخیرهٔ دائمی:** پس از اتمام موفق هر عملیات، وضعیت گفتگو از KV حذف می‌شود.
- **وب‌هوک:** مسیر وب‌هوک شامل یک secret تصادفی ۴۸ کاراکتری است و مقایسه به‌صورت زمان‌ثابت انجام می‌شود. هدرهای `X-Bale-Api-Secret-Token` / `X-Telegram-Bot-Api-Secret-Token` هم پذیرفته می‌شوند. پاسخ به درخواست‌های نامعتبر 403 است.
- **محدودسازی مصرف:** با `BALE_ALLOWED_CHATS` می‌توانید فقط چت خودتان را مجاز کنید.
- **توکن‌ها در گیت نیستند:** `BALE_BOT_TOKEN`، `BALE_WEBHOOK_SECRET` و توکن Cloudflare فقط در `.env.cloudflare` (گیت‌ایگنور) و Secretهای Cloudflare نگهداری می‌شوند. خروجی `deploy_setup.py` این مقادیر را چاپ نمی‌کند.
- **سهمیهٔ KV:** هر گفتگو/مرحله یک نوشتن در `BALE_STATE` دارد؛ اگر سهمیهٔ روزانهٔ KV حساب تمام شود، ربات پیام خطا می‌دهد. برای ربات راه‌انداز از KV کم‌مصرف استفاده می‌شود، اما حساب‌های پرمصرف ممکن است به سهمیه بخورند.

---

## ۶. تست و توسعه

تست‌های خودکار ربات (بدون اتصال واقعی به Cloudflare/Bale؛ با fetch و KV شبیه‌سازی‌شده):

```bash
node tests_bale_worker.mjs
```

بررسی نحو اسکریپت‌ها:

```bash
node --check deploy/cloudflare/setup-worker.js   # یا کپی با پسوند .mjs
bash -n deploy/bootstrap.sh
python -m py_compile deploy/cloudflare/deploy_setup.py deploy/render/seed.py
```

اجرای همهٔ تست‌های پنل پایتونی:

```bash
python tests_phase2.py
python tests_phase3.py
python tests_phase4.py
python tests_phase5.py
python tests_phase6.py
python tests_phase9.py
python tests_smoke.py
```

فایل‌های مرتبط:

- `deploy/cloudflare/setup-worker.js` — Worker سایت راه‌انداز + ربات بله
- `deploy/cloudflare/deploy_setup.py` — استقرار Worker، تنظیم Secretها و ثبت وب‌هوک/Polling
- `deploy/bootstrap.sh` — نصب‌کنندهٔ خودکار VPS
- `deploy/render/seed.py` — seed مشترک کانتینر/VPS (مدیر، اینباند، کلاینت، تنظیمات، config)
- `app/config.py` / `app/share_links.py` — پشتیبانی `PUBLIC_TLS`/`PUBLIC_PORT` و `XRAY_SYSTEMCTL_SUDO`
- `tests_bale_worker.mjs` — تست‌های ربات بله
