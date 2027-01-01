<div dir="rtl" align="center">

# پنل Xray

**یک پنل مدیریت خودمیزبان برای Xray-core — به‌همراه نسخهٔ بومی Cloudflare Workers و رلهٔ لبه.**

مدیریت اینباندها، کاربران، اشتراک‌ها و لینک‌های آی‌پی تمیز در یک رابط کاربری تیره، راست‌به‌چپ و فارسی‌محور.

[![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![SQLite](https://img.shields.io/badge/SQLite-3-003B57?logo=sqlite&logoColor=white)](https://sqlite.org/)
[![Tests](https://img.shields.io/badge/tests-7%20suites%20passing-2dd4bf)](#آزمون-و-راستی‌آزمایی)

[فارسی](README.fa.md) · **English** ([README.md](README.md))

</div>

---

> **آی‌پی تمیزی می‌خواهید که روی شبکهٔ خودتان کار کند؟** ابزار همراه **[IP Scanner](https://github.com/Parsatech0/ip-scanner/releases/latest)** را دانلود کنید — متن‌باز برای ویندوز · لینوکس · مک · اندروید — از همان اتصال خودتان اسکن بگیرید و نتیجه را داخل پنل بچسبانید. بخش [پیدا کردن آی‌پی تمیز با IP Scanner](#ip-scanner).

> **با ترمینال راحت نیستید؟** پرامت آمادهٔ **[AI_SETUP_PROMPT.md](AI_SETUP_PROMPT.md)** را کپی کنید، توکن API کلادفلر خودتان را داخلش بگذارید و به دستیار هوش مصنوعی بدهید تا پنل را برایتان مستقر کند و آدرس ورود را به شما بدهد. بخش [راه‌اندازی سریع B](#راه‌اندازی-سریع-b--پنل-روی-cloudflare-workers-بدون-سرور).

> **با ترمینال هم کاری ندارید؟** از **[سایت راه‌انداز میزبانی‌شده](https://xray-panel-setup.parsatech0-panel.workers.dev)** استفاده کنید — توکن API کلادفلر (یا ایمیل حساب + Global API Key) را وارد کنید تا پنل Workers، فضای KV، رمزها و در صورت انتخاب، اولین کانفیگ VLESS را در حساب خودتان بسازد. اطلاعات ورود فقط به API کلادفلر فرستاده می‌شود و ذخیره یا لاگ نمی‌شود. بخش [راه‌اندازی سریع B](#راه‌اندازی-سریع-b--پنل-روی-cloudflare-workers-بدون-سرور).
>
> **در اینترنت ملی هستید و به سایت‌های خارجی دسترسی ندارید؟** همان Worker راه‌انداز **[ربات‌های راه‌اندازی پیام‌رسان‌های ایرانی — بله، سروش+ و روبیکا](docs/bale-bot.md)** را هم دارد — پنل Workers را با `/cloudflare` یا پنل پایتونی VPS را با `/vps` از داخل این پیام‌رسان‌ها مستقر کنید.

---

## فهرست مطالب

1. [این پروژه چیست](#این-پروژه-چیست)
2. [قابلیت‌ها](#قابلیت‌ها)
3. [معماری](#معماری)
4. [پنل قدم‌به‌قدم ساخته شد — مرور فازها](#پنل-قدم‌به‌قدم-ساخته-شد--مرور-فازها)
5. [راه‌اندازی سریع A — پنل پایتونی روی VPS](#راه‌اندازی-سریع-a--پنل-پایتونی-روی-vps)
6. [راه‌اندازی سریع B — پنل روی Cloudflare Workers (بدون سرور)](#راه‌اندازی-سریع-b--پنل-روی-cloudflare-workers-بدون-سرور)
7. [راه‌اندازی سریع C — پروکسی لبه جلوی تونل](#راه‌اندازی-سریع-c--پروکسی-لبه-جلوی-تونل)
8. [اشتراک‌ها و لینک‌های آی‌پی تمیز](#اشتراک‌ها-و-لینک‌های-آی‌پی-تمیز)
9. [محدودیت کاربران و انقضا (پنل ورکر)](#client-limits)
10. [پیدا کردن آی‌پی تمیز با IP Scanner](#ip-scanner)
11. [اتصال با کلاینت واقعی Xray](#اتصال-با-کلاینت-واقعی-xray)
12. [آزمون و راستی‌آزمایی](#آزمون-و-راستی‌آزمایی)
13. [ساختار پروژه](#ساختار-پروژه)
14. [نکات امنیتی](#نکات-امنیتی)
15. [عیب‌یابی](#عیب‌یابی)
16. [فهرست مستندات](#فهرست-مستندات)

---

## این پروژه چیست

**پنل Xray** یک مکان واحد برای مدیریت سرور Xray-core است:

- **اینباندها** (VLESS، VMess، Trojan، Shadowsocks · TCP/WebSocket/gRPC · none/TLS/Reality)
- **کاربران و محدودیت‌ها** در هر دو پنل: UUID، **تاریخ انقضا (تعداد روز یا تاریخ دقیق)**، **سهمیهٔ ترافیک (GB)**، فعال/غیرفعال، تمدید سریع +۱/+۷/+۳۰ روز، صفر کردن مصرف و غیرفعال‌سازی خودکار
- **اشتراک‌ها** (`/sub/<token>`) که v2rayNG، Nekoray، Streisand و هر کلاینت Xray می‌توانند import کنند
- **لینک‌های آی‌پی تمیز** — هر کاربر لینک‌های جایگزین برای صدها آی‌پی لبهٔ Cloudflare می‌گیرد؛ فقط آدرسِ اتصال عوض می‌شود و TLS SNI و WebSocket Host روی دامنهٔ عمومی می‌ماند؛ با ابزار همراه [IP Scanner](https://github.com/Parsatech0/ip-scanner) آی‌پی‌های تمیز تازه را از شبکهٔ خودتان پیدا کنید و در پنل بچسبانید
- **حسابداری ترافیک** از Xray gRPC Stats API
- **کنترل سرویس Xray با یک کلیک** (شروع / ری‌استارت / توقف از طریق systemd)
- **نسخهٔ دوقلوی Cloudflare Workers** (`worker-panel.js`) که کاملاً روی لبهٔ Cloudflare اجرا می‌شود، به VPS نیاز ندارد و یا به سرور Xray رله می‌کند یا خودش پروتکل VLESS را مدیریت می‌کند

پروژه در دو نسخه ارائه می‌شود که مدل داده و زبان رابط کاربری مشترکی دارند:

| | پنل پایتونی (`app/`) | پنل ورکر (`worker-panel.js`) |
|---|---|---|
| محیط اجرا | FastAPI + SQLite روی VPS لینوکسی | Cloudflare Workers + KV |
| مناسب برای | کنترل کامل: تولید config.json، آمار، systemd، ربات تلگرام | راه‌اندازی بدون سرور، ورود مقاوم از لبهٔ Cloudflare |
| پروتکل‌ها | VLESS، VMess، Trojan، Shadowsocks | VLESS، VMess، Trojan روی WebSocket + TLS |
| حالت اتصال | مستقیم Xray را پیکربندی می‌کند | رله به Xray مبدأ **یا** VLESS لبه (خود ورکر VLESS را اجرا می‌کند) |
| محدودیت کاربر | انقضا، سهمیهٔ ترافیک، محدودیت IP و غیرفعال‌سازی خودکار با gRPC stats + پویش پس‌زمینه | انقضا (روز/تاریخ)، سهمیهٔ ترافیک (GB با شمارش هر کاربر)، فعال/غیرفعال، تمدید سریع و صفر کردن مصرف — اعمال زنده در حالت VLESS لبه |
| امکانات اشتراک | `/sub/<token>`، `/sub/<token>/view`، گرید آی‌پی تمیز در صفحهٔ کاربر | `/sub/<token>`، `/view`، `/ips`، `/ips?format=json` |

برندینگ: نشان پنل در هدر کنار **Xray Panel** و در فوتر `Parsatech0` به‌همراه لوگوی پروژه.

---

## قابلیت‌ها

**پنل و دسترسی**
- ورود با رمز عبور، کوکی نشست امضاشده و `HttpOnly` و توکن CSRF مخصوص هر نشست
- صفحهٔ تنظیمات: دامنهٔ عمومی لینک‌ها، آدرس پایهٔ اشتراک، چت تلگرام و یادداشت پنل
- صفحهٔ تغییر رمز عبور با اعتبارسنجی
- صفحه‌های خطای فارسی، مدیریت `404`/`403` و هدرهای امنیتی `nosniff` / `frame-deny` / `same-origin`

**اینباندها و کاربران**
- مدیریت کامل اینباند با اعتبارسنجی پورت، مسیر و فیلدهای Reality/TLS/Shadowsocks
- مدیریت کامل کاربر با UUID خودکار، محدودیت حجم (GB)، تاریخ انقضا، محدودیت IP، فعال/غیرفعال و بازنشانی شمارنده
- داشبورد ورکر: **انقضا و سهمیهٔ اختصاصی هر کاربر** — تعیین N روز، تاریخ دقیق UTC، سقف حجم به گیگابایت (اعشار مجاز، تا ۱۰۰ ترابایت)، **تمدید سریع +۱ / +۷ / +۳۰ روز**، فعال/غیرفعال و صفر کردن مصرف؛ نشان‌های وضعیت زنده (**فعال / غیرفعال / منقضی / اتمام حجم**) و نوار مصرف
- لینک‌های اشتراک `vless://`، `vmess://`، `trojan://`، `ss://` همراه با QR کد SVG درون‌خطی
- صفحهٔ جزئیات کاربر شامل QR، آدرس اشتراک، نوار مصرف، گرید آی‌پی تمیز و عملیات

**ترافیک و خودکارسازی**
- کلاینت Xray gRPC Stats API (روی HTTP/2 با protobuf دست‌نویس، بدون stub تولیدشده)
- غیرفعال‌سازی خودکار بر اساس اتمام ترافیک، انقضا (روز انقضا هنوز کار می‌کند) یا تغییر دستی
- پویش پس‌زمینهٔ اختیاری با `MONITOR_INTERVAL_SECONDS`
- پشتیبان‌گیری / بازیابی با JSON (اینباندها + کاربران، بدون رمز مدیر)
- ربات تلگرام اختیاری (`/status`، `/traffic`، `/expired`، `/help`) با ثبت مالک چت

**آی‌پی‌های تمیز و IP Scanner**
- فهرست قابل مدیریت (IPv4 و IPv6، اعتبارسنجی‌شده) — **۴۲۳** آی‌پی پیش‌فرض در پنل ورکر و **۴۳۲** آی‌پی پیش‌فرض در پنل پایتونی (سقف 512)
- یکپارچگی با **[IP Scanner](https://github.com/Parsatech0/ip-scanner)**: لینک/دکمهٔ دانلود مستقیم در پنل و مستندات؛ چسباندن خروجی `TXT` در داشبورد ورکر برای جایگزینی فهرست آی‌پی تمیز (ذخیره در KV، تا ۵۱۲ مورد، با پورت اختصاصی هر آی‌پی)
- قابل ویرایش در زمان اجرا: داشبورد ورکر → کارت **آی‌پی‌های تمیز** (ذخیره / بازگشت به پیش‌فرض، محافظت‌شده با CSRF)؛ پنل پایتونی → صفحهٔ `/ips`
- گرید «اتصال از طریق آی‌پی» برای هر کاربر؛ کپی لینک آمادهٔ هر IP بدون ترک صفحه
- `GET /ips/ping` برای اندازه‌گیری تأخیر TCP و رتبه‌بندی آی‌پی‌ها (پنل پایتونی)
- پنل ورکر: `/sub/<token>/ips` (خطوط سادهٔ `ip:port`)، `/sub/<token>/ips?format=json` (شامل `source` و `port` هر آی‌پی) و گرید قابل مشاهده در `/sub/<token>/view`
- در همهٔ لینک‌ها `sni` و `host` روی دامنهٔ عمومی می‌ماند تا ورکر همان اینباند را مسیریابی کند

**پنل بومی Workers (`worker-panel.js`)**
- یک ماژول ES واحد و بدون وابستگی (فقط `cloudflare:sockets`)؛ وضعیت در یک سند KV
- نشست امضاشده با HMAC، مقایسهٔ امن رمز عبور و CSRF روی همهٔ POSTها
- حالت رله: ارسال WebSocket به سرور Xray مبدأ (`host:port`)
- حالت لبه: برای VLESS، خود ورکر دست‌دهی VLESS را انجام می‌دهد و اتصال TCP را با `cloudflare:sockets` باز می‌کند — بدون نیاز به سرور مبدأ
- محدودیت کاربر در حالت لبه: UUID ناشناس، غیرفعال، منقضی یا دارای حجم تمام‌شده همان موقع دست‌دهی رد می‌شود؛ بایت‌های آپلود و دانلود در حافظه جمع و در کلید KV جداگانهٔ `usage:<id>` (دسته‌ای، حدوداً هر ۳ دقیقه و هنگام بستن اتصال، بدون بازنویسی `state`) ذخیره می‌شوند و با رسیدن به سقف حجم، یا انقضا/غیرفعال شدن کاربر، اتصال زندهٔ او قطع می‌شود
- سازگار با پلن رایگان: `state` حدوداً ۱۵ ثانیه در حافظهٔ هر isolate کش می‌شود و کلیدهای مصرف فقط یک بار در هر isolate خوانده می‌شوند؛ بنابراین ترافیک عادی کسر بسیار کوچکی از خواندن/نوشتن KV یک طراحی «به‌ازای هر درخواست» را مصرف می‌کند. اگر سهمیهٔ روزانهٔ رایگان KV کلادفلر تمام شود، ورکر به‌جای خطای `1101` کلادفلر یک صفحهٔ واضح `503` همراه زمان ریست نشان می‌دهد
- اشتراک کاربر غیرفعال، منقضی یا دارای اتمام حجم روی `/sub/<token>`، `/view`، `/ips` و `/ips?format=json` پاسخ `403` می‌دهد (در JSON فیلد `reason` برابر `disabled` / `expired` / `quota` است)
- دارایی‌های برند از خود ورکر: `/logo.png`، `/favicon.png`، `/icon.svg`
- مسیر `/health` با خروجی JSON برای پایش (شامل `activeClients`)
- راه‌اندازی بدون ترمینال: فایل [AI_SETUP_PROMPT.md](AI_SETUP_PROMPT.md) یک پرامت آماده برای غیربرنامه‌نویس‌ها دارد تا همراه توکن API کلادفلر به دستیار هوش مصنوعی بدهند
- سایت راه‌انداز وب میزبانی‌شده ([xray-panel-setup.parsatech0-panel.workers.dev](https://xray-panel-setup.parsatech0-panel.workers.dev)): ساخت پنل از داخل مرورگر با API Token یا ایمیل + Global API Key، بدون نیاز به ترمینال، پایتون یا Wrangler
- ربات‌های راه‌اندازی پیام‌رسان‌های ایرانی ([docs/bale-bot.md](docs/bale-bot.md)): استقرار پنل Workers یا نصب پنل پایتونی VPS (Xray + nginx + HTTPS + اولین کانفیگ VLESS/WS) از داخل بله، سروش+ یا روبیکا با `/cloudflare` و `/vps`، برای کاربرانی که به سایت‌های خارجی دسترسی ندارند

**طراحی و انیمیشن**
- گلَسمورفیسم سبز-تیره، رابط راست‌به‌چپ فارسی، فونت وزیرمتن خودمیزبان (بدون وابستگی به CDN فیلترشده)
- پس‌زمینهٔ Aurora / Mesh / Grain، نورافکن نشانگر ماوس، ظاهر شدن هنگام اسکرول
- درخشش دکمه‌ها، هالهٔ کارت‌ها، شیمر نوار پیشرفت، اعلان‌های Toast و شمارندهٔ صعودی
- پنج تم رنگی ذخیره‌شده در `localStorage`
- توقف کامل انیمیشن‌ها با `prefers-reduced-motion`
- نشان برند در هدر و `Parsatech0` + لوگو در فوتر

---

## معماری

### حالت A — پنل پایتونی روی VPS + رلهٔ ورکر

```text
                         ┌─────────────── VPS (Ubuntu) ───────────────┐
  v2rayNG / Nekoray /    │                                            │
  Xray client            │   FastAPI panel (127.0.0.1:8080)           │
      │                  │     │                                      │
      │ wss://domain:443 │     ├─ SQLite (inbounds, clients, stats)   │
      │ (or clean IP)    │     ├─ generates /usr/local/etc/xray/config.json
      ▼                  │     └─ systemctl start/restart/stop xray   │
  Cloudflare edge ───────┼──► Xray-core (VLESS/VMess/Trojan · WS+TLS) │
      │                  │        ▲                                   │
      │  Worker relay    │        │ wss://origin:443                  │
      └─ worker.js ──────┼────────┘                                   │
      (optional)         └────────────────────────────────────────────┘
                         nginx / TLS  ·  GitHub Actions auto-deploy
```

- ابر نارنجی Cloudflare فقط HTTP/WebSocket را عبور می‌دهد. اینباندهای **WS + TLS** از آن کار می‌کنند؛ Reality، Trojan-TCP، Shadowsocks و TCP خام باید DNS-only (ابر خاکستری) باشند — [`docs/cloudflare-inbounds.md`](docs/cloudflare-inbounds.md).
- `worker.js` سرور مبدأ را پشت یک دامنهٔ `*.workers.dev` (یا دامنهٔ اختصاصی) پنهان می‌کند. کلاینت به ورکر وصل می‌شود و ورکر WebSocket را به Xray رله می‌کند.

### حالت B — پنل بومی Workers (`worker-panel.js`)

```text
  Browser ──HTTPS──►  worker-panel.js  (Cloudflare Workers + KV `PANEL`)
                         │
  Xray client ──wss──►  │  /ws (inbound path)
                         ├─ relay mode (inbound.remote = host:port) ──► origin Xray (WS + TLS)
                         └─ edge mode  (inbound.remote empty, VLESS) ──► destination
                                Worker performs the VLESS handshake itself
                                and opens TCP sockets via `cloudflare:sockets`

  Same hostname also serves:
    /login, /          panel UI          /sub/<token>        base64 subscription
    /health            JSON health       /sub/<token>/view   human-readable page + IP grid
    /logo.png …        brand assets      /sub/<token>/ips    plain `ip:443` list
```

دامنهٔ عمومی همیشه روی Cloudflare است؛ بنابراین همهٔ آی‌پی‌های تمیز فهرست به همان لبهٔ Anycast و همان ورکر می‌رسند — نیازی به رکورد DNS جدا برای هر IP نیست.

---

## پنل قدم‌به‌قدم ساخته شد — مرور فازها

پروژه در ده فاز شکل گرفت. هر فاز به‌تنهایی آزمون‌پذیر است و مجموعه‌آزمون‌های فازهای قبل سبز مانده‌اند.

| فاز | هدف | آنچه پیاده‌سازی شد | فایل‌های کلیدی |
|---|---|---|---|
| **۱** | پایهٔ احراز هویت | ساخت اپ FastAPI، SQLAlchemy + SQLite، مدل `Admin`، هش bcrypt، ورود با نشست/JWT، چرخش توکن CSRF، اسکلت ورود و داشبورد | `app/main.py`، `app/security.py`، `app/routers/auth.py`، `tests_smoke.py` |
| **۲** | اینباندها و تولید کانفیگ | CRUD برای VLESS/VMess/Trojan/Shadowsocks؛ TCP/WebSocket/gRPC؛ none/TLS/Reality؛ قوانین اعتبارسنجی؛ تولید `config.json`، بررسی با `xray run -test` و اعمال اتمیک با نسخهٔ `.bak` | `app/validators.py`، `app/xray_gen.py`، `app/routers/inbounds.py`، `tests_phase2.py` |
| **۳** | کاربران و لینک‌های اشتراک | کاربر داخل اینباند (UUID/رمز)، محدودیت ترافیک، انقضا، محدودیت IP، لینک و QR کد SVG درون‌خطی برای هر کاربر، ایمیل یکتا در هر اینباند | `app/share_links.py`، `app/crud.py`، `app/routers/clients.py`، `tests_phase3.py` |
| **۴** | ترافیک و غیرفعال‌سازی خودکار | تزریق ورودی آمار `dokodemo-door` در `config.json`، کلاینت gRPC روی h2 با protobuf دست‌نویس، پویش مانیتور، غیرفعال‌سازی بر اساس ترافیک و انقضا، حلقهٔ پس‌زمینه | `app/xray_stats.py`، `app/monitor.py`، `tests_phase4.py` |
| **۵** | داشبورد و کنترل Xray | کارت‌های زندهٔ CPU/RAM/دیسک/Swap (psutil)، آمار ترافیک، وضعیت systemd و دکمه‌های شروع/ری‌استارت/توقف از طریق مسیر لیست‌سفید | `app/system_stats.py`، `app/xray_control.py`، `app/routers/admin.py`، `tests_phase5.py` |
| **۶** | اشتراک، پشتیبان، ربات، نصب‌کننده | توکن تنبل `/sub/<token>` (لینک base64)، `/sub/<token>/view`، پشتیبان و بازیابی JSON، ربات تلگرام با کتابخانهٔ استاندارد و ثبت مالک چت، `deploy/install.sh` (ونو، `SECRET_KEY` تصادفی، یونیت systemd) | `app/routers/subscription.py`، `app/routers/backup.py`، `app/telegram_bot.py`، `deploy/install.sh`، `tests_phase6.py` |
| **۷** | پشتیبانی استقرار | قالب nginx، فلگ‌های TLS در uvicorn، راهنمای ابر نارنجی/خاکستری Cloudflare، راهنمای گام‌به‌گام نصب، دیپلوی خودکار GitHub Actions با push، سخت‌سازی `.gitignore` | `deploy/nginx/`، `docs/setup-guide.md`، `docs/cloudflare-inbounds.md`، `.github/workflows/deploy.yml` |
| **۸** | تکمیل پنل و رلهٔ ورکر | صفحهٔ تنظیمات (`public_base_url`، `public_host`، چت تلگرام، یادداشت)، صفحهٔ تغییر رمز، صفحهٔ کامل جزئیات کاربر، آدرس‌های عمومی سازگار با پروکسی، تم تیرهٔ گلَسمورف، رلهٔ WebSocket `worker.js` + راهنمای فارسی | `app/routers/settings.py`، `app/panel_settings.py`، `app/public_urls.py`، `worker.js`، `wrangler.toml` |
| **۹** | آی‌پی تمیز و طراحی حرکتی | صفحهٔ `/ips` (افزودن/حذف/بازگردانی، تست پینگ)، لینک جایگزین per-IP در صفحهٔ کاربر (تغییر آدرس، ثابت بودن SNI/Host)، لایهٔ حرکتی و پنج تم، وزیرمتن خودمیزبان، ۴۳۲ آی‌پی پیش‌فرض | `app/clean_ips.py`، `app/routers/ips.py`، `static/css/polish.css`، `static/js/app.js`، `tests_phase9.py` |
| **۱۰** | پنل بومی Workers | پنل مبتنی بر KV (`worker-panel.js`): ورود + CSRF، اینباند، کاربر، اشتراک، `/sub/<token>/ips`، `/sub/<token>/view` با گرید آی‌پی، حالت رله + VLESS لبه، دارایی‌های برند، اسکریپت استقرار REST، تنظیمات `wrangler dev` محلی و پروکسی لبهٔ اختیاری | `worker-panel.js`، `deploy/cloudflare/deploy_panel.py`، `deploy/cloudflare/worker-proxy.js`، `wrangler.panel.toml` |

**تصمیم‌های طراحی در طول مسیر**

- **یک مدل داده، دو محیط اجرا.** پنل پایتونی منبع حقیقت روی VPS است؛ پنل ورکر جایگزین بدون سرور. ساختار لینک‌ها، قالب اشتراک و متن رابط در هر دو هم‌راستا نگه داشته شده.
- **رمزها هرگز در کد نیستند.** از `.env` / `.env.cloudflare` (هر دو در `.gitignore`) و bindingهای `secret_text` کلادفلر خوانده می‌شوند.
- **تغییر کانفیگ امن.** کانفیگ تولیدشده پیش از `os.replace` اتمیک اعتبارسنجی می‌شود و نسخهٔ `.bak` فایل قبلی می‌ماند.
- **آی‌پی تمیز یعنی نوعی لینک، نه سرور دیگر.** فقط آدرس عوض می‌شود؛ `sni` و `host` روی دامنهٔ عمومی می‌ماند تا Cloudflare به همان ورکر برسد.
- **فارسی‌محور، راست‌به‌چپ و خوانا.** وزیرمتن خودمیزبان، گلَسمورف سبز-تیره و انیمیشن با پشتیبانی از کاهش حرکت.

---

## راه‌اندازی سریع A — پنل پایتونی روی VPS

### پیش‌نیازها

- Ubuntu 22.04 یا جدیدتر (یا هر لینوکسی با `python3`، `python3-venv` و `git`)
- یک دامنه روی Cloudflare (برای تست محلی اختیاری است)
- Xray-core روی سرور (برای ترافیک واقعی):
  ```bash
  bash -c "$(curl -L https://github.com/XTLS/Xray-install/raw/main/install-release.sh)" @ install
  ```

### ۱. دریافت مخزن

```bash
git clone https://github.com/Parsatech0/xray-panel.git /opt/xray-panel
cd /opt/xray-panel
```

### ۲. اجرای نصب‌کننده (روی VPS، با دسترسی root)

```bash
bash deploy/install.sh
# گزینه‌های اختیاری:
#   --with-telegram
#   --with-ssl /path/to/fullchain.pem /path/to/privkey.pem
```

نصب‌کننده کاربر سیستمی `xraypanel`، محیط مجازی، فایل `.env` با `SECRET_KEY` تصادفی و یونیت `xray-panel.service` را می‌سازد که فقط روی `127.0.0.1:8080` گوش می‌دهد.

### ۳. پیکربندی `.env`

```bash
nano .env
```

حداقل این موارد را تنظیم کنید:

```dotenv
DEFAULT_ADMIN_USERNAME=admin
DEFAULT_ADMIN_PASSWORD=Choose-A-Strong-Password
XRAY_BIN_PATH=/usr/local/bin/xray
XRAY_CONFIG_PATH=/usr/local/etc/xray/config.json
XRAY_SERVICE_NAME=xray
```

سپس سرویس را ری‌استارت کنید:

```bash
systemctl restart xray-panel
```

### ۴. اجرای محلی (توسعه)

```bash
python -m venv venv
# Windows: venv\Scripts\activate
source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # SECRET_KEY و DEFAULT_ADMIN_PASSWORD را ویرایش کنید
python run.py                 # http://127.0.0.1:8080
```

### ۵. قرار دادن HTTPS جلوی پنل

راهنمای [`deploy/nginx/README.md`](deploy/nginx/README.md) را دنبال کنید: کپی قالب vhost، صدور گواهی Let's Encrypt یا Cloudflare Origin، بارگذاری مجدد nginx و بسته نگه داشتن پورت ۸۰۸۰ روی اینترنت.

### ۶. اولین ورود و ساخت اینباند

1. `https://panel.example.com/` را باز کنید و وارد شوید.
2. از نوار کناری → **اینباندها** → **+ اینباند جدید**.

   | فیلد | مقدار پیشنهادی |
   |---|---|
   | پروتکل | `vless` |
   | ترنسپورت | `ws` |
   | امنیت | `tls` |
   | پورت | `443` |
   | مسیر WebSocket | `/ws` |
   | فایل گواهی / کلید | مسیرهای روی سرور (یا TLS را در nginx/Cloudflare خاتمه دهید) |

3. وارد کاربران اینباند شوید → **+ کاربر جدید** → ذخیره. صفحهٔ کاربر لینک اشتراک، QR، آدرس sub و گرید اتصال از طریق آی‌پی تمیز را نشان می‌دهد.
4. در **اینباندها** دکمهٔ **اعمال کانفیگ** را بزنید تا `config.json` تولید، اعتبارسنجی و اعمال شود؛ سپس Xray را از داشبورد یا با `systemctl restart xray` ری‌استارت کنید.

### ۷. اختیاری: استقرار خودکار از GitHub

فایل `.github/workflows/deploy.yml` با هر push به `main` اجرا می‌شود. این Secretها را در مخزن تعریف کنید (Settings → Secrets and variables → Actions):

| نام Secret | مقدار |
|---|---|
| `SSH_HOST` | `panel.example.com` یا IP سرور |
| `SSH_USER` | `root` یا کاربر deploy با دسترسی sudo |
| `SSH_PRIVATE_KEY` | کلید خصوصی کامل همان کاربر |
| `SSH_PORT` | اختیاری، پیش‌فرض `22` |
| `DEPLOY_DIR` | اختیاری، پیش‌فرض `/opt/xray-panel` |

اگر `SSH_USER` برابر `root` نیست، ری‌استارت را بدون رمز مجاز کنید:

```bash
# /etc/sudoers.d/xray-panel-deploy
deploy ALL=(root) NOPASSWD: /usr/bin/systemctl restart xray-panel.service
```

راهنمای کامل: [`docs/setup-guide.md`](docs/setup-guide.md).

---

## راه‌اندازی سریع B — پنل روی Cloudflare Workers (بدون سرور)

`worker-panel.js` یک پنل کامل است که روی Cloudflare Workers اجرا می‌شود. وضعیت در یک فضای نام KV (`PANEL`) ذخیره می‌شود و رمز عبور و کلید امضای کوکی، Secret ورکر هستند.

> **می‌خواهید هوش مصنوعی این کار را برایتان انجام دهد؟** فایل **[AI_SETUP_PROMPT.md](AI_SETUP_PROMPT.md)** را باز کنید، توکن API کلادفلر، نام پنل و رمز عبور خودتان را داخل پرامت بگذارید و آن را به دستیار هوش مصنوعی بدهید. همان مراحل زیر را اجرا می‌کند و آدرس ورود را به شما گزارش می‌دهد.

### گزینهٔ ۰ — سایت راه‌انداز وب (بدون ترمینال)

سریع‌ترین راه برای ساخت پنل جدید، سایت راه‌انداز میزبانی‌شده است:

**https://xray-panel-setup.parsatech0-panel.workers.dev**

1. یک API Token کلادفلر با دسترسی‌های **Account → Workers Scripts: Edit**، **Workers KV Storage: Edit** و **Account Settings: Read** بسازید (یا از ایمیل حساب + Global API Key استفاده کنید).
2. سایت را باز کنید، توکن (یا ایمیل و کلید) را وارد کنید و روی **بررسی اتصال و دریافت حساب‌ها** کلیک کنید.
3. حساب را انتخاب کنید و در صورت تمایل نام Worker، نام فضای KV، زیردامنهٔ `workers.dev` و رمز ورود پنل را تغییر دهید.
4. اگر گزینهٔ **ساخت کانفیگ اولیه** روشن باشد، اولین اینباند `Xray Edge` با پروتکل VLESS و یک کلاینت ساخته می‌شود؛ در غیر این صورت پنل خالی می‌ماند.
5. روی **ساخت پنل** کلیک کنید و منتظر بمانید تا بررسی سلامت پنل تمام شود؛ سپس آدرس پنل، رمز ورود و (در صورت ساخت) لینک اشتراک نمایش داده می‌شود.

این سایت هیچ اطلاعاتی ذخیره، لاگ یا کش نمی‌کند؛ توکن یا کلید فقط از طریق Worker سایت به `api.cloudflare.com` فرستاده می‌شود و در URL قرار نمی‌گیرد. اگر فضای KV یا Worker با همان نام از قبل وجود داشته باشد، دوباره استفاده می‌شود و داده‌های KV پاک نمی‌شوند. در صورت پر بودن سهمیهٔ روزانهٔ نوشتن KV، نصب پنل همچنان انجام می‌شود و سایت فقط هشدار می‌دهد که اینباند و کلاینت را بعداً از داشبورد پنل بسازید.

### گزینهٔ ۰ب — راه‌اندازی از پیام‌رسان‌های ایرانی (بله، سروش+، روبیکا)

اگر در شبکهٔ شما سایت‌های خارجی فیلتر است، می‌توانید هر دو هدف را از داخل **بله**، **سروش+** یا **روبیکا** و از طریق همان Worker راه‌انداز مستقر کنید:

1. یک ربات بسازید و توکنش را بردارید:
   - **سروش+**: [splus.ir/botfather](https://splus.ir/botfather) (نسخهٔ وب: [web.splus.ir](https://web.splus.ir/)؛ توکن شبیه `123456:ABC-DEF...` است).
   - **روبیکا**: [rubika.ir/botfather](https://rubika.ir/botfather) (نسخهٔ وب: [web.rubika.ir](https://web.rubika.ir/)).
   - **بله**: [ble.ir/botfather](https://ble.ir/botfather) (BotFather بله ممکن است تأیید سطح ۲ توسعه‌دهنده بخواهد؛ اگر در دسترس نبود از سروش+ یا روبیکا استفاده کنید).
2. Worker راه‌انداز را مستقر کنید و ربات را ثبت کنید (حالت پیش‌فرض وب‌هوک است؛ توکن‌ها و secretها هرگز چاپ نمی‌شوند):

   ```bash
   # سروش+ (برای بله/روبیکا از RUBIKA_BOT_TOKEN / BALE_BOT_TOKEN استفاده کنید)
   read -rs SPLUS_BOT_TOKEN && export SPLUS_BOT_TOKEN
   python deploy/cloudflare/deploy_setup.py
   ```

   می‌توانید توکن‌ها را مستقیم با `--soroush-token`، `--rubika-token` یا `--bale-token` بدهید و چند ربات را هم‌زمان تنظیم کنید. اگر پیام‌رسان نتواند به وب‌هوک Worker برسد، همان ربات را به Polling زمان‌بندی‌شده منتقل کنید (`--soroush-transport polling`، `--rubika-transport polling` یا `--bale-transport polling`؛ `--transport polling` پیش‌فرض همهٔ ربات‌های بدون فلگ اختصاصی است). برای حذف یک ربات ذخیره‌شده از `--clear <platform>` استفاده کنید. اسکریپت یک فضای KV مشترک `BOT_STATE` و کلید رمزنگاری `BOT_STATE_KEY` نگه می‌دارد و توکن‌ها، secretها و آدرس وب‌هوک را چاپ نمی‌کند.
3. در چت خصوصی با ربات (پیام‌های گروه/کانال نادیده گرفته می‌شوند):
   - `/cloudflare` — توکن → حساب → نام Worker → زیردامنهٔ `workers.dev` → رمز پنل → ساخت یا عدم ساخت اولین کانفیگ VLESS. پنل Workers دقیقاً مثل سایت راه‌انداز وب مستقر می‌شود.
   - `/vps` — دامنه → رمز مدیر. ربات یک دستور نصب یک‌بارمصرف برای VPS اوبونتو/دبیان (کاربر root یا sudo، رکورد A دامنه به IP سرور، پورت‌های ۸۰/۴۴۳ باز) برمی‌گرداند. `deploy/bootstrap.sh` خود Xray، پنل پایتونی، nginx و Let's Encrypt را نصب می‌کند، مدیر `admin` + اینباند `Xray Edge` + کلاینت `parsa` را می‌سازد و HTTPS را بررسی می‌کند.
   - `/status`، `/retry`، `/cancel`، `/help`.

وضعیت گفتگو و توکن‌های نصب VPS به‌صورت رمزنگاری‌شده (AES-GCM) در فضای KV مشترک `BOT_STATE` (نام قدیمی `BALE_STATE` هم پذیرفته می‌شود) و با TTL کوتاه نگهداری می‌شوند (۳۰ دقیقه وضعیت، ۱ ساعت توکن یک‌بارمصرف VPS)؛ پیام‌های حاوی توکن و رمز عبور تا جایی که پیام‌رسان اجازه دهد از چت خصوصی حذف می‌شوند. در روبیکا چت خصوصی بودن با `getChat` و `chat_type = "User"` بررسی می‌شود. برای محدود کردن هر ربات به چت خودتان از `--soroush-allowed-chats <chat_id>`، `--rubika-allowed-chats <chat_id>` یا `--bale-allowed-chats <chat_id>` استفاده کنید. راهنمای کامل، پیش‌نیازها و نکات امنیتی: [`docs/bale-bot.md`](docs/bale-bot.md).

### پیش‌نیازها

- حساب Cloudflare (پلن رایگان کافی است)
- یک API Token با دسترسی‌های **Account → Workers Scripts: Edit**، **Workers KV Storage: Edit** و **Account Settings: Read**
- پایتون ۳.۱۱ به بالا با `httpx` (در `requirements.txt` هست) — Node.js اختیاری است

### ۱. استقرار با اسکریپت REST

```bash
export CLOUDFLARE_API_TOKEN=your-token-here

python deploy/cloudflare/deploy_panel.py \
  --name xray-panel \
  --password 'Choose-A-Strong-Password'
```

این اسکریپت چه می‌کند؟

1. فضای نام KV با عنوان **`xray-panel`** را بازاستفاده یا ایجاد می‌کند.
2. فایل `worker-panel.js` را (ماژول `worker-panel.js`، تاریخ سازگاری `2026-01-01`) با سه binding بارگذاری می‌کند:
   - `PANEL` → اتصال به KV
   - `PANEL_PASSWORD` → `secret_text`
   - `PANEL_SECRET` → `secret_text` (کلید امضای کوکی و CSRF)
3. آدرس `https://<name>.<your-subdomain>.workers.dev` را فعال می‌کند.
4. توکن، حساب، رمز و کلید را در `.env.cloudflare` (در `.gitignore`) ذخیره می‌کند تا اجرای بعدی آن‌ها را عوض نکند.

فلگ‌های مفید: `--account <id>`، `--token <token>`، `--secret <hex>`، `--no-subdomain`.

> هاست‌نیم جدید `workers.dev` ممکن است ۳۰ تا ۹۰ ثانیه طول بکشد تا DNS/TLS آن فعال شود. اولین درخواست‌ها ممکن است موقتاً `404` یا `500` بدهند؛ کمی بعد دوباره امتحان کنید.

### ۲. توسعهٔ محلی با Wrangler

```bash
npx wrangler dev --config wrangler.panel.toml --port 8790 --ip 127.0.0.1
```

- آدرس محلی: `http://127.0.0.1:8790`
- رمز محلی: `123456` (در `wrangler.panel.toml`؛ فقط برای توسعهٔ محلی — نسخهٔ تولیدی با اسکریپت بالا مستقر می‌شود)
- KV در پوشهٔ `.wrangler/` شبیه‌سازی می‌شود (در `.gitignore`)

### ۳. اولین ورود و ساخت اینباند

1. `https://<name>.<subdomain>.workers.dev/login` را باز کنید.
2. داشبورد → **اینباند جدید**:

   | فیلد | مقدار |
   |---|---|
   | نام (Remark) | مثلاً `Xray Edge` |
   | پروتکل | `vless` (یا `vmess` / `trojan` همراه با مقصد) |
   | مسیر WebSocket | `/ws` |
   | مقصد `host:port` | **خالی** → حالت VLESS لبه (فقط VLESS، بدون سرور مبدأ) · **پرشده** → رله به سرور Xray مبدأ |

3. در کارت اینباند یک کاربر اضافه کنید: **ایمیل**، **مدت اعتبار (روز)** (اختیاری؛ مثلاً `30` برای کانفیگ ۳۰ روزه — خالی یعنی بدون انقضا) و **حجم مجاز (GB)** (اختیاری؛ مثلاً `30` یا `0.5` — خالی یعنی نامحدود). کارت کاربر لینک اشتراک، `/view`، لینک اتصال، **لیست IP‌ها**، نشان‌های وضعیت و نوار مصرف را نشان می‌دهد.
4. آدرس اشتراک را در v2rayNG / Nekoray / Streisand وارد کنید یا هر لینکی را از گرید IPها کپی کنید.
5. برای تغییر محدودیت‌ها بعداً، در کارت کاربر **محدودیت‌ها، تمدید و وضعیت** را باز کنید: تاریخ دقیق UTC یا N روز از الان، تغییر سقف حجم (GB)، **تمدید سریع +۱ / +۷ / +۳۰ روز**، فعال/غیرفعال کردن کاربر یا صفر کردن شمارندهٔ مصرف. جزئیات اعمال محدودیت‌ها در بخش [محدودیت کاربران و انقضا](#client-limits) آمده است.

### ۴. مسیرهای `worker-panel.js`

| مسیر | متد | کاربرد |
|---|---|---|
| `/login` | GET، POST | ورود به پنل (`401` + پیام فارسی برای رمز اشتباه) |
| `/logout` | GET | پاک کردن کوکی نشست |
| `/` | GET، POST | داشبورد، ساخت/حذف/ویرایش اینباند و کاربر (با CSRF) |
| `/health`، `/healthz` | GET | `{ ok, panel, inbounds, clients, activeClients, time }` |
| `/inbounds/<id>/clients` | POST | ساخت کاربر (`email`، `days` اختیاری، `limitGB` اختیاری) |
| `/clients/<id>/limits` | POST | ذخیرهٔ انقضا (`days` یا `expires=YYYY-MM-DD`؛ هر دو خالی = بدون انقضا) و سقف حجم (`limitGB`؛ خالی یا 0 = نامحدود) |
| `/clients/<id>/extend` | POST | تمدید سریع: افزودن `days` به انقضای فعلی (اگر گذشته باشد، از الان) |
| `/clients/<id>/toggle` | POST | فعال / غیرفعال کردن کاربر |
| `/clients/<id>/reset-usage` | POST | صفر کردن شمارندهٔ ترافیک کاربر |
| `/ws` (مسیر هر اینباند) | WebSocket Upgrade | رله به Xray مبدأ یا VLESS لبه (همراه با محدودیت کاربر) |
| `/sub/<token>` | GET | اشتراک base64: لینک اصلی + یک لینک برای هر آی‌پی تمیز |
| `/sub/<token>/view` | GET | صفحهٔ خوانا: QR، لینک‌ها، **گرید آی‌پی تمیز** و دکمه‌های کپی |
| `/sub/<token>/ips` | GET | متن ساده، هر خط یک `ip:port` |
| `/sub/<token>/ips?format=json` | GET | JSON به شکل `{ host, port, count, source, ips: [{ address, port, label, link }] }` |
| `/ips/import` | POST | فرم داشبورد: چسباندن خروجی IP Scanner (هر خط یک `ip:port` یا `ip`) → ذخیره در KV |
| `/ips/reset` | POST | فرم داشبورد: پاک کردن فهرست سفارشی و بازگشت به `DEFAULT_IPS` |
| `/logo.png`، `/favicon.png`، `/icon.svg` | GET | دارایی‌های برند (PNG/base64 و SVG درون‌خطی) |

### ۵. ویرایش فهرست آی‌پی تمیز

پنل ورکر **۴۲۳** آدرس پیش‌فرض را در `const DEFAULT_IPS` در ابتدای `worker-panel.js` دارد:

```js
const DEFAULT_IPS = [
  ["162.159.230.52", "Cloudflare"],
  ["172.65.176.112", "Cloudflare"],
  // … هر خط یک ورودی: [address, label]
];
```

دو راه برای تغییر فهرست دارید:

- **از داشبورد (پیشنهادی، بدون دیپلوی مجدد):** با [IP Scanner](#ip-scanner) اسکن بگیرید، خروجی `TXT` را کپی کنید و در کارت **آی‌پی‌های تمیز** بچسبانید → **ذخیرهٔ لیست آی‌پی**. ورودی‌ها اعتبارسنجی می‌شوند (IPv4/IPv6، پورت اختیاری، حداکثر ۵۱۲ مورد)، در `state.cleanIps` داخل سند KV ذخیره می‌شوند و بلافاصله در همهٔ مسیرهای `/sub/<token>*` و کارت کاربران استفاده می‌شوند. دکمهٔ **بازگشت به لیست پیش‌فرض** فهرست سفارشی را پاک و `DEFAULT_IPS` را فعال می‌کند.
- **در کد:** آرایهٔ `DEFAULT_IPS` را ویرایش کنید و دوباره `deploy_panel.py` را اجرا کنید (همان KV و Secretهای `.env.cloudflare` استفاده می‌شوند). اگر فهرست سفارشی در KV موجود باشد، همچنان اولویت دارد.

---

## راه‌اندازی سریع C — پروکسی لبه جلوی تونل

فایل [`deploy/cloudflare/worker-proxy.js`](deploy/cloudflare/worker-proxy.js) یک ورکر کوچک و اختیاری برای موقعیت خاصی است: پنل و اجرای VLESS لبه روی دستگاهی پشت NAT یا تونل اجرا می‌شوند، اما کلاینت‌ها هنوز به یک دامنهٔ Anycast کلادفلر برای TLS SNI / WebSocket Host نیاز دارند.

1. پورت محلی `8790` را از طریق تونلی که HTTPS و WebSocket را پشتیبانی می‌کند در دسترس قرار دهید و آدرس(های) مبدأ را در `UPSTREAMS` ابتدای `worker-proxy.js` بگذارید.
2. آن را به‌عنوان یک ماژول Worker مستقر کنید (Wrangler یا REST API، تاریخ سازگاری `2026-01-01`).
3. این ورکر همهٔ درخواست‌ها — از جمله `Upgrade: websocket` — را به تونل می‌فرستد و هدر `x-public-host: <workers.dev hostname>` را اضافه می‌کند. `worker-panel.js` این هدر را در `publicHost()` می‌خواند تا لینک‌های اشتراک دامنهٔ عمومی را نگه دارند.

هشدارها:

- دستگاهی که پنل و تونل روی آن اجرا می‌شوند باید روشن بماند.
- تونل‌هایی که دست‌دهی WebSocket را با صفحهٔ Screening یا چالش ربات قطع می‌کنند، اتصال Xray را خراب می‌کنند. پیش از اشتراک لینک‌ها، هم `GET /health` و هم پاسخ `101 Switching Protocols` را از طریق تونل بررسی کنید.
- این حالت یک پل موقت است، نه جایگزین VPS یا حالت لبهٔ بومی Workers.

---

## اشتراک‌ها و لینک‌های آی‌پی تمیز

هر کاربر یک توکن اشتراک با آنتروپی بالا دارد. لینک‌ها به این شکل ساخته می‌شوند:

```text
vless://<uuid>@<address>:443?encryption=none&type=ws&path=%2Fws&security=tls&sni=<public-host>&host=<public-host>&fp=chrome#<remark>-<email>
```

- **لینک اصلی** — مقدار `<address>` دامنهٔ عمومی است.
- **لینک آی‌پی تمیز** — مقدار `<address>` یکی از آی‌پی‌های تمیز است (مثلاً `162.159.230.52`). مقادیر `sni` و `host` همان `<public-host>` می‌مانند تا Cloudflare نشست TLS/WebSocket را به همان ورکر یا مبدأ برساند.

مسیرهای اشتراک در پنل ورکر:

| مسیر | خروجی |
|---|---|
| `/sub/<token>` | base64 همهٔ لینک‌ها، هر خط یکی (اصلی + همهٔ آی‌پی‌های تمیز) — قابل import در کلاینت‌ها |
| `/sub/<token>/view` | صفحهٔ HTML با QR، دکمه‌های کپی و گرید **«آی‌پی‌های تمیز»** |
| `/sub/<token>/ips` | متن ساده، هر خط یک `address:443` |
| `/sub/<token>/ips?format=json` | `{ "host", "port": 443, "count", "source", "ips": [ { "address", "port", "label", "link" } ] }` |

اگر کاربر **منقضی** شده باشد، **دستی غیرفعال** شده باشد یا **سهمیهٔ ترافیکش تمام** شده باشد، هر چهار مسیر بالا به‌جای لینک‌ها پاسخ `403` برمی‌گردانند: صفحهٔ `/view` پیام «اشتراک غیرفعال است» را نشان می‌دهد، `/ips` متن `blocked: <reason>` می‌دهد و پاسخ JSON به شکل `{ "ok": false, "reason": "expired" | "disabled" | "quota" }` است. تمدید کاربر منقضی، فعال کردن کاربر غیرفعال یا صفر کردن مصرف کاربر دارای اتمام حجم، دسترسی را فوراً برمی‌گرداند — به شرطی که بقیهٔ شرایط هم برقرار باشند.

در پنل پایتونی:

- مسیر `/sub/<token>` لینک اصلی را به‌صورت base64 برمی‌گرداند و `/sub/<token>/view` صفحهٔ همراه با QR را نمایش می‌دهد.
- صفحهٔ جزئیات کاربر گرید **اتصال از طریق آی‌پی** با لینک آماده برای هر آی‌پی تمیز دارد.
- مسیر `/ips` فهرست را مدیریت می‌کند (افزودن / حذف / بازگردانی پیش‌فرض) و `/ips/ping` تأخیر TCP را برای رتبه‌بندی اندازه می‌گیرد.

---

<a id="client-limits"></a>
## محدودیت کاربران و انقضا (پنل ورکر)

هر کارت کاربر در داشبورد ورکر بخش **محدودیت‌ها، تمدید و وضعیت** دارد. محدودیت‌ها در سند `state` فضای KV ذخیره و در زمان اجرا توسط ورکر اعمال می‌شوند — بدون نیاز به استقرار مجدد.

### تعیین محدودیت هنگام ساخت کاربر

فرم **افزودن کاربر** در هر کارت اینباند این فیلدها را می‌گیرد:

| فیلد | معنی |
|---|---|
| `email` | شناسهٔ کاربر (۲ تا ۳۲ کاراکتر: `a-z`، `0-9`، `.`، `_`، `-`) |
| `days` | اختیاری. مدت اعتبار از الان به روز (۱ تا ۳۶۵۰)، مثلاً `30` برای کانفیگ ۳۰ روزه. خالی = بدون انقضا |
| `limitGB` | اختیاری. سقف ترافیک به گیگابایت؛ اعشار مجاز است (مثلاً `30` یا `0.5`). خالی = نامحدود |

کارت کاربر نشان‌های وضعیت را نشان می‌دهد — **فعال**، **غیرفعال**، **منقضی** یا **اتمام حجم** — به‌همراه نشان «N روز مانده»، نشان `مصرف / سقف` و نوار مصرف (نزدیک سقف قرمز می‌شود).

### تغییر، تمدید یا غیرفعال‌سازی بعدی

در کارت کاربر **محدودیت‌ها، تمدید و وضعیت** را باز کنید:

- **انقضا:** با انتخابگر تاریخ یک روز دقیق UTC انتخاب کنید، یا **مدت اعتبار از الان (روز)** را وارد کنید تا انقضا از امروز حساب شود (بر تاریخ اولویت دارد). هر دو را خالی بگذارید تا تاریخ انقضا حذف شود. تاریخِ امروز تا `23:59:59.999 UTC` معتبر است و بعد از آن کاربر «منقضی» می‌شود.
- **سقف ترافیک:** **حجم مجاز (گیگابایت)** را ویرایش کنید (`0` یا خالی = نامحدود، حداکثر ۱۰۰ ترابایت، تا ۳ رقم اعشار).
- **تمدید سریع:** دکمه‌های **+۱ / +۷ / +۳۰ روز**. اگر انقضای فعلی در آینده باشد، روزها به آن اضافه می‌شود؛ در غیر این صورت از الان شمرده می‌شود.
- **غیرفعال کردن / فعال کردن:** کلید دستی؛ کاربر غیرفعال نه می‌تواند وصل شود و نه لینک‌هایش را ببیند.
- **صفر کردن مصرف:** شمارندهٔ مصرف را به 0 برمی‌گرداند (برای وقتی که سقف حجم کاربر را بالا برده‌اید).

همهٔ این عملیات POST محافظت‌شده با CSRF به مسیرهای `/clients/<id>/limits`، `/clients/<id>/extend`، `/clients/<id>/toggle` و `/clients/<id>/reset-usage` هستند.

### نحوهٔ اعمال محدودیت‌ها

- **بررسی هنگام دست‌دهی (حالت VLESS لبه):** وقتی کاربر وصل می‌شود، ورکر UUID مربوط به VLESS را می‌خواند و اگر کاربر ناشناس، غیرفعال، منقضی یا دارای اتمام حجم باشد او را رد می‌کند.
- **حسابداری زندهٔ ترافیک:** بایت‌های آپلود و دانلود روی WebSocket پروتکل VLESS در حافظه جمع می‌شوند و دسته‌ای در کلید KV اختصاصی `usage:<clientId>` ذخیره می‌شوند (حداکثر حدوداً هر ۳ دقیقه برای هر کاربر، به‌علاوه هنگام قطع اتصال در صورت رسیدن زمان) تا مصرف زنده هرگز سند مشترک `state` را بازنویسی نکند. داشبورد مصرف حافظه را همان لحظه در همان isolate نشان می‌دهد و مقدار اندکی بعد در KV ثبت می‌شود؛ با حذف کاربر، کلیدهای مصرفش هم پاک می‌شوند.
- **قطع میان اتصال:** سقف حجم روی هر تکه داده بررسی می‌شود؛ به محض عبور از سقف، اتصال بسته و کاربر **اتمام حجم** علامت می‌خورد. اتصال‌های طولانی حدوداً هر ۱۵ ثانیه از نظر انقضا، غیرفعال شدن دستی و سقف حجم دوباره بررسی می‌شوند.
- **مسدودسازی اشتراک:** کاربر غیرفعال، منقضی یا دارای اتمام حجم روی `/sub/<token>`، `/sub/<token>/view`، `/sub/<token>/ips` و `/sub/<token>/ips?format=json` پاسخ `403` می‌گیرد (بخش [اشتراک‌ها و لینک‌های آی‌پی تمیز](#اشتراک‌ها-و-لینک‌های-آی‌پی-تمیز)).
- **نکتهٔ حالت رله:** اگر `remote` (`host:port`) خالی نباشد، ورکر فقط WebSocket رمزنگاری‌شده را به سرور Xray مبدأ می‌فرستد و نمی‌تواند UUID مربوط به VLESS را بخواند. در این حالت اعمال محدودیت‌های هر کاربر وظیفهٔ سرور مبدأ است — آن‌ها را روی همان سرور اعمال کنید یا از حالت لبه (`remote` خالی) استفاده کنید تا خود ورکر اعمال کند.
- **پنل پایتونی:** پنل FastAPI از قبل انقضا، سهمیهٔ ترافیک، محدودیت IP و غیرفعال‌سازی خودکار را از طریق Xray gRPC Stats API و حلقهٔ مانیتور پس‌زمینه پشتیبانی می‌کند.

---

<a id="ip-scanner"></a>
## پیدا کردن آی‌پی تمیز با IP Scanner

[**IP Scanner**](https://github.com/Parsatech0/ip-scanner) ابزار همراه همین پروژه است: یک اسکنر متن‌باز (لایسنس MIT) نوشته‌شده با Rust برای **ویندوز، لینوکس، مک و اندروید** که آی‌پی‌های تمیز / سفید را **از روی شبکهٔ خودتان** پیدا می‌کند. به‌جای اعتماد به یک فهرست ثابت، آدرس‌هایی را پیدا کنید که همین حالا از ISP شما جواب می‌دهند و نتیجه را به پنل بدهید.

[![IP Scanner release](https://img.shields.io/badge/Download-IP%20Scanner%20v1.1.0-5f76e8?logo=github)](https://github.com/Parsatech0/ip-scanner/releases/latest)
[![IP Scanner repo](https://img.shields.io/badge/GitHub-Parsatech0%2Fip--scanner-181717?logo=github)](https://github.com/Parsatech0/ip-scanner)

### ۱. دانلود IP Scanner

| پلتفرم | دانلود | توضیح |
|---|---|---|
| **نصب‌کنندهٔ ویندوز (پیشنهادی)** | [`IPScanner-1.1.0-installer-windows-x64.exe`](https://github.com/Parsatech0/ip-scanner/releases/download/v1.1.0/IPScanner-1.1.0-installer-windows-x64.exe) | اپ دسکتاپ را با میان‌بر Start Menu / Desktop و امکان حذف نصب می‌کند (بدون دسترسی ادمین) |
| ویندوز پرتابل | [`IPScanner-1.1.0-portable-windows-x64.zip`](https://github.com/Parsatech0/ip-scanner/releases/download/v1.1.0/IPScanner-1.1.0-portable-windows-x64.zip) | GUI + CLI + فایل‌های رنج Cloudflare در یک پوشه |
| ویندوز CLI | [`IPScanner-1.1.0-cli-windows-x64.exe`](https://github.com/Parsatech0/ip-scanner/releases/download/v1.1.0/IPScanner-1.1.0-cli-windows-x64.exe) | اسکنر خط فرمان، مناسب اسکریپت و اتوماسیون |
| لینوکس GUI / CLI | [Releases](https://github.com/Parsatech0/ip-scanner/releases/latest) | GUI با فرمت `.tar.gz` و CLI تک‌فایلی (`linux-x64`، `linux-arm64`، `linux-armv7`) |
| مک GUI / CLI | [Releases](https://github.com/Parsatech0/ip-scanner/releases/latest) | نسخه‌های Apple Silicon و Intel |
| اندروید | [`IPScanner-1.1.0-android-universal.apk`](https://github.com/Parsatech0/ip-scanner/releases/download/v1.1.0/IPScanner-1.1.0-android-universal.apk) | اسکن از همان گوشی‌ای که به اینترنت وصل می‌شود |

فهرست کامل فایل‌ها، چک‌سام‌ها و راهنمای CLI: **[Parsatech0/ip-scanner](https://github.com/Parsatech0/ip-scanner)** · [README فارسی](https://github.com/Parsatech0/ip-scanner/blob/main/README.fa.md).

> فایل‌ها امضای دیجیتال کد ندارند. در ویندوز اگر SmartScreen پیام داد **More info → Run anyway** را بزنید؛ در مک روی اپ راست‌کلیک کرده و **Open** را انتخاب کنید.

### ۲. از همان شبکه‌ای که با VPN وصل می‌شوید اسکن بگیرید

«تمیز» نسبی است و به ISP، منطقه و موج فعلی فیلترینگ بستگی دارد — اسکن را روی همان دستگاه/شبکه‌ای اجرا کنید که می‌خواهید با آن وصل شوید.

- **اپ دسکتاپ (ویندوز / لینوکس / مک):** پریست **Cloudflare** را نگه دارید، حالت **HTTP** را انتخاب کنید (روی شبکه‌های خیلی فیلترشده یا اینترنت ملی از **TLS** یا **TCP** استفاده کنید) و **Start scan** را بزنید. آی‌پی‌های سالم از سریع‌ترین نمایش داده می‌شوند؛ از **Save TXT** یا **Copy all** استفاده کنید.
- **CLI:**

```bash
# ویندوز (از داخل پوشهٔ استخراج‌شدهٔ پرتابل)
.\IPScanner-1.1.0-cli-windows-x64.exe --file ranges/cloudflare-v4.txt --random --limit 1000 --output clean-ips.txt

# لینوکس / مک
chmod +x IPScanner-1.1.0-cli-linux-x64
./IPScanner-1.1.0-cli-linux-x64 --file ranges/cloudflare-v4.txt --random --limit 1000 --output clean-ips.txt
```

فایل خروجی در هر خط یک `ip:port` دارد، از سریع‌ترین به کندترین — دقیقاً همان فرمتی که پنل می‌خواهد.

### ۳. نتیجه را به پنل بدهید

**پنل ورکر (`worker-panel.js`):**

1. داشبورد را باز کنید → کارت **آی‌پی‌های تمیز** (دکمه‌های مستقیم **دانلود IP Scanner** و **مخزن IP Scanner** همین‌جا هست).
2. خروجی `TXT` اسکنر را در کادر بچسبانید و **ذخیرهٔ لیست آی‌پی** را بزنید. تا ۵۱۲ آی‌پی اعتبارسنجی و در KV (`state.cleanIps`) ذخیره می‌شود.
3. از این پس همهٔ مسیرهای `/sub/<token>`، `/sub/<token>/view`، `/sub/<token>/ips` (در `?format=json` مقدار `"source": "custom"` برمی‌گردد) و کارت کاربران از آی‌پی‌های اسکن‌شده استفاده می‌کنند و پورت هر آی‌پی هم رعایت می‌شود.
4. هر زمان خواستید با **بازگشت به لیست پیش‌فرض** همان ۴۲۳ آدرس پیش‌فرض Cloudflare را برگردانید.

**پنل پایتونی (`app/`):** وارد صفحهٔ **آی‌پی‌های تمیز** (`/ips`) شوید، آی‌پی‌های اسکنر را اضافه کنید (`ip`، `ip:port`، IPv4/IPv6 و برچسب اختیاری پشتیبانی می‌شود) و با `/ips/ping` آن‌ها را بر اساس تأخیر TCP از سرور رتبه‌بندی کنید.

**هر کلاینت Xray به‌صورت دستی:** فقط `settings.address` را با آی‌پی اسکن‌شده عوض کنید و `sni` / `host` را روی دامنهٔ عمومی پنل نگه دارید (پیکربندی VLESS تخت پایین‌تر را ببینید).

> پنل خودش آی‌پی‌ها را تست نمی‌کند — IP Scanner از سمت کلاینت آزمایش می‌کند، که در شرایط فیلترینگ و اینترنت ملی همان چیزی است که اهمیت دارد.

---

## اتصال با کلاینت واقعی Xray

با **Xray-core 26.12.22** آزمایش شده است. نسخه‌های جدید Xray برای outbound نوع VLESS ساختار تخت (`address`، `port`، `id`، `encryption`) می‌خواهند، نه شیء تودرتوی قدیمی `vnext`.

```json
{
  "log": { "loglevel": "warning" },
  "inbounds": [
    {
      "listen": "127.0.0.1",
      "port": 10808,
      "protocol": "socks",
      "settings": { "udp": false, "auth": "noauth" }
    }
  ],
  "outbounds": [
    {
      "protocol": "vless",
      "settings": {
        "address": "your-panel.your-subdomain.workers.dev",
        "port": 443,
        "id": "YOUR-CLIENT-UUID",
        "encryption": "none"
      },
      "streamSettings": {
        "network": "ws",
        "security": "tls",
        "tlsSettings": {
          "serverName": "your-panel.your-subdomain.workers.dev",
          "fingerprint": "chrome"
        },
        "wsSettings": {
          "path": "/ws",
          "host": "your-panel.your-subdomain.workers.dev"
        }
      }
    }
  ]
}
```

برای استفاده از آی‌پی تمیز، **فقط** `settings.address` را عوض کنید (مثلاً `"162.159.230.52"`). مقدار `tlsSettings.serverName` و `wsSettings.host` باید روی دامنهٔ عمومی بماند.

آزمون سرتاسری تونل:

```bash
xray run -c client.json
curl.exe --socks5-hostname 127.0.0.1:10808 -I https://example.com/
curl.exe --socks5-hostname 127.0.0.1:10808 https://www.google.com/generate_204   # باید 204 بدهد
```

---

## آزمون و راستی‌آزمایی

مخزن هفت مجموعه‌آزمون مستقل دارد (پایگاه‌دادهٔ جدا و FastAPI `TestClient`):

```bash
python tests_smoke.py     # فاز ۱  — جریان ورود
python tests_phase2.py    # فاز ۲  — اینباندها، اعتبارسنجی، تولید کانفیگ
python tests_phase3.py    # فاز ۳  — کاربران، لینک‌ها، QR
python tests_phase4.py    # فاز ۴  — رمزگشایی آمار، غیرفعال‌سازی خودکار
python tests_phase5.py    # فاز ۵  — داشبورد، کنترل سرویس Xray
python tests_phase6.py    # فاز ۶  — اشتراک، پشتیبان/بازیابی، ابزار تلگرام
python tests_phase9.py    # فاز ۹  — آی‌پی تمیز، لینک‌های per-IP، دارایی‌های حرکتی
```

بررسی‌های دستی پنل ورکر:

```bash
# ۱. سلامت
curl https://<name>.<subdomain>.workers.dev/health

# ۲. صفحهٔ ورود شامل برندینگ
curl -s https://<name>.<subdomain>.workers.dev/login | grep -o "Xray Panel\|Parsatech0" | sort -u

# ۳. اشتراک (base64 → متن)
curl -s https://<name>.<subdomain>.workers.dev/sub/<token> | base64 -d | head

# ۴. فهرست آی‌پی تمیز
curl -s https://<name>.<subdomain>.workers.dev/sub/<token>/ips | head
curl -s "https://<name>.<subdomain>.workers.dev/sub/<token>/ips?format=json"

# ۵. محدودیت کاربران (پنل ورکر)
#    یک کاربر با days=30 و limitGB=1 در داشبورد بسازید، سپس بررسی کنید:
curl -s "https://<name>.<subdomain>.workers.dev/health"                 # activeClients
curl -s "https://<name>.<subdomain>.workers.dev/sub/<token>/ips?format=json"  # source / count
#    آن کاربر را منقضی یا غیرفعال کنید (یا بگذارید حجمش تمام شود) → اشتراک ۴۰۳ می‌دهد:
curl -s -o /dev/null -w "%{http_code}\n" https://<name>.<subdomain>.workers.dev/sub/<token>
curl -s "https://<name>.<subdomain>.workers.dev/sub/<token>/ips?format=json"  # {"ok":false,"reason":"expired|disabled|quota"}
```

نکات راستی‌آزمایی سمت کلاینت:

- در مثال‌ها از `curl.exe` ویندوز استفاده شده؛ در لینوکس/مک از `curl` استفاده کنید.
- ممکن است ترافیک سیستم از پروکسی عبور کند؛ برای فراخوانی مستقیم API کلادفلر از `--noproxy '*'` یا در پایتون `trust_env=False` استفاده کنید.
- آزمون ارتقای WebSocket: دستور
  `curl -i -H "Connection: Upgrade" -H "Upgrade: websocket" -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" https://<host>/ws`
  باید `101 Switching Protocols` برگرداند (سپس تا پایان مهلت منتظر فریم‌ها می‌ماند).

---

## ساختار پروژه

```text
xray-panel/
├── app/                          # پنل پایتونی (FastAPI + SQLite)
│   ├── main.py                   # ساخت اپ، میدل‌ور، صفحه‌های خطا، حلقهٔ مانیتور
│   ├── config.py                 # تنظیمات از .env
│   ├── database.py, models.py    # موتور/نشست SQLAlchemy + مدل‌های ORM
│   ├── validators.py             # اعتبارسنجی اینباند و کاربر
│   ├── xray_gen.py               # تولید، اعتبارسنجی و اعمال اتمیک config.json
│   ├── xray_stats.py             # کلاینت gRPC آمار (h2 + protobuf)
│   ├── monitor.py                # پویش ترافیک + غیرفعال‌سازی خودکار
│   ├── system_stats.py           # آمار psutil برای داشبورد
│   ├── xray_control.py           # systemctl start/restart/stop + is-active
│   ├── telegram_bot.py           # ربات long-polling با کتابخانهٔ استاندارد
│   ├── share_links.py            # لینک‌های اشتراک + QR SVG، جایگزینی آدرس
│   ├── clean_ips.py              # آی‌پی‌های تمیز پیش‌فرض (۴۳۲) + اعتبارسنجی
│   ├── panel_settings.py         # ذخیره‌ساز تنظیمات کلید/مقدار
│   ├── public_urls.py            # آدرس‌های پایه/دامنه/اشتراک سازگار با پروکسی
│   ├── schemas.py, security.py, crud.py, dependencies.py
│   └── routers/                  # auth، admin، inbounds، clients، ips، settings،
│                                 # subscription، monitor، backup، helpers
├── templates/                    # قالب‌های Jinja2 (تم تیرهٔ RTL)
├── static/                       # CSS (style + polish)، JS، فونت‌های وزیرمتن، لوگو
├── worker-panel.js               # پنل بومی Workers + VLESS لبه/رله، ورود آی‌پی تمیز و محدودیت انقضا/حجم هر کاربر (یک ماژول)
├── worker.js                     # رلهٔ سبک WebSocket برای Cloudflare Worker
├── wrangler.toml                 # تنظیمات استقرار رله (REMOTE / ROUTES / ORIGIN_HOST)
├── wrangler.panel.toml           # تنظیمات توسعهٔ محلی worker-panel.js
├── deploy/
│   ├── install.sh                # نصب‌کنندهٔ VPS (ونو، .env، یونیت‌های systemd)
│   ├── bootstrap.sh              # نصب‌کنندهٔ یک‌خطی VPS برای ربات‌های راه‌انداز
│   ├── nginx/                    # قالب پروکسی معکوس + راهنما
│   └── cloudflare/
│       ├── deploy_panel.py       # استقرار REST پنل ورکر (KV + Secretها)
│       ├── deploy_setup.py       # استقرار Worker راه‌انداز + ربات‌های بله/سروش+/روبیکا، Secretها و وب‌هوک‌ها
│       ├── deploy_worker.py      # استقرار REST رلهٔ worker.js
│       ├── setup-worker.js       # Worker سایت راه‌انداز + مسیرهای ربات‌های راه‌انداز
│       └── worker-proxy.js       # پروکسی لبهٔ اختیاری جلوی تونل
├── docs/
│   ├── setup-guide.md            # راهنمای گام‌به‌گام VPS
│   ├── bale-bot.md               # راهنمای ربات‌های راه‌اندازی پیام‌رسان‌های ایرانی (بله، سروش+، روبیکا)
│   ├── cloudflare-worker.md      # راهنمای فارسی رلهٔ ورکر
│   └── cloudflare-inbounds.md    # ابر نارنجی در برابر خاکستری برای هر نوع اینباند
├── .github/workflows/deploy.yml  # دیپلوی خودکار SSH با push به main
├── tests_*.py                    # ۷ مجموعه‌آزمون پایتونی
├── tests_bale_worker.mjs         # تست‌های ربات‌های راه‌انداز (بله، سروش+، روبیکا؛ Node، fetch/KV شبیه‌سازی‌شده)
├── README.md                     # مستندات انگلیسی
├── README.fa.md                  # همین فایل (فارسی)
├── AI_SETUP_PROMPT.md            # پرامت آمادهٔ کپی برای استقرار پنل ورکر توسط هوش مصنوعی
├── .env.example                  # نمونهٔ متغیرهای محیطی
├── requirements.txt
└── run.py                        # نقطهٔ ورود uvicorn
```

---

## نکات امنیتی

- **رمز عبور**: در پنل پایتونی bcrypt با نمک یکتا؛ در پنل ورکر مقایسهٔ HMAC با زمان ثابت.
- **نشست**: پایتون از کوکی امضاشدهٔ `HttpOnly` + JWT استفاده می‌کند؛ ورکر از کوکی `panel=<exp>.<hmac-sha256>` (`HttpOnly; Secure; SameSite=Lax`، اعتبار ۷ روز) که با `PANEL_SECRET` امضا می‌شود.
- **CSRF**: هر POST تغییردهنده به توکن مخصوص نشست نیاز دارد (`HMAC(secret, "csrf:"+session)` در ورکر).
- **دسترسی به داده**: کوئری‌های پارامتری SQLAlchemy؛ خروجی‌گیری خودکار Jinja2؛ فرار HTML (`esc`) در رابط ورکر.
- **رمزها از گیت بیرون می‌مانند**: `.env`، `.env.*` (به‌جز `.env.example`)، `.env.cloudflare`، `.dev.vars`، `.wrangler/`، پایگاه‌داده‌ها، کلیدهای TLS و `wrangler.debug.toml` در `.gitignore` هستند.
- **راه‌اندازی با هوش مصنوعی**: فایل [AI_SETUP_PROMPT.md](AI_SETUP_PROMPT.md) از دستیار می‌خواهد توکن API کلادفلر را در لاگ، خروجی چت و گیت نیاورد و فقط در فایل `.env.cloudflare` (که در `.gitignore` است) نگه دارد؛ همچنین از توکن محدود (Workers Scripts Edit، Workers KV Edit، Account Settings Read) استفاده کند. برای امنیت بیشتر توکن مخصوص همین کار بسازید و بعد از راه‌اندازی باطل یا عوضش کنید.
- **کمترین سطح دسترسی**: پنل پایتونی به‌طور پیش‌فرض روی `127.0.0.1` گوش می‌دهد و باید پشت nginx/HTTPS باشد.
- **ربات‌های راه‌اندازی پیام‌رسان‌های ایرانی**: فقط چت خصوصی (در روبیکا با `getChat` بررسی می‌شود)؛ پیام‌های توکن Cloudflare و رمز عبور تا حد امکان در پیام‌رسان حذف می‌شوند؛ وضعیت گفتگو و توکن‌های یک‌بارمصرف VPS به‌صورت رمزنگاری‌شده در KV با TTL نگهداری می‌شوند. توکن ربات‌ها، secret وب‌هوک‌ها و `BOT_STATE_KEY` فقط در Secretهای Cloudflare و فایل گیت‌ایگنور `.env.cloudflare` می‌مانند و `deploy_setup.py` آن‌ها را چاپ نمی‌کند.
- **رمز قوی انتخاب کنید.** مقدار `123456` در `wrangler.panel.toml` فقط پیش‌فرض توسعهٔ محلی است. برای محیط تولید به `deploy_panel.py` رمز قوی بدهید و هرگز Secret توسعه را دوباره استفاده نکنید.
- **توکن اشتراک یک اعتبارنامه است**: هر کس `/sub/<token>` را داشته باشد به لینک‌های آن کاربر دسترسی دارد. در صورت لو رفتن لینک، کاربر را جایگزین کنید تا توکن جدید ساخته شود.

---

## عیب‌یابی

| نشانه | علت احتمالی و راه‌حل |
|---|---|
| ورکر خطای `500 Worker threw exception` می‌دهد | یک binding کم است یا متادیتای استقرار اشتباه است. `deploy_panel.py` را دوباره اجرا کنید و مطمئن شوید نام KV Binding همان `PANEL` است و `PANEL_PASSWORD` / `PANEL_SECRET` وجود دارند. |
| بلافاصله بعد از استقرار `workers.dev` خطای `404` می‌دهد | فعال شدن DNS/TLS برای هاست‌نیم جدید ۳۰ تا ۹۰ ثانیه طول می‌کشد؛ کمی بعد دوباره امتحان کنید. |
| ربات راه‌انداز (بله/سروش+/روبیکا) جواب نمی‌دهد | بررسی کنید `/health` برای آن ربات مقدار `"bale":true`، `"soroush":true` یا `"rubika":true` نشان دهد؛ ثبت وب‌هوک را در خروجی استقرار ببینید یا همان پیام‌رسان را به Polling ببرید (`--soroush-transport polling`، `--rubika-transport polling` یا `--bale-transport polling`). وب‌هوک با secret اشتباه `403` می‌دهد. BotFather بله ممکن است تأیید توسعه‌دهنده بخواهد؛ در این صورت از سروش+ یا روبیکا استفاده کنید. راهنما: [`docs/bale-bot.md`](docs/bale-bot.md). |
| دستور VPS ربات در مرحلهٔ گواهی خطا می‌دهد | مطمئن شوید رکورد A دامنه به IP سرور اشاره می‌کند و پورت ۸۰ باز است؛ توکن‌ها یک‌بارمصرف و یک‌ساعته هستند، در صورت نیاز دوباره `/vps` را در ربات بزنید. |
| API کلادفلر خطای `Authentication error` / `10000` می‌دهد | توکن دسترسی کافی ندارد یا منقضی شده است. به Workers Scripts: Edit، Workers KV Storage: Edit و Account Settings: Read نیاز است. |
| ورود با وجود رمز درست همیشه شکست می‌خورد | `PANEL_PASSWORD` همانی نیست که فکر می‌کنید (Secretها دوباره نمایش داده نمی‌شوند). با `deploy_panel.py --password …` آن را عوض کنید یا مقدار توسعهٔ محلی در `wrangler.panel.toml` را بررسی کنید. |
| کلاینت Xray وصل می‌شود اما سایتی باز نمی‌شود | اینباند باید **WebSocket + TLS** باشد، مسیر (`/ws`) یکی باشد و ورکر بتواند به مبدأ برسد. اول ارتقای WebSocket را با `curl` تست کنید. |
| کانفیگ از طریق تونل کار نمی‌کند | بسیاری از تونل‌های HTTP دست‌دهی WebSocket را با صفحهٔ Screening رد می‌کنند. تونلی استفاده کنید که `101 Switching Protocols` را عبور دهد، یا از حالت لبه / VPS استفاده کنید. |
| لینک آی‌پی تمیز کار نمی‌کند ولی لینک اصلی کار می‌کند | `sni` و `host` باید روی دامنهٔ عمومی بمانند — فقط آدرس اتصال را عوض کنید. مطمئن شوید IP انتخاب‌شده روی پورت ۴۴۳ پاسخ می‌دهد. |
| Reality / Trojan-TCP / Shadowsocks پشت Cloudflare جواب نمی‌دهد | طبیعی است: ابر نارنجی فقط HTTP/WebSocket را عبور می‌دهد. پشت Cloudflare از WS+TLS استفاده کنید یا اینباندها را روی ابر خاکستری (DNS-only) بگذارید. راهنما: `docs/cloudflare-inbounds.md`. |
| لینک اشتراک هیچ کانفیگی import نمی‌کند | بررسی کنید `/sub/<token>` خروجی base64 برگرداند و شامل خطوط `vless://` (یا `vmess://`) باشد. `/sub/<token>/view` لینک‌های رمزگشایی‌شده را نشان می‌دهد. |
| اشتراک `403` می‌دهد / «اشتراک غیرفعال است» | کاربر غیرفعال شده، منقضی شده یا حجمش تمام شده است. در داشبورد **محدودیت‌ها، تمدید و وضعیت** را باز کنید: فعالش کنید، با **+۱/+۷/+۳۰ روز** یا تاریخ آینده تمدید کنید، یا سقف حجم را بالا ببرید / **صفر کردن مصرف** را بزنید (آخری فقط وقتی سقف حجم تمام شده). |
| مصرف بعد از وب‌گردی روی `0 B` می‌ماند | مصرف هر کاربر فقط در **حالت لبه** (اینباند با `remote` خالی و پروتکل VLESS) شمرده می‌شود. در حالت رله، ورکر بسته‌های رمزنگاری‌شدهٔ WebSocket را به سرور Xray مبدأ می‌فرستد؛ شمارش و اعمال ترافیک باید روی همان سرور انجام شود. مصرف زنده در حافظه شمرده می‌شود و دسته‌ای (حدوداً هر ۳ دقیقه و هنگام قطع اتصال در صورت رسیدن زمان) در KV ذخیره می‌شود. |
| خطای `1101` کلادفلر در همهٔ صفحات (یا پیام «سهمیهٔ روزانهٔ Cloudflare KV تمام شده است») | حساب کلادفلر به سقف روزانهٔ رایگان Workers KV رسیده است (۱۰۰٬۰۰۰ خواندن و ۱٬۰۰۰ نوشتن در روز). نسخه‌های جدید ورکر وضعیت را در حافظه کش می‌کنند و نوشتن مصرف را دسته‌ای انجام می‌دهند تا خیلی پایین‌تر از سقف بماند، و به‌جای `1101` صفحهٔ `503` با زمان باقی‌مانده تا ریست نشان می‌دهند. این سهمیه ساعت **۰۰:۰۰ UTC** (۰۳:۳۰ تهران) ریست می‌شود؛ `/login` و فایل‌های استاتیک در این مدت در دسترس می‌مانند. اگر به سقف بالاتر یا برگشت فوری نیاز دارید پلن Workers را به Paid ارتقا دهید. |
| مقدار `limitGB` یا `days` رد می‌شود | تعداد روز باید عدد صحیح ۱ تا ۳۶۵۰ باشد؛ حجم باید عدد مثبت (تا ۳ رقم اعشار و حداکثر ۱۰۰ ترابایت) باشد. برای نامحدود `0` بگذارید یا خالی کنید و برای بدون انقضا هر دو فیلد انقضا را خالی بگذارید. |
| `pip install` روی شبکهٔ فیلترشده وصل نمی‌شود | از آینه استفاده کنید: `pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple`. |
| دیپلوی خودکار در مرحلهٔ SSH شکست می‌خورد | نام Secretهای GitHub، مقدار `SSH_PORT`، باز بودن پورت ۲۲ در فایروال و قانون sudoers برای `systemctl restart xray-panel.service` را بررسی کنید. |
| پنل صفحهٔ `Just a moment…` یا 403 کلادفلر را نشان می‌دهد | درخواست شبیه ربات دیده شده؛ با مرورگر معمولی باز کنید یا User-Agent مرورگر بفرستید. |

---

## فهرست مستندات

- [`docs/setup-guide.md`](docs/setup-guide.md) — راهنمای گام‌به‌گام VPS برای غیربرنامه‌نویس‌ها: کلید SSH، نصب‌کننده، DNS کلادفلر، HTTPS، Secretهای GitHub و اولین دیپلوی
- [`docs/bale-bot.md`](docs/bale-bot.md) — راهنمای ربات‌های راه‌اندازی پیام‌رسان‌های ایرانی (بله، سروش+، روبیکا): BotFather، استقرار Worker راه‌انداز، حالت وب‌هوک/Polling، جریان‌های `/cloudflare` و `/vps`، پیش‌نیازهای VPS، عیب‌یابی و نکات امنیتی (فارسی)
- [`AI_SETUP_PROMPT.md`](AI_SETUP_PROMPT.md) — پرامت‌های آمادهٔ انگلیسی و فارسی برای دادن به هوش مصنوعی همراه توکن API کلادفلر و استقرار یک‌مرحله‌ای پنل Workers
- [`docs/cloudflare-worker.md`](docs/cloudflare-worker.md) — راهنمای فارسی گام‌به‌گام رلهٔ WebSocket (`worker.js`)
- [`docs/cloudflare-inbounds.md`](docs/cloudflare-inbounds.md) — کدام نوع اینباند پشت ابر نارنجی کار می‌کند
- [`deploy/nginx/README.md`](deploy/nginx/README.md) — vhost برای nginx، گواهی Let's Encrypt / Cloudflare Origin و فایروال
- [`Parsatech0/ip-scanner`](https://github.com/Parsatech0/ip-scanner) — اسکنر همراه آی‌پی تمیز (ویندوز / لینوکس / مک / اندروید) با مستندات انگلیسی و فارسی
- [`README.md`](README.md) — نسخهٔ انگلیسی همین مستند

---

<div dir="rtl" align="center">

ساخته و نگهداری‌شده توسط **Parsatech0** · Xray Panel

</div>
