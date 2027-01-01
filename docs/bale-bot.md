# راه‌اندازی پنل از پیام‌رسان‌های ایرانی (بله، سروش+، روبیکا)

این قابلیت برای کاربرانی است که به سایت‌های خارجی (از جمله سایت راه‌انداز وب) دسترسی ندارند و می‌خواهند پنل Xray را از داخل یک پیام‌رسان ایرانی راه‌اندازی کنند. ربات‌های راه‌انداز فقط برای **راه‌اندازی و استقرار** هستند؛ VPN یا پروکسی نیستند و کانفیگ‌های کاربران را توزیع نمی‌کنند.

ربات‌های پشتیبانی‌شده:

| پیام‌رسان | BotFather | Bot API | توکن / نام متغیر |
|---|---|---|---|
| **بله (Bale)** | [ble.ir/botfather](https://ble.ir/botfather) | `https://tapi.bale.ai/bot<token>/<method>` | `BALE_BOT_TOKEN` |
| **سروش+ (Soroush Plus)** | [splus.ir/botfather](https://splus.ir/botfather) | `https://api.splus.ir/bot<token>/<method>` | `SPLUS_BOT_TOKEN` |
| **روبیکا (Rubika)** | [rubika.ir/botfather](https://rubika.ir/botfather) | `https://botapi.rubika.ir/v3/<token>/<method>` | `RUBIKA_BOT_TOKEN` |

> ساخت ربات در BotFather بله ممکن است به تأیید سطح توسعه‌دهنده (کد ملی/پیامک) نیاز داشته باشد. اگر به آن دسترسی ندارید، سروش+ یا روبیکا را انتخاب کنید. Bot API سروش+ سازگار با Telegram Bot API است و روبیکا API جداگانه‌ای دارد.

دو مسیر پشتیبانی می‌شود و در هر سه پیام‌رسان یکسان است:

| دستور در چت خصوصی ربات | نتیجه |
|---|---|
| `/cloudflare` | ساخت یا به‌روزرسانی پنل Workers در حساب Cloudflare خودتان (بدون سرور) |
| `/vps` | ساخت یک دستور نصب یک‌بارمصرف برای نصب پنل پایتونی روی VPS (اوبونتو/دبیان) با دامنه، HTTPS، Xray، nginx و اولین کانفیگ VLESS/WS |
| `/status` | نمایش مرحلهٔ فعلی |
| `/retry` | تلاش دوباره پس از خطا |
| `/cancel` | لغو عملیات و پاک کردن وضعیت |
| `/help` | راهنما |

ربات‌ها فقط در **چت خصوصی** کار می‌کنند. پیام‌های حاوی توکن Cloudflare، رمز عبور و توکن‌های نامعتبر پس از خواندن (تا جایی که API هر پیام‌رسان اجازه دهد) حذف می‌شوند و وضعیت گفتگو به‌صورت رمزنگاری‌شده و موقت در KV نگهداری می‌شود.

---

## ۱. ساخت ربات

### سروش+

1. وارد نسخهٔ وب [web.splus.ir](https://web.splus.ir/) (یا اپلیکیشن سروش+) شوید.
2. به [splus.ir/botfather](https://splus.ir/botfather) بروید یا در سروش+ به BotFather پیام دهید.
3. با دستور `/newbot` یک ربات بسازید و نام و یوزرنیم آن را انتخاب کنید.
4. توکن ربات را بردارید (قالبی شبیه `123456:ABC-DEF...` دارد). این توکن مثل رمز عبور است؛ آن را در چت، لاگ، اسکرین‌شات یا گیت قرار ندهید.

### روبیکا

1. وارد نسخهٔ وب [web.rubika.ir](https://web.rubika.ir/) (یا اپلیکیشن روبیکا) شوید.
2. به [rubika.ir/botfather](https://rubika.ir/botfather) بروید یا در روبیکا به BotFather پیام دهید.
3. یک ربات جدید بسازید و توکن آن را بردارید. توکن را محرمانه نگه دارید.

### بله (پشتیبانی قدیمی)

1. در بله به **[botfather@](https://ble.ir/botfather)** پیام دهید.
2. با دستور `/newbot` (یا گزینهٔ ساخت ربات) یک ربات بسازید و نام و یوزرنیم آن را انتخاب کنید.
3. توکن ربات (شبیه `123456789:...`) را از BotFather بگیرید.

> در صورت لو رفتن توکن، آن را در BotFather باطل (`/revoke`) و توکن جدید را جایگزین کنید.

---

## ۲. استقرار Worker راه‌انداز و اتصال ربات‌ها

زیرساخت این بخش همان Worker سایت راه‌انداز (`xray-panel-setup`) است. برای هر پیام‌رسان مسیرهای جداگانه وجود دارد:

| پیام‌رسان | وب‌هوک | دریافت تنظیمات VPS | اسکریپت نصب | آرشیو سورس |
|---|---|---|---|---|
| بله | `POST /bale/webhook/<BALE_WEBHOOK_SECRET>` | `GET /bale/vps-config/<token>` | `GET /bale/bootstrap.sh` | `GET /bale/repo.tar.gz` |
| سروش+ | `POST /soroush/webhook/<SPLUS_WEBHOOK_SECRET>` | `GET /soroush/vps-config/<token>` | `GET /soroush/bootstrap.sh` | `GET /soroush/repo.tar.gz` |
| روبیکا | `POST /rubika/webhook/<RUBIKA_WEBHOOK_SECRET>` | `GET /rubika/vps-config/<token>` | `GET /rubika/bootstrap.sh` | `GET /rubika/repo.tar.gz` |

مسیرهای `/bale/...` برای VPS همچنان به‌عنوان مسیر مشترک و سازگار با نسخه‌های قبلی در دسترس‌اند؛ دستور نصب VPS در هر سه ربات از `/bale/bootstrap.sh` استفاده می‌کند و اسکریپت نصب تنظیمات را از `/bale/vps-config/<token>` می‌گیرد. توکن‌های VPS بین هر سه پیام‌رسان در یک فضای KV مشترک (`BOT_STATE`) ذخیره می‌شوند و یک‌بارمصرف هستند.

### روش الف — وب‌هوک (پیش‌فرض)

روی رایانه‌ای که توکن Cloudflare شما در `.env.cloudflare` (گیت‌ایگنور شده) هست، توکن ربات را در متغیر محیطی بگیرید تا در history ذخیره نشود:

**سروش+:**

```bash
read -rs SPLUS_BOT_TOKEN && export SPLUS_BOT_TOKEN
python deploy/cloudflare/deploy_setup.py
```

**روبیکا:**

```bash
read -rs RUBIKA_BOT_TOKEN && export RUBIKA_BOT_TOKEN
python deploy/cloudflare/deploy_setup.py
```

**بله (سازگار با نسخهٔ قبلی):**

```bash
read -rs BALE_BOT_TOKEN && export BALE_BOT_TOKEN
python deploy/cloudflare/deploy_setup.py
```

یا توکن را مستقیم با فلگ بدهید و چند ربات را هم‌زمان تنظیم کنید:

```bash
python deploy/cloudflare/deploy_setup.py \
  --soroush-token '123456:ABC-DEF...' \
  --rubika-token 'TOKEN...'
```

اسکریپت `deploy_setup.py` این کارها را انجام می‌دهد:

1. توکن هر ربات فعال را با `getMe` در همان پیام‌رسان بررسی می‌کند (توکن هرگز چاپ نمی‌شود).
2. فضای KV مشترک با نام `xray-panel-bot-state` را بازاستفاده یا ایجاد می‌کند (یا فضای قدیمی `xray-panel-bale-state` را در صورت وجود بازاستفاده می‌کند) و آن را به‌عنوان `BOT_STATE` به Worker وصل می‌کند.
3. `BOT_STATE_KEY` (کلید رمزنگاری مشترک) را به‌صورت Secret و برای هر ربات فعال `*_BOT_TOKEN` و `*_WEBHOOK_SECRET` (تصادفی) را به‌صورت Secret و `*_SETUP_ORIGIN` و `*_TRANSPORT` را به‌صورت plain binding روی Worker تنظیم می‌کند.
4. `setup-worker.js` را روی Worker با نام `xray-panel-setup` آپلود می‌کند (یا `--name` دلخواه) و `workers.dev` را فعال می‌کند.
5. برای بله و سروش+ وب‌هوک را با `setWebhook` روی `https://<worker>/<route>/webhook/<secret>` ثبت می‌کند؛ برای روبیکا `updateBotEndpoints` را با `type: "ReceiveUpdate"` صدا می‌زند.
6. منوی دستورها را با `setMyCommands` (بله/سروش+) یا `setCommands` (روبیکا) تنظیم می‌کند.
7. مقادیر `BALE_*`، `SPLUS_*`، `RUBIKA_*`، `BOT_STATE_KEY` و `BOT_STATE_KV_ID` را در `.env.cloudflare` ذخیره می‌کند تا اجرای بعدی همان ربات‌ها/KV را بازاستفاده کند. (توکن‌ها، secretها و آدرس وب‌هوک هرگز چاپ نمی‌شوند.)
8. اگر هیچ رباتی در حالت Polling نباشد، Cron Trigger را غیرفعال می‌کند؛ اگر حداقل یکی در حالت Polling باشد، یک Cron Trigger هر دقیقه فعال می‌کند.

اگر بعداً بخواهید توکن یک ربات را عوض کنید، کافی است دوباره با توکن جدید همان پیام‌رسان اجرا کنید؛ `*_WEBHOOK_SECRET` و KV قبلی حفظ می‌شوند. برای حذف کامل یک پیام‌رسان از Worker و فایل `.env.cloudflare` از `--clear` استفاده کنید:

```bash
python deploy/cloudflare/deploy_setup.py --clear bale
```

### روش ب — نظرسنجی زمان‌بندی‌شده (Polling بدون نیاز به وب‌هوک)

اگر سرورهای پیام‌رسان نتوانند به وب‌هوک `workers.dev` شما وصل شوند (یا از دامنهٔ اختصاصی پشت پروکسی استفاده می‌کنید)، می‌توانید هر ربات را در حالت Polling بگذارید:

```bash
# فقط سروش+ را در حالت Polling قرار بده (روبیکا/بله در حالت وب‌هوک می‌مانند):
python deploy/cloudflare/deploy_setup.py --soroush-transport polling

# روبیکا در حالت Polling:
python deploy/cloudflare/deploy_setup.py --rubika-transport polling

# بله در حالت Polling (سازگار با نسخهٔ قبلی):
python deploy/cloudflare/deploy_setup.py --transport polling

# یا پیش‌فرض Polling برای همهٔ ربات‌هایی که فلگ اختصاصی ندارند:
python deploy/cloudflare/deploy_setup.py --transport polling
```

در این حالت:

- برای بله و سروش+ اسکریپت `deleteWebhook` را صدا می‌زند.
- برای روبیکا (که متد حذف وب‌هوک مستند ندارد) اسکریپت تلاش می‌کند Endpoint را با `url` خالی پاک کند؛ خطای احتمالی این مرحله بی‌صدا نادیده گرفته می‌شود.
- یک Cron Trigger هر دقیقه روی Worker فعال می‌شود و Worker با `getUpdates` و offset ذخیره‌شده در KV پیام‌ها را دریافت می‌کند (`offset` برای بله/سروش+ و `next_offset_id` برای روبیکا).
- بین وب‌هوک و Polling برای هر ربات فقط یکی باید فعال باشد؛ همان اسکریپت خودش حالت دیگر را غیرفعال می‌کند. برای برگشت به وب‌هوک: `--soroush-transport webhook` / `--rubika-transport webhook` / `--transport webhook`.

> Cron در پلن رایگان Workers با فاصلهٔ حداقل یک دقیقه کار می‌کند؛ Polling کمی کندتر از وب‌هوک است. برای چند ربات، یک Cron مشترک همهٔ ربات‌های Polling را پردازش می‌کند.

### محدود کردن دسترسی (اختیاری ولی توصیه‌شده)

ربات‌ها به‌طور پیش‌فرض برای هر کسی که یوزرنیمشان را پیدا کند پاسخ می‌دهند (با توکن/حساب خودش). اگر می‌خواهید فقط شما بتوانید از یک ربات استفاده کنید، شناسهٔ چت خود را در متغیر `*_ALLOWED_CHATS` قرار دهید (چند شناسه با کاما):

```bash
python deploy/cloudflare/deploy_setup.py \
  --soroush-allowed-chats '123456789' \
  --rubika-allowed-chats 'c0a8...' \
  --bale-allowed-chats '123456789'
```

نام متغیرها: `BALE_ALLOWED_CHATS`، `SPLUS_ALLOWED_CHATS`، `RUBIKA_ALLOWED_CHATS`.

شناسهٔ چت را می‌توانید از پیام‌های لاگ ربات یا یک ابزار سادهٔ `getUpdates` ببینید؛ یا موقتاً ربات را بدون محدودیت راه بیندازید و پس از دریافت شناسهٔ چت خود، آن را تنظیم کنید. در روبیکا `chat_id` رشته‌ای است.

### معادل دستی (در صورت نیاز)

اگر نمی‌خواهید از `deploy_setup.py` استفاده کنید، می‌توانید Worker را با `wrangler` یا REST API آپلود کنید و این bindingها را تنظیم کنید:

| نام | نوع | توضیح |
|---|---|---|
| `BOT_STATE` | KV namespace | نگهداری رمزنگاری‌شدهٔ وضعیت گفتگوها و توکن‌های VPS برای همهٔ پیام‌رسان‌ها (`xray-panel-bot-state`) |
| `BOT_STATE_KEY` | Secret | کلید مشترک رمزنگاری (حداقل ۳۲ کاراکتر تصادفی)؛ اگر نبود، Worker از `*_WEBHOOK_SECRET` یا توکن ربات مشتق می‌کند |
| `BALE_STATE` | KV namespace (قدیمی) | فقط برای سازگاری با نصب‌های قبلی؛ در صورت نبود `BOT_STATE` استفاده می‌شود |
| `BALE_BOT_TOKEN` | Secret | توکن ربات بله |
| `BALE_WEBHOOK_SECRET` | Secret | رشتهٔ تصادفی طولانی (مثلاً ۴۸ کاراکتر هگز) در مسیر وب‌هوک بله |
| `BALE_SETUP_ORIGIN` | Plain text | آدرس کامل Worker، مثل `https://xray-panel-setup.parsatech0-panel.workers.dev` |
| `BALE_TRANSPORT` | Plain text | `webhook` یا `polling` |
| `BALE_ALLOWED_CHATS` | Plain text (اختیاری) | شناسه‌های چت مجاز بله، جداشده با کاما |
| `SPLUS_BOT_TOKEN` | Secret | توکن ربات سروش+ از `splus.ir/botfather` |
| `SPLUS_WEBHOOK_SECRET` | Secret | رشتهٔ تصادفی طولانی در مسیر وب‌هوک سروش+ |
| `SPLUS_SETUP_ORIGIN` | Plain text | آدرس کامل Worker |
| `SPLUS_TRANSPORT` | Plain text | `webhook` یا `polling` |
| `SPLUS_ALLOWED_CHATS` | Plain text (اختیاری) | شناسه‌های چت مجاز سروش+، جداشده با کاما |
| `RUBIKA_BOT_TOKEN` | Secret | توکن ربات روبیکا از `rubika.ir/botfather` |
| `RUBIKA_WEBHOOK_SECRET` | Secret | رشتهٔ تصادفی طولانی در مسیر وب‌هوک روبیکا |
| `RUBIKA_SETUP_ORIGIN` | Plain text | آدرس کامل Worker |
| `RUBIKA_TRANSPORT` | Plain text | `webhook` یا `polling` |
| `RUBIKA_ALLOWED_CHATS` | Plain text (اختیاری) | شناسه‌های چت مجاز روبیکا، جداشده با کاما |
| `BALE_STATE_KEY` / `SPLUS_STATE_KEY` / `RUBIKA_STATE_KEY` | Secret (قدیمی/اختیاری) | کلید جدا برای رمزنگاری؛ ترتیب اولویت: `BOT_STATE_KEY`، سپس `*_STATE_KEY`، سپس `*_WEBHOOK_SECRET`، سپس توکن |

ثبت وب‌هوک بله یا سروش+ (آدرس کامل شامل secret است؛ آن را جایی عمومی نگذارید):

```bash
# بله
curl -sS -X POST "https://tapi.bale.ai/bot<BALE_BOT_TOKEN>/setWebhook" \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://<setup-worker>/bale/webhook/<BALE_WEBHOOK_SECRET>"}'

# سروش+
curl -sS -X POST "https://api.splus.ir/bot<SPLUS_BOT_TOKEN>/setWebhook" \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://<setup-worker>/soroush/webhook/<SPLUS_WEBHOOK_SECRET>"}'
```

ثبت Endpoint وب‌هوک روبیکا:

```bash
curl -sS -X POST "https://botapi.rubika.ir/v3/<RUBIKA_BOT_TOKEN>/updateBotEndpoints" \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://<setup-worker>/rubika/webhook/<RUBIKA_WEBHOOK_SECRET>","type":"ReceiveUpdate"}'
```

بررسی وضعیت وب‌هوک بله/سروش+:

```bash
curl -sS "https://api.splus.ir/bot<SPLUS_BOT_TOKEN>/getWebhookInfo"
```

---

## ۳. راه‌اندازی از پیام‌رسان — مسیر Cloudflare Workers

در چت خصوصی با ربات (در هر سه پیام‌رسان یکسان است):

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

## ۴. راه‌اندازی از پیام‌رسان — مسیر VPS

در چت خصوصی با ربات:

1. `/vps` را بفرستید.
2. دامنهٔ پنل را بفرستید؛ مثلاً `panel.example.com` (بدون `https://` و بدون مسیر).
3. رمز عبور مدیر پنل (نام کاربری `admin`) را بفرستید (حداقل ۸ کاراکتر انگلیسی/عدد/نماد و بدون فاصله) یا `/random`.

ربات یک دستور آمادهٔ یک‌خطی می‌فرستد:

```bash
curl -fsSL https://<setup-worker>/bale/bootstrap.sh | sudo bash -s -- \
  --setup-url https://<setup-worker> --token <توکن-یک‌بارمصرف>
```

> مسیر `/bale/bootstrap.sh` در دستور، مسیر مشترک سازگار با نسخه‌های قبلی است و برای هر سه پیام‌رسان کار می‌کند. مسیرهای `/soroush/bootstrap.sh` و `/rubika/bootstrap.sh` هم همین اسکریپت را برمی‌گردانند و `/bale/vps-config/<token>` تنظیمات را از فضای KV مشترک می‌خواند.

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

رمز عبور مدیر در دستور نصب یا فایل‌های سرور نوشته نمی‌شود و توسط اسکریپت چاپ نمی‌شود؛ فقط از طریق متغیر محیطی به seeder پاس داده می‌شود. با این حال خود رمز در پیام چت خصوصی پیام‌رسان با شما ارسال می‌شود.

پس از نصب:

- آدرس ورود: `https://<domain>/login`
- نام کاربری: `admin`
- رمز: همان رمزی که در چت خصوصی فرستادید
- پنل را باز کنید؛ در صفحهٔ کلاینت، لینک/لینک اشتراک `parsa` را ببینید (آدرس عمومی روی ۴۴۳ و TLS advertise می‌شود).
- تمدید خودکار گواهی: بستهٔ certbot تایمر تمدید نصب می‌کند؛ برای بررسی: `certbot renew --dry-run`

### نکته‌ها و رفع اشکال VPS

| مشکل | بررسی |
|---|---|
| `Could not fetch setup configuration` | توکن منقضی یا مصرف شده است؛ دوباره `/vps` را در ربات بزنید |
| خطای دریافت گواهی Let's Encrypt | رکورد A دامنه به IP سرور اشاره کند و پورت 80 از اینترنت باز باشد |
| `nginx -t` یا پورت اشغال | سرویس/سایت دیگری روی 80/443 یا دامنهٔ یکسان نباشد |
| Xray یا پنل بالا نیامد | `systemctl status xray`, `systemctl status xray-panel`, `journalctl -u xray-panel -n 100` |
| تغییرات پنل روی Xray اعمال نمی‌شود | دکمهٔ ری‌استارت Xray در داشبورد باید با قانون sudoers کار کند؛ وجود `/etc/sudoers.d/xray-panel-xray` و `XRAY_SYSTEMCTL_SUDO=1` در `.env` را بررسی کنید |
| دانلود سورس از GitHub ناموفق | دسترسی خروجی VPS یا مسیر `/bale/repo.tar.gz` روی Worker را بررسی کنید |

---

## ۵. عیب‌یابی اتصال ربات‌ها

| نشانه | بررسی |
|---|---|
| ربات جواب نمی‌دهد | `/health` را باز کنید؛ مقدار `"bale"`، `"soroush"` یا `"rubika"` باید برای ربات فعال `true` باشد. |
| وب‌هوک ثبت نشده | اجرای `deploy_setup.py` را ببینید؛ خطای ثبت وب‌هوک را نمایش می‌دهد. یا به حالت Polling سوئیچ کنید: `--soroush-transport polling` / `--rubika-transport polling` / `--bale-transport polling`. |
| وب‌هوک `403` می‌دهد | مسیر وب‌هوک شامل secret اشتباه است یا bindingهای Worker با secret فعلی به‌روز نشده‌اند؛ `deploy_setup.py` را دوباره اجرا کنید. |
| `Soroush+ API error ... 401` | توکن سروش+ نامعتبر یا باطل شده است؛ از `splus.ir/botfather` توکن جدید بگیرید و دوباره `deploy_setup.py` را اجرا کنید. |
| `Rubika API error ... INVALID_INPUT` | توکن روبیکا یا `chat_id` نامعتبر است. توکن را از `rubika.ir/botfather` بررسی کنید. |
| ربات در گروه/کانال جواب نمی‌دهد | طبیعی است: ربات‌های راه‌انداز فقط در چت خصوصی کار می‌کنند (در روبیکا نوع چت با `getChat` بررسی می‌شود و باید `User` باشد). |
| ربات بله ساخته نمی‌شود | BotFather بله ممکن است تأیید سطح توسعه‌دهنده (کد ملی/پیامک) بخواهد؛ در این صورت از سروش+ یا روبیکا استفاده کنید. |
| دستور VPS در مرحلهٔ گواهی خطا می‌دهد | رکورد A دامنه به IP سرور اشاره کند و پورت ۸۰ باز باشد؛ توکن‌ها یک‌بارمصرف و یک‌ساعته هستند. |

---

## ۶. امنیت و حریم خصوصی

- **فقط چت خصوصی:** پیام‌های گروه/کانال نادیده گرفته می‌شوند. برای بله و سروش+ فیلد `chat.type` باید `private` باشد؛ برای روبیکا نوع چت با فراخوانی `getChat` بررسی می‌شود و فقط `chat_type = "User"` پذیرفته می‌شود (نتیجهٔ بررسی با سقف ۵۱۲ ورودی در حافظهٔ همان isolate کش می‌شود).
- **حذف پیام‌های حساس:** پیام توکن Cloudflare و رمز عبور و همچنین توکن‌های نامعتبر (که ممکن است بخشی از توکن واقعی باشند) با `deleteMessage` حذف می‌شوند؛ این کار «بهترین تلاش» است و به اجازهٔ API هر پیام‌رسان بستگی دارد (بله حذف پیام‌های ورودی در چت خصوصی را تا ۴۸ ساعت پشتیبانی می‌کند).
- **وضعیت رمزنگاری‌شده:** وضعیت گفتگو با AES-GCM و کلیدی که از `BOT_STATE_KEY` (یا در نبود آن از `*_STATE_KEY` / `*_WEBHOOK_SECRET` / توکن ربات) مشتق می‌شود، در `BOT_STATE` ذخیره می‌شود. TTL وضعیت گفتگو ۳۰ دقیقه و TTL تنظیمات VPS ۱ ساعت است. توکن VPS پس از اولین خواندن معتبر حذف می‌شود.
- **عدم ذخیرهٔ دائمی:** پس از اتمام موفق هر عملیات، وضعیت گفتگو از KV حذف می‌شود.
- **وب‌هوک:** مسیر وب‌هوک شامل یک secret تصادفی ۴۸ کاراکتری است و مقایسه به‌صورت زمان‌ثابت انجام می‌شود. برای بله/سروش+ هدرهای `X-Bale-Api-Secret-Token` / `X-Soroush-Api-Secret-Token` / `X-Telegram-Bot-Api-Secret-Token` هم پذیرفته می‌شوند. پاسخ به درخواست‌های نامعتبر 403 است. برای روبیکا امنیت مسیر به secret غیرقابل‌حدس در URL وابسته است.
- **محدودسازی مصرف:** با `BALE_ALLOWED_CHATS`، `SPLUS_ALLOWED_CHATS` و `RUBIKA_ALLOWED_CHATS` می‌توانید فقط چت‌های خودتان را مجاز کنید.
- **توکن‌ها در گیت نیستند:** `*_BOT_TOKEN`، `*_WEBHOOK_SECRET`، `BOT_STATE_KEY` و توکن Cloudflare فقط در `.env.cloudflare` (گیت‌ایگنور) و Secretهای Cloudflare نگهداری می‌شوند. خروجی `deploy_setup.py` این مقادیر را چاپ نمی‌کند و خطاهای API هم توکن را بازتاب نمی‌دهند.
- **سهمیهٔ KV:** هر گفتگو/مرحله یک نوشتن در `BOT_STATE` دارد؛ اگر سهمیهٔ روزانهٔ KV حساب تمام شود، ربات پیام خطا می‌دهد. برای ربات راه‌انداز از KV کم‌مصرف استفاده می‌شود، اما حساب‌های پرمصرف ممکن است به سهمیه بخورند.

---

## ۷. تست و توسعه

تست‌های خودکار ربات‌ها (بدون اتصال واقعی به Cloudflare یا پیام‌رسان‌ها؛ با fetch و KV شبیه‌سازی‌شده):

```bash
node tests_bale_worker.mjs
```

این تست‌ها هر سه پیام‌رسان را پوشش می‌دهند: health، secret وب‌هوک، محدودیت چت خصوصی (از جمله `getChat` روبیکا)، جریان Cloudflare، حذف پیام حساس، رمزنگاری وضعیت، توکن یک‌بارمصرف VPS، رویداد `StartedBot` روبیکا، Polling زمان‌بندی‌شده با offset (`offset` و `next_offset_id`) و نادیده گرفتن Polling در حالت وب‌هوک.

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

- `deploy/cloudflare/setup-worker.js` — Worker سایت راه‌انداز + ربات‌های بله/سروش+/روبیکا
- `deploy/cloudflare/deploy_setup.py` — استقرار Worker، تنظیم Secretها، ثبت وب‌هوک/Polling و منوی دستورها
- `deploy/bootstrap.sh` — نصب‌کنندهٔ خودکار VPS (مشترک بین همهٔ ربات‌ها)
- `deploy/render/seed.py` — seed مشترک کانتینر/VPS (مدیر، اینباند، کلاینت، تنظیمات، config)
- `app/config.py` / `app/share_links.py` — پشتیبانی `PUBLIC_TLS`/`PUBLIC_PORT` و `XRAY_SYSTEMCTL_SUDO`
- `tests_bale_worker.mjs` — تست‌های شبیه‌سازی‌شدهٔ ربات‌های راه‌انداز
