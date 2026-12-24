<div align="center">

# Xray Panel — AI Setup Prompt

**Give this file (plus your Cloudflare API token) to an AI coding assistant and it will launch / deploy the existing Workers-native panel in this repository for you — no new panel is designed or built.**

> **Important:** this is a **deploy-only** prompt. It tells the AI to bring **this exact panel** online using the files already in the repo (`worker-panel.js` + `deploy/cloudflare/deploy_panel.py`). It explicitly forbids building a new panel, rewriting the code, or creating a different project.

[English](#english) · [فارسی](#فارسی)

</div>

---

<a id="english"></a>
## English

### Before you start

1. Create a **scoped** Cloudflare API token at [dash.cloudflare.com/profile/api-tokens](https://dash.cloudflare.com/profile/api-tokens) → **Create Token** → **Create Custom Token** with these permissions:

   | Scope | Permission |
   |---|---|
   | Account → Workers Scripts | **Edit** |
   | Account → Workers KV Storage | **Edit** |
   | Account → Account Settings | **Read** |

   Your account ID is shown on the Workers overview page (or let the AI look it up from the token). No Zone/DNS permission is needed for `*.workers.dev`.

2. Decide on a **panel name** (usually `xray-panel`) and a **strong password**. Do not reuse the public demo password from the docs.
3. Copy the prompt below, replace the three `<...>` placeholders, and send it to your AI assistant together with access to the repository (or let the AI clone `https://github.com/Parsatech0/xray-panel`).

> **Security:** the API token is a secret. Send it only inside the private AI chat, never commit it to GitHub, never paste it into an issue or public screenshot. The deployment script stores it in the gitignored `.env.cloudflare` file. After setup you can revoke/rotate the token at any time.

### Copy-paste prompt (English)

```text
Your job is ONLY to deploy (bring online) the EXISTING Xray Panel that is
already built in this repository. Do NOT build a new panel, do NOT design or
write a new one, do NOT rewrite or simplify worker-panel.js, and do NOT change
the UI, features or code — everything is already implemented and tested.

Repository: https://github.com/Parsatech0/xray-panel (branch: main)
Existing panel that must be launched: worker-panel.js (the Cloudflare Workers-
native panel — dashboard, inbounds, clients, expiry/quota limits, clean-IP
import from IP Scanner, subscriptions). Deployment script already exists:
deploy/cloudflare/deploy_panel.py

My Cloudflare API token: <PASTE_CLOUDFLARE_API_TOKEN>
Desired panel name: <DESIRED_PANEL_NAME>          (for example: xray-panel)
Desired panel password: <DESIRED_PANEL_PASSWORD>
Repository branch: main

Requirements:
1. Use this repository as-is. If you are already inside a clone, just work in
   it (git pull is fine). Otherwise clone it locally — do not fork, do not
   create a new project/folder, do not write a replacement panel.
2. Check Python 3.11+ and httpx; install only what is missing
   (pip install -r requirements.txt).
3. Never print, echo, log or commit the API token. Never put the token, panel
   password, .env.cloudflare, .wrangler/ or other local secrets into git.
   .env.cloudflare is already gitignored — keep it that way and check with
   `git check-ignore -v .env.cloudflare`.
4. Deploy the existing worker-panel.js with the existing REST script
   deploy/cloudflare/deploy_panel.py:
   - Pass the token via the CLOUDFLARE_API_TOKEN environment variable.
   - Run: python deploy/cloudflare/deploy_panel.py --name "<DESIRED_PANEL_NAME>"
     --password "<DESIRED_PANEL_PASSWORD>"
   - If this deployment already exists, do NOT rotate/delete the KV namespace
     or the saved secrets — reuse the values in .env.cloudflare.
   - Do not use any other deployment method and do not create new files in the
     repository (except the gitignored .env.cloudflare created by the script).
5. Wait for the workers.dev hostname to propagate (retry for up to ~2 minutes
   on 404/500), then verify:
   - GET https://<name>.<subdomain>.workers.dev/health returns ok:true.
   - GET /login shows the existing Xray Panel login page.
   - POST /login with the password returns 302 + a session cookie; GET / loads
     the dashboard with "Xray Edge" or the existing inbounds/clients.
   - If the KV namespace is empty, use the dashboard to create the first
     inbound (name "Xray Edge", protocol VLESS, remote empty = edge mode,
     path /ws) and one client, then verify /sub/<token> returns a base64
     subscription and /sub/<token>/ips?format=json returns HTTP 200.
6. Never overwrite or clear existing KV data. Leave existing inbounds and
   clients untouched and confirm they are still listed.
7. Report back in the language I wrote to you:
   - the panel login URL and password,
   - /health result and login test,
   - subscription / sub-view URL of any client created (or the existing URLs),
   - any error (mask the token with ***).

This is a deployment task only: do not build a new panel, do not write new
code, do not replace worker-panel.js or the deploy script. If something fails,
fix the environment (token, Python, permissions) or report the exact error
instead of creating a different panel. Keep the repo clean (no commits unless
I ask).
```

If the token is rejected, create a new custom token with the three permissions in the table above and try again. If you want a different password later, run `deploy_panel.py --password 'New-Password'` again — the KV namespace and existing users stay in place.

---

<a id="فارسی"></a>
## فارسی

### قبل از شروع

1. در [dash.cloudflare.com/profile/api-tokens](https://dash.cloudflare.com/profile/api-tokens) یک **API Token با دسترسی محدود** بسازید: **Create Token** → **Create Custom Token** با این مجوزها:

   | محدوده | مجوز |
   |---|---|
   | Account → Workers Scripts | **Edit** |
   | Account → Workers KV Storage | **Edit** |
   | Account → Account Settings | **Read** |

   شناسهٔ حساب (Account ID) در صفحهٔ Workers دیده می‌شود، یا بگذارید هوش مصنوعی خودش آن را از روی توکن پیدا کند. برای `*.workers.dev` به مجوز Zone/DNS نیازی نیست.

2. یک **نام پنل** (معمولاً `xray-panel`) و یک **رمز عبور قوی** انتخاب کنید. از رمز عمومی مثال‌های مستندات استفاده نکنید.
3. متن پرامت زیر را کپی کنید، سه جای خالی `<...>` را پر کنید و همراه با دسترسی به مخزن (یا آدرس `https://github.com/Parsatech0/xray-panel` برای clone) به دستیار هوش مصنوعی خود بدهید.

> **نکتهٔ امنیتی:** توکن API یک رمز است. آن را فقط در چت خصوصی هوش مصنوعی بفرستید؛ در گیت‌هاب commit نکنید و در Issue یا اسکرین‌شات عمومی قرار ندهید. اسکریپت استقرار توکن را در فایل `.env.cloudflare` (که در `.gitignore` است) نگه می‌دارد. بعد از راه‌اندازی هر زمان خواستید می‌توانید توکن را باطل یا عوض کنید.

### پرامت آمادهٔ کپی (فارسی)

```text
وظیفهٔ تو فقط راه‌اندازی (آنلاین کردن) همین پنل Xray است که از قبل در این
مخزن ساخته و تست شده است. پنل جدید نساز، از صفر پروژه‌ای درست نکن، کد جدید
ننویس، worker-panel.js را بازنویسی یا ساده‌سازی نکن و رابط کاربری/قابلیت‌ها
را تغییر نده — همه‌چیز از قبل پیاده‌سازی و تست شده است.

مخزن: https://github.com/Parsatech0/xray-panel (شاخه: main)
پنلی که باید راه‌اندازی شود: همان worker-panel.js موجود (پنل بومی Cloudflare
Workers — داشبورد، اینباندها، کاربران، محدودیت انقضا/حجم، ورود آی‌پی تمیز از
IP Scanner و اشتراک‌ها). اسکریپت استقرار هم از قبل موجود است:
deploy/cloudflare/deploy_panel.py

توکن API کلادفلر من: <PASTE_CLOUDFLARE_API_TOKEN>
نام پنل مورد نظر: <DESIRED_PANEL_NAME>        (مثلاً: xray-panel)
رمز عبور مورد نظر پنل: <DESIRED_PANEL_PASSWORD>
شاخهٔ مخزن: main

شرایط:
۱. دقیقاً همین مخزن را همان‌طور که هست استفاده کن. اگر از قبل داخل clone آن
   هستی، همان‌جا کار کن (git pull اشکالی ندارد). وگرنه یک clone محلی بگیر؛
   fork نکن، پروژه/پوشهٔ جدید نساز و پنل جایگزین ننویس.
۲. بررسی کن Python 3.11 یا بالاتر و httpx نصب باشند؛ فقط چیزهای کم را نصب کن
   (pip install -r requirements.txt).
۳. توکن API را هرگز چاپ نکن، در لاگ ننویس و commit نکن. توکن، رمز پنل، فایل
   .env.cloudflare، پوشهٔ .wrangler/ و دیگر اطلاعات محلی را وارد گیت نکن.
   فایل .env.cloudflare از قبل در .gitignore هست — همین‌طور نگهش دار و با
   «git check-ignore -v .env.cloudflare» بررسی کن.
۴. همان worker-panel.js موجود را با همان اسکریپت REST یعنی
   deploy/cloudflare/deploy_panel.py مستقر کن:
   - توکن را از طریق متغیر محیطی CLOUDFLARE_API_TOKEN بده.
   - اجرا کن: python deploy/cloudflare/deploy_panel.py --name "<DESIRED_PANEL_NAME>" --password "<DESIRED_PANEL_PASSWORD>"
   - اگر این استقرار از قبل انجام شده، فضای نام KV و Secretهای ذخیره‌شده را
     عوض/پاک نکن — همان مقادیر .env.cloudflare را دوباره استفاده کن.
   - از روش استقرار دیگری استفاده نکن و فایل جدیدی در مخزن نساز (به‌جز فایل
     .env.cloudflare که خود اسکریپت می‌سازد و در gitignore است).
۵. حدود ۲ دقیقه برای فعال شدن دامنهٔ workers.dev صبر کن (در خطای 404/500
   دوباره تلاش کن) و این موارد را بررسی کن:
   - آدرس GET https://<name>.<subdomain>.workers.dev/health باید ok:true بدهد.
   - صفحهٔ GET /login باید همان صفحهٔ ورود Xray Panel را نشان دهد.
   - ارسال POST /login با رمز پنل باید 302 و کوکی نشست بدهد؛ صفحهٔ / باید
     داشبورد را با «Xray Edge» یا همان اینباندها/کاربران موجود در KV باز کند.
   - اگر KV خالی است، از خود داشبورد اولین اینباند را بساز (نام «Xray Edge»،
     پروتکل VLESS، مقصد خالی = حالت لبه، مسیر /ws) و یک کاربر اضافه کن؛ سپس
     مطمئن شو /sub/<token> اشتراک base64 را برمی‌گرداند و
     /sub/<token>/ips?format=json پاسخ 200 می‌دهد.
۶. داده‌های موجود در KV را هرگز پاک یا بازنویسی نکن. اینباندها و کاربران
   فعلی را دست نزن و فقط تأیید کن که هنوز در فهرست هستند.
۷. در پایان (به همان زبانی که با تو حرف می‌زنم) گزارش بده:
   - آدرس ورود به پنل و رمز عبور،
   - نتیجهٔ /health و آزمون ورود،
   - آدرس اشتراک / صفحهٔ مشاهدهٔ کاربری که ساختی (یا آدرس‌های موجود)،
   - هر خطایی که دیدی (توکن را با *** پنهان کن).

این فقط یک کار «راه‌اندازی» است: پنل جدید نساز، کد جدید ننویس،
worker-panel.js یا اسکریپت استقرار را عوض نکن. اگر چیزی خطا داد، مشکل محیط
(توکن، پایتون، دسترسی‌ها) را حل کن یا خطای دقیق را گزارش بده؛ به‌جای آن پنل
دیگری درست نکن. مخزن را تمیز نگه دار (مگر اینکه بخواهم commit نکن).
```

اگر توکن رد شد، یک توکن سفارشی جدید با همان سه مجوز جدول بالا بسازید و دوباره تلاش کنید. اگر بعداً خواستید رمز پنل را عوض کنید، کافی است دوباره `deploy_panel.py --password 'رمز-جدید'` را اجرا کنید؛ فضای نام KV و کاربران فعلی دست‌نخورده می‌مانند.

---

<div align="center">

Part of [**Parsatech0/xray-panel**](https://github.com/Parsatech0/xray-panel) · see also [README.md](README.md) · [README.fa.md](README.fa.md)

</div>
