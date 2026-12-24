<div align="center">

# Xray Panel — AI Setup Prompt

**Give this file (plus your Cloudflare API token) to an AI coding assistant and it will deploy the Workers-native panel for you.**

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
You are deploying the Cloudflare Workers-native panel from the repository
https://github.com/Parsatech0/xray-panel for me. I am not a programmer — do the
whole setup yourself, step by step, and tell me what you are doing in simple words.

My Cloudflare API token: <PASTE_CLOUDFLARE_API_TOKEN>
Desired panel name: <DESIRED_PANEL_NAME>          (for example: xray-panel)
Desired panel password: <DESIRED_PANEL_PASSWORD>
Repository branch: main

Requirements:
1. Work in a local clone of the repository (do not fork it unless needed).
2. Check that Python 3.11+ and httpx are available; if not, install what is
   needed (pip install -r requirements.txt).
3. Never print, echo, log or commit the API token. Never put the token, the
   panel password, .env.cloudflare, .wrangler/ or other local secrets into git.
   .env.cloudflare is already gitignored — keep it that way and verify with
   `git check-ignore -v .env.cloudflare`.
4. Deploy using the REST script in deploy/cloudflare/deploy_panel.py:
   - Prefer passing the token via the CLOUDFLARE_API_TOKEN environment variable.
   - Run it with --name "<DESIRED_PANEL_NAME>" and
     --password "<DESIRED_PANEL_PASSWORD>".
   - Do NOT rotate the KV namespace or the secrets if this is an existing
     deployment (reuse the saved .env.cloudflare values).
5. After deploying, wait for the workers.dev hostname to propagate (retry for
   up to ~2 minutes on 404/500) and verify:
   - GET https://<name>.<subdomain>.workers.dev/health returns ok:true.
   - GET /login shows the Xray Panel login page.
   - POST /login with the panel password returns 302 and a session cookie;
     the dashboard loads at / and contains "Xray Edge" (or the existing
     inbounds/clients if the KV already had data).
   - If the KV namespace is empty, create the first inbound on the dashboard
     (name "Xray Edge", protocol VLESS, remote empty = edge mode, path /ws)
     and one test client, then verify /sub/<token> returns a base64
     subscription and /sub/<token>/ips?format=json returns HTTP 200.
6. Do not overwrite existing KV data. If inbounds or clients already exist,
   leave them untouched and just confirm they are still listed.
7. Report back to me at the end (in the language I wrote to you):
   - the panel login URL and password,
   - the result of /health and the login test,
   - the subscription / sub-view URL of any client you created (or the URLs
     that already exist),
   - any error message you hit (mask the token with ***).

Never invent a different deployment method, never deploy with wrangler if the
REST script works, and never disable the password check. Keep the repository
clean (only report `git status` if asked).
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
لطفاً پنل بومی Cloudflare Workers را از مخزن
https://github.com/Parsatech0/xray-panel برای من مستقر کن. من برنامه‌نویس
نیستم؛ کل مراحل راه‌اندازی را خودت انجام بده و کارهایی که می‌کنی را ساده
برایم توضیح بده.

توکن API کلادفلر من: <PASTE_CLOUDFLARE_API_TOKEN>
نام پنل مورد نظر: <DESIRED_PANEL_NAME>        (مثلاً: xray-panel)
رمز عبور مورد نظر پنل: <DESIRED_PANEL_PASSWORD>
شاخهٔ مخزن: main

شرایط:
۱. روی یک clone محلی از مخزن کار کن (مگر لازم باشد، fork نکن).
۲. بررسی کن Python 3.11 یا بالاتر و کتابخانهٔ httpx نصب باشند؛ اگر نبودند
   نصبشان کن (pip install -r requirements.txt).
۳. توکن API را هرگز چاپ نکن، در لاگ ننویس و commit نکن. توکن، رمز پنل،
   فایل .env.cloudflare، پوشهٔ .wrangler/ و دیگر اطلاعات محلی را وارد گیت
   نکن. فایل .env.cloudflare از قبل در .gitignore هست — همین‌طور نگهش دار و
   با «git check-ignore -v .env.cloudflare» بررسی کن.
۴. استقرار را با اسکریپت REST یعنی deploy/cloudflare/deploy_panel.py انجام بده:
   - ترجیحاً توکن را از طریق متغیر محیطی CLOUDFLARE_API_TOKEN بده.
   - اسکریپت را با ‎--name "<DESIRED_PANEL_NAME>"‎ و
     ‎--password "<DESIRED_PANEL_PASSWORD>"‎ اجرا کن.
   - اگر این استقرار قبلاً انجام شده، فضای نام KV و Secretها را عوض نکن
     (مقادیر ذخیره‌شده در .env.cloudflare را دوباره استفاده کن).
۵. بعد از استقرار، حدود ۲ دقیقه برای فعال شدن دامنهٔ workers.dev صبر کن
   (در صورت خطای 404/500 دوباره تلاش کن) و این موارد را بررسی کن:
   - آدرس GET https://<name>.<subdomain>.workers.dev/health باید ok:true
     برگرداند.
   - صفحهٔ GET /login باید صفحهٔ ورود Xray Panel را نشان دهد.
   - ارسال POST /login با رمز پنل باید 302 و کوکی نشست بدهد؛ داشبورد در /
     باز شود و «Xray Edge» (یا اینباندها/کاربران موجود در KV) را نشان دهد.
   - اگر KV خالی است، اولین اینباند را در داشبورد بساز (نام «Xray Edge»،
     پروتکل VLESS، مقصد خالی = حالت لبه، مسیر /ws) و یک کاربر آزمایشی
     اضافه کن؛ سپس مطمئن شو /sub/<token> اشتراک base64 را برمی‌گرداند و
     /sub/<token>/ips?format=json پاسخ 200 می‌دهد.
۶. داده‌های موجود در KV را پاک یا بازنویسی نکن. اگر اینباند یا کاربری از قبل
   وجود دارد، دستشان نزن و فقط تأیید کن که هنوز در فهرست هستند.
۷. در پایان (به همان زبانی که با تو حرف می‌زنم) این‌ها را به من گزارش بده:
   - آدرس ورود به پنل و رمز عبور،
   - نتیجهٔ /health و آزمون ورود،
   - آدرس اشتراک / صفحهٔ مشاهدهٔ کاربری که ساختی (یا آدرس‌های موجود)،
   - هر خطایی که دیدی (توکن را با *** پنهان کن).

هرگز روش استقرار دیگری اختراع نکن، تا وقتی اسکریپت REST کار می‌کند با
wrangler مستقر نکن و بررسی رمز عبور را غیرفعال نکن. مخزن را تمیز نگه دار
(فقط اگر خواستم خروجی git status را گزارش کن).
```

اگر توکن رد شد، یک توکن سفارشی جدید با همان سه مجوز جدول بالا بسازید و دوباره تلاش کنید. اگر بعداً خواستید رمز پنل را عوض کنید، کافی است دوباره `deploy_panel.py --password 'رمز-جدید'` را اجرا کنید؛ فضای نام KV و کاربران فعلی دست‌نخورده می‌مانند.

---

<div align="center">

Part of [**Parsatech0/xray-panel**](https://github.com/Parsatech0/xray-panel) · see also [README.md](README.md) · [README.fa.md](README.fa.md)

</div>
