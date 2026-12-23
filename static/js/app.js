/* Xray panel — small progressive enhancements (no framework, no build). */
(function () {
    "use strict";

    var doc = document;
    var root = doc.documentElement;
    var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    /* ------------------------------------------------------------- toast */
    var toastEl = doc.getElementById("toast");
    var toastTimer = null;
    function toast(message, kind) {
        if (!toastEl) return;
        toastEl.textContent = message;
        toastEl.className = "toast is-visible" + (kind ? " toast-" + kind : "");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { toastEl.className = "toast"; }, 2400);
    }

    /* -------------------------------------------------------------- copy */
    function fallbackCopy(text) {
        var area = doc.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        doc.body.appendChild(area);
        area.select();
        var ok = false;
        try { ok = doc.execCommand("copy"); } catch (e) { ok = false; }
        doc.body.removeChild(area);
        return ok;
    }

    function copyText(text) {
        if (navigator.clipboard && window.isSecureContext) {
            return navigator.clipboard.writeText(text).then(
                function () { return true; },
                function () { return fallbackCopy(text); }
            );
        }
        return Promise.resolve(fallbackCopy(text));
    }

    doc.addEventListener("click", function (event) {
        var copyBtn = event.target.closest && event.target.closest("[data-copy]");
        if (copyBtn) {
            var value = copyBtn.getAttribute("data-copy") || "";
            var original = copyBtn.textContent;
            copyText(value).then(function (ok) {
                if (!ok) { toast("کپی نشد؛ متن را دستی انتخاب کنید.", "bad"); return; }
                copyBtn.classList.add("is-copied");
                copyBtn.textContent = "کپی شد ✓";
                toast("در کلیپ‌بورد کپی شد", "ok");
                setTimeout(function () {
                    copyBtn.classList.remove("is-copied");
                    copyBtn.textContent = original;
                }, 1600);
            });
            return;
        }

        var allBtn = event.target.closest && event.target.closest("[data-copy-all]");
        if (allBtn) {
            var scope = doc.querySelector(allBtn.getAttribute("data-copy-all") || "");
            if (!scope) return;
            var lines = [];
            scope.querySelectorAll("[data-copy]").forEach(function (el) {
                lines.push(el.getAttribute("data-copy"));
            });
            copyText(lines.join("\n")).then(function (ok) {
                toast(ok ? lines.length + " آی‌پی کپی شد" : "کپی نشد", ok ? "ok" : "bad");
            });
        }
    });

    /* ------------------------------------------------------------- theme */
    var THEMES = ["teal", "violet", "ocean", "amber", "lime"];
    var THEME_LABELS = {
        teal: "فیروزه‌ای",
        violet: "بنفش",
        ocean: "اقیانوس",
        amber: "کهربایی",
        lime: "لیمویی"
    };

    function currentTheme() {
        var theme = root.dataset.theme || "teal";
        return THEMES.indexOf(theme) === -1 ? "teal" : theme;
    }

    var themeBtn = doc.getElementById("theme-toggle");
    if (themeBtn) {
        themeBtn.addEventListener("click", function () {
            var next = THEMES[(THEMES.indexOf(currentTheme()) + 1) % THEMES.length];
            root.dataset.theme = next;
            try { localStorage.setItem("panel-theme", next); } catch (e) { /* private mode */ }
            themeBtn.classList.remove("is-spinning");
            void themeBtn.offsetWidth;
            themeBtn.classList.add("is-spinning");
            toast("تم رنگی: " + THEME_LABELS[next]);
        });
    }

    /* -------------------------------------------------------------- ping */
    var pingBtn = doc.getElementById("ping-all");
    var pingBadges = doc.querySelectorAll("[data-ping]");

    function runPing(announce) {
        if (!pingBtn || pingBtn.disabled) return;
        var base = window.location.pathname.replace(/\/+$/, "");
        var url = base + "/" + (pingBtn.getAttribute("data-ping-url") || "ping");

        pingBtn.disabled = true;
        pingBtn.classList.add("is-loading");
        pingBadges.forEach(function (badge) {
            badge.dataset.state = "waiting";
            badge.textContent = "…";
        });

        fetch(url, { headers: { accept: "application/json" }, credentials: "same-origin" })
            .then(function (response) {
                if (!response.ok) throw new Error("http " + response.status);
                return response.json();
            })
            .then(function (data) {
                var results = data.results || {};
                pingBadges.forEach(function (badge) {
                    var result = results[badge.getAttribute("data-ping")];
                    if (!result || !result.ok) {
                        badge.dataset.state = "bad";
                        badge.textContent = "بدون پاسخ";
                        return;
                    }
                    badge.dataset.state = "ok";
                    badge.textContent = result.ms + " ms";
                    badge.style.setProperty(
                        "--fill",
                        Math.min(100, Math.max(8, 100 - Number(result.ms) / 6)) + "%"
                    );
                });
                if (announce) toast("پینگ به‌روزرسانی شد", "ok");
            })
            .catch(function () {
                pingBadges.forEach(function (badge) {
                    badge.dataset.state = "idle";
                    badge.textContent = "تست نشده";
                });
                if (announce) toast("بررسی پینگ ناموفق بود", "bad");
            })
            .finally(function () {
                pingBtn.disabled = false;
                pingBtn.classList.remove("is-loading");
            });
    }

    if (pingBtn) {
        pingBtn.addEventListener("click", function () { runPing(true); });
        // Fill the badges once automatically so the page never shows dead pills.
        setTimeout(function () { runPing(false); }, 650);
    }

    /* ----------------------------------------------------------- count-up */
    if (!reduced) {
        doc.querySelectorAll('[id^="stat-"]').forEach(function (el) {
            if (el.children.length) return;
            var raw = el.textContent.trim();
            if (!/^\d+(\.\d+)?$/.test(raw)) return;
            var target = parseFloat(raw);
            if (!isFinite(target) || target <= 0) return;
            var decimals = raw.indexOf(".") !== -1 ? 1 : 0;
            var started = null;
            function step(now) {
                if (started === null) started = now;
                var progress = Math.min(1, (now - started) / 750);
                var eased = 1 - Math.pow(1 - progress, 3);
                el.textContent = (target * eased).toFixed(decimals);
                if (progress < 1) requestAnimationFrame(step);
                else el.textContent = target.toFixed(decimals);
            }
            requestAnimationFrame(step);
        });
    }

    /* ------------------------------------------------ cursor spotlight */
    if (!reduced && window.matchMedia && window.matchMedia("(pointer: fine)").matches) {
        var frame = null;
        doc.addEventListener("pointermove", function (event) {
            if (frame) return;
            frame = requestAnimationFrame(function () {
                frame = null;
                doc.body.style.setProperty("--mx", event.clientX + "px");
                doc.body.style.setProperty("--my", event.clientY + "px");
            });
        }, { passive: true });
    }

    /* -------------------------------------- keep the active tab in view */
    var activeNav = doc.querySelector(".nav-item.active");
    if (activeNav && activeNav.scrollIntoView) {
        try { activeNav.scrollIntoView({ block: "nearest", inline: "center" }); } catch (e) { /* old browser */ }
    }
})();
