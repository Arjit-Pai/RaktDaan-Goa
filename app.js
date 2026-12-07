/**
 * RaktDaan Goa (raktdaan.in) — Production Application Controller
 * Handles SPA routing, Pinned Home QR/NFC Digi-Card, Smart Blood Compatibility Matrix,
 * 6-hour auto-expiring online status, server-side PIN RPCs, abuse reporting, and Hospital QR portal.
 */
(function (global) {
  const state = {
    route: "find",
    bloodGroup: "ALL",
    city: "ALL",
    hospital: "ALL",
    includeOffline: false,
    showCompatibleMode: false,
    pinnedDismissed: false,
    donors: [],
    hospitals: [],
    donorLoadError: "",
    activeDonor: null,
    scannedDonor: null
  };

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showBoxMessage(el, msg, type) {
    el.textContent = msg;
    el.classList.remove(
      "hidden",
      "bg-[#4CAF50]/15",
      "text-[#4CAF50]",
      "border-[#4CAF50]/35",
      "bg-[#D32F2F]/15",
      "text-[#EF9A9A]",
      "border-[#D32F2F]/35",
      "border"
    );
    el.classList.add("border");
    if (type === "success") {
      el.classList.add("bg-[#4CAF50]/15", "text-[#4CAF50]", "border-[#4CAF50]/35");
    } else {
      el.classList.add("bg-[#D32F2F]/15", "text-[#EF9A9A]", "border-[#D32F2F]/35");
    }
  }

  // ---------------------------------------------------------------------------
  // Routing & Navigation
  // ---------------------------------------------------------------------------
  function setRoute(route, updateHash = true) {
    const valid = ["find", "register", "dashboard", "hospitals", "eligibility", "scanner"];
    const target = valid.includes(route) ? route : "find";
    state.route = target;

    if (target !== "scanner" && global.RaktDaanQR && global.RaktDaanQR.isScannerRunning()) {
      global.RaktDaanQR.stopCameraScanner();
      resetScannerButtons();
    }

    document.querySelectorAll("[data-view]").forEach((el) => {
      el.classList.toggle("hidden", el.getAttribute("data-view") !== target);
    });

    document.querySelectorAll("[data-nav]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-nav") === target);
    });

    if (updateHash) {
      history.replaceState(null, "", `#${target}`);
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function initRouting() {
    document.querySelectorAll("[data-nav]").forEach((btn) => {
      btn.addEventListener("click", () => setRoute(btn.getAttribute("data-nav")));
    });
    document.querySelectorAll("[data-goto]").forEach((btn) => {
      btn.addEventListener("click", () => setRoute(btn.getAttribute("data-goto")));
    });
    window.addEventListener("hashchange", () => {
      const h = location.hash.replace("#", "").trim();
      if (h) setRoute(h, false);
    });

    const initialHash = location.hash.replace("#", "").trim();
    setRoute(initialHash || "find", false);
  }

  // ---------------------------------------------------------------------------
  // Pinned "My Digi-Card" on Home
  // ---------------------------------------------------------------------------
  function initPinnedHomeCard() {
    $("btn-pinned-dismiss").addEventListener("click", () => {
      state.pinnedDismissed = true;
      $("home-pinned-digicard").classList.add("hidden");
    });

    $("btn-pinned-download-png").addEventListener("click", async () => {
      const card = $("home-pinned-card-mount").querySelector("#pinned-digi-card-capture");
      if (card && state.activeDonor) {
        await global.RaktDaanQR.downloadDigiCardPng(card, state.activeDonor.id);
      }
    });

    $("btn-pinned-write-nfc").addEventListener("click", async () => {
      if (!state.activeDonor) return;
      const fb = $("pinned-nfc-feedback");
      showBoxMessage(fb, "Hold an NTAG213 NFC sticker near the back of your Android phone...", "success");
      try {
        const url = await global.RaktDaanQR.writeNfcTag(state.activeDonor);
        showBoxMessage(fb, `NFC tag written successfully! Encoded: ${url}`, "success");
      } catch (err) {
        showBoxMessage(fb, `NFC write failed: ${err.message}`, "error");
      }
    });

    $("btn-pinned-toggle-online").addEventListener("click", async () => {
      if (!state.activeDonor) return;
      const core = global.RaktDaanCore;
      const cd = core.evaluateCooldown(state.activeDonor.last_donated_at);
      if (cd.inCooldown) return;

      if (!global.RaktDaanDB.getSessionPin()) {
        setRoute("dashboard");
        return;
      }

      const fb = $("pinned-nfc-feedback");
      fb.classList.add("hidden");
      const win = core.getOnlineWindowRemaining(state.activeDonor);
      const goOnline = !(state.activeDonor.is_online && win.active);
      try {
        const updated = await global.RaktDaanDB.toggleDonorOnline(state.activeDonor.id, goOnline);
        state.activeDonor = updated;
        await refreshDonorsOnly();
        renderPinnedHomeCard();
        await renderDashboardState();
      } catch (err) {
        showBoxMessage(fb, err.message, "error");
      }
    });
  }

  function renderPinnedHomeCard() {
    const wrap = $("home-pinned-digicard");
    if (!state.activeDonor || state.pinnedDismissed) {
      wrap.classList.add("hidden");
      return;
    }

    const donor = state.activeDonor;
    const core = global.RaktDaanCore;
    const cd = core.evaluateCooldown(donor.last_donated_at);
    const win = core.getOnlineWindowRemaining(donor);

    wrap.classList.remove("hidden");
    global.RaktDaanQR.mountDigiCard($("home-pinned-card-mount"), donor, {
      cardId: "pinned-digi-card-capture"
    });
    $("pinned-verify-link").setAttribute("href", core.buildLocalVerifyHref(donor.id));

    const nfcBtn = $("btn-pinned-write-nfc");
    if (global.RaktDaanQR.isWebNfcSupported()) {
      nfcBtn.classList.remove("hidden");
    } else {
      nfcBtn.classList.add("hidden");
    }

    const titleEl = $("pinned-online-title");
    const subEl = $("pinned-online-sub");
    const toggleBtn = $("btn-pinned-toggle-online");
    const hasSessionPin = Boolean(global.RaktDaanDB.getSessionPin());

    if (cd.inCooldown) {
      titleEl.innerHTML = `<span class="text-[#EF9A9A]">Locked Offline — 90-Day Cooldown</span>`;
      subEl.textContent = `Unlocks on ${cd.unlockDateFormatted} (${cd.daysRemaining} days left).`;
      toggleBtn.disabled = true;
      toggleBtn.textContent = "Cooldown Locked";
      toggleBtn.className = "tap-target px-4 py-2.5 rounded-xl font-bold text-xs bg-[#222222] text-[#888888] border border-white/10 cursor-not-allowed shrink-0";
    } else if (!hasSessionPin) {
      titleEl.innerHTML = `<span class="text-[#E8E8E8]">PIN Verification Required to Toggle</span>`;
      subEl.textContent = "Your Digi-Card is cached offline. Enter your 4-digit PIN in Dashboard to toggle status.";
      toggleBtn.disabled = false;
      toggleBtn.textContent = "Unlock w/ PIN";
      toggleBtn.className = "tap-target px-4 py-2.5 rounded-xl font-bold text-xs bg-[#D32F2F] hover:bg-[#B71C1C] text-white shrink-0";
    } else if (donor.is_online && win.active) {
      titleEl.innerHTML = `<span class="text-[#4CAF50]">Online Now (${escapeHtml(win.label)})</span>`;
      subEl.textContent = "Auto-expires after 6 hours to prevent stale listings.";
      toggleBtn.disabled = false;
      toggleBtn.textContent = "Go Offline";
      toggleBtn.className = "tap-target px-4 py-2.5 rounded-xl font-bold text-xs bg-[#555555]/40 hover:bg-[#555555]/60 text-white border border-white/15 shrink-0";
    } else {
      titleEl.innerHTML = `<span class="text-[#888888]">${win.expired ? "6-Hour Window Expired" : "Currently Offline"}</span>`;
      subEl.textContent = "Tap to appear Online to Goa seekers for the next 6 hours.";
      toggleBtn.disabled = false;
      toggleBtn.textContent = "Go Online (6h)";
      toggleBtn.className = "tap-target px-4 py-2.5 rounded-xl font-bold text-xs bg-[#4CAF50] hover:bg-[#43a047] text-[#0D0D0D] shrink-0";
    }
  }

  // ---------------------------------------------------------------------------
  // Populate Static Selectors & Eligibility Checklist
  // ---------------------------------------------------------------------------
  function populateStaticSelectors() {
    const cfg = global.RaktDaanConfig;

    const pillsWrap = $("blood-group-pills");
    cfg.BLOOD_GROUPS.forEach((bg) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("data-bg", bg);
      btn.className = "bg-pill px-3.5 py-2 rounded-xl font-display font-bold text-sm";
      btn.textContent = bg;
      pillsWrap.appendChild(btn);
    });

    pillsWrap.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-bg]");
      if (!btn) return;
      state.bloodGroup = btn.getAttribute("data-bg");
      state.showCompatibleMode = false;
      pillsWrap.querySelectorAll("[data-bg]").forEach((b) => {
        b.classList.toggle("active", b.getAttribute("data-bg") === state.bloodGroup);
      });
      renderFindBloodResults();
      updateUrgentWhatsAppLink();
    });

    const regBg = $("reg-blood-group");
    cfg.BLOOD_GROUPS.forEach((bg) => {
      const opt = document.createElement("option");
      opt.value = bg;
      opt.textContent = bg;
      regBg.appendChild(opt);
    });

    ["filter-city", "reg-city", "dash-edit-city"].forEach((id) => {
      const sel = $(id);
      cfg.GOA_CITIES.forEach((city) => {
        const opt = document.createElement("option");
        opt.value = city;
        opt.textContent = city;
        sel.appendChild(opt);
      });
    });

    const eligGrid = $("eligibility-grid");
    eligGrid.innerHTML = cfg.ELIGIBILITY_CRITERIA.map(
      (item, idx) => `
      <label class="flex items-start gap-3.5 rounded-2xl bg-[#161616] border border-white/10 hover:border-[#D32F2F]/50 p-4 cursor-pointer transition">
        <input type="checkbox" data-elig-item="${item.id}" class="mt-0.5 w-5 h-5 accent-[#4CAF50] shrink-0" />
        <div>
          <div class="text-xs font-bold uppercase tracking-wider text-[#EF9A9A]">0${idx + 1}. ${escapeHtml(item.label)}</div>
          <div class="text-sm font-medium text-[#E8E8E8] mt-0.5">${escapeHtml(item.requirement)}</div>
        </div>
      </label>
    `
    ).join("");

    eligGrid.addEventListener("change", () => {
      const checked = eligGrid.querySelectorAll("input[data-elig-item]:checked").length;
      $("elig-checked-count").textContent = String(checked);
    });

    $("btn-elig-proceed").addEventListener("click", () => {
      $("reg-eligibility-check").checked = true;
      setRoute("register");
    });
  }

  function populateHospitalSelectors() {
    const uniqueHospitals = Array.from(new Set(state.hospitals.map((h) => h.name)));

    const filterHosp = $("filter-hospital");
    filterHosp.innerHTML = `<option value="ALL">Any Goa Hospital / Blood Bank</option>`;
    uniqueHospitals.forEach((name) => {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name;
      filterHosp.appendChild(opt);
    });

    ["reg-hospital", "dash-edit-hospital"].forEach((id) => {
      const sel = $(id);
      sel.innerHTML = "";
      uniqueHospitals.forEach((name) => {
        const opt = document.createElement("option");
        opt.value = name;
        opt.textContent = name;
        sel.appendChild(opt);
      });
      const flexOpt = document.createElement("option");
      flexOpt.value = "Flexible (Any Goa Blood Bank)";
      flexOpt.textContent = "Flexible (Any Goa Blood Bank)";
      sel.appendChild(flexOpt);
    });

    const hospCityFilter = $("hosp-city-filter");
    const cities = Array.from(new Set(state.hospitals.map((h) => h.city)));
    hospCityFilter.innerHTML = `<option value="ALL">All Goa Centres</option>`;
    cities.forEach((c) => {
      const opt = document.createElement("option");
      opt.value = c;
      opt.textContent = c;
      hospCityFilter.appendChild(opt);
    });
  }

  // ---------------------------------------------------------------------------
  // View 1: Zero-Login Seeker Search & Compatibility Matrix
  // ---------------------------------------------------------------------------
  function initFindBloodListeners() {
    $("filter-city").addEventListener("change", (e) => {
      state.city = e.target.value;
      state.showCompatibleMode = false;
      renderFindBloodResults();
      updateUrgentWhatsAppLink();
    });

    $("filter-hospital").addEventListener("change", (e) => {
      state.hospital = e.target.value;
      state.showCompatibleMode = false;
      renderFindBloodResults();
      updateUrgentWhatsAppLink();
    });

    $("filter-include-offline").addEventListener("change", (e) => {
      state.includeOffline = e.target.checked;
      renderFindBloodResults();
    });

    $("btn-show-compatible").addEventListener("click", () => {
      state.showCompatibleMode = true;
      renderFindBloodResults();
    });

    $("btn-reset-filters").addEventListener("click", () => {
      state.bloodGroup = "ALL";
      state.city = "ALL";
      state.hospital = "ALL";
      state.includeOffline = false;
      state.showCompatibleMode = false;
      $("filter-city").value = "ALL";
      $("filter-hospital").value = "ALL";
      $("filter-include-offline").checked = false;
      $("blood-group-pills").querySelectorAll("[data-bg]").forEach((b) => {
        b.classList.toggle("active", b.getAttribute("data-bg") === "ALL");
      });
      renderFindBloodResults();
      updateUrgentWhatsAppLink();
    });

    $("urgent-contact-phone").addEventListener("input", updateUrgentWhatsAppLink);

    $("donor-results-grid").addEventListener("click", async (e) => {
      const reportBtn = e.target.closest("[data-report-donor]");
      if (reportBtn) {
        const donorId = reportBtn.getAttribute("data-report-donor");
        try {
          await global.RaktDaanDB.reportDonor(donorId);
          await refreshDonorsOnly();
        } catch (err) {
          reportBtn.textContent = err.message;
          reportBtn.disabled = true;
        }
        return;
      }

      const actionBtn = e.target.closest("[data-action][data-donor-id]");
      if (!actionBtn) return;
      const action = actionBtn.getAttribute("data-action");
      const donorId = actionBtn.getAttribute("data-donor-id");
      const origLabel = actionBtn.textContent.trim();
      actionBtn.disabled = true;
      actionBtn.textContent = "Connecting...";

      try {
        const phone = await global.RaktDaanDB.getDonorContact(donorId);
        if (action === "call") {
          window.location.href = global.RaktDaanCore.buildTelHref(phone);
        } else if (action === "whatsapp") {
          const donor = state.donors.find((d) => d.id === donorId) || { id: donorId };
          const waHref = global.RaktDaanCore.buildDonorWhatsAppHref(
            donor,
            { city: state.city !== "ALL" ? state.city : donor.city },
            phone
          );
          const popup = window.open(waHref, "_blank", "noopener,noreferrer");
          if (!popup) window.location.href = waHref;
        }
        actionBtn.textContent = origLabel;
        actionBtn.disabled = false;
      } catch (err) {
        actionBtn.textContent = err.message || "Unavailable";
        setTimeout(() => {
          actionBtn.textContent = origLabel;
          actionBtn.disabled = false;
        }, 2500);
      }
    });
  }

  function updateUrgentWhatsAppLink() {
    const href = global.RaktDaanCore.buildUrgentBroadcastHref({
      bloodGroup: state.bloodGroup,
      city: state.city,
      hospital: state.hospital,
      contactPhone: $("urgent-contact-phone").value.trim()
    });
    $("btn-urgent-whatsapp").setAttribute("href", href);
  }

  function renderHeroStats() {
    const core = global.RaktDaanCore;
    const onlineCount = state.donors.filter((d) => core.isDonorAvailable(d)).length;
    $("stat-online-donors").textContent = state.donorLoadError ? "--" : String(onlineCount);
    $("stat-total-donors").textContent = state.donorLoadError ? "--" : String(state.donors.length);
    $("stat-hospitals").textContent = String(state.hospitals.length);
  }

  function renderFindBloodResults() {
    const core = global.RaktDaanCore;
    const grid = $("donor-results-grid");
    const summary = $("results-summary");
    const urgentBox = $("urgent-broadcast-box");
    const compatBanner = $("compatibility-banner");

    if (state.donorLoadError) {
      compatBanner.classList.add("hidden");
      summary.innerHTML = `<span class="text-[#EF9A9A] font-semibold">Live Donor Feed Unavailable</span>`;
      grid.innerHTML = `
        <div class="md:col-span-2 rounded-2xl bg-[#0D0D0D] border border-[#D32F2F]/40 p-6 text-center space-y-2">
          <div class="font-display text-base font-bold text-[#EF9A9A]">${escapeHtml(state.donorLoadError)}</div>
          <p class="text-xs text-[#888888]">Use Urgent WhatsApp Broadcast below or check the Goa Blood Bank Directory while live connection is restored.</p>
        </div>
      `;
      return;
    }

    const matchesLocation = (d) => {
      if (state.city !== "ALL" && d.city.toLowerCase() !== state.city.toLowerCase()) return false;
      if (state.hospital !== "ALL" && d.preferred_hospital !== state.hospital) return false;
      return true;
    };

    const exactFiltered = state.donors.filter((d) => {
      if (state.bloodGroup !== "ALL" && d.blood_group !== state.bloodGroup) return false;
      if (!matchesLocation(d)) return false;
      if (!state.includeOffline && !core.isDonorAvailable(d)) return false;
      return true;
    });

    const exactOnlineCount = exactFiltered.filter((d) => core.isDonorAvailable(d)).length;

    let displayList = exactFiltered;
    let compatibleGroups = [];
    if (state.bloodGroup !== "ALL" && exactOnlineCount === 0) {
      compatibleGroups = core.getCompatibleDonorGroups(state.bloodGroup).filter((g) => g !== state.bloodGroup);
      const compatOnline = state.donors.filter(
        (d) => compatibleGroups.includes(d.blood_group) && matchesLocation(d) && core.isDonorAvailable(d)
      );

      if (compatOnline.length > 0 && !state.showCompatibleMode) {
        compatBanner.classList.remove("hidden");
        $("compat-banner-title").textContent = `0 exact ${state.bloodGroup} online — ${compatOnline.length} compatible donor(s) ready!`;
        $("compat-banner-desc").textContent = `${state.bloodGroup} patients can safely receive ${compatibleGroups.join(", ")} blood. Tap to view compatible donors.`;
      } else {
        compatBanner.classList.add("hidden");
      }

      if (state.showCompatibleMode) {
        displayList = state.donors.filter((d) => {
          if (!compatibleGroups.includes(d.blood_group)) return false;
          if (!matchesLocation(d)) return false;
          if (!state.includeOffline && !core.isDonorAvailable(d)) return false;
          return true;
        });
      }
    } else {
      compatBanner.classList.add("hidden");
    }

    displayList.sort((a, b) => Number(core.isDonorAvailable(b)) - Number(core.isDonorAvailable(a)));

    const onlineMatchCount = displayList.filter((d) => core.isDonorAvailable(d)).length;
    summary.innerHTML = state.showCompatibleMode
      ? `<span class="text-[#4CAF50] font-bold">${onlineMatchCount}</span> compatible donor(s) for ${escapeHtml(state.bloodGroup)} (${compatibleGroups.join(", ")})`
      : `<span class="text-[#4CAF50] font-bold">${onlineMatchCount}</span> available right now${state.includeOffline ? ` (${displayList.length} total matching)` : ""}`;

    if (onlineMatchCount === 0) {
      urgentBox.classList.add("ring-2", "ring-[#D32F2F]");
    } else {
      urgentBox.classList.remove("ring-2", "ring-[#D32F2F]");
    }

    if (displayList.length === 0) {
      grid.innerHTML = `
        <div class="md:col-span-2 rounded-2xl bg-[#0D0D0D] border border-dashed border-[#D32F2F]/50 p-6 text-center space-y-3">
          <div class="font-display text-lg font-bold text-[#EF9A9A]">No Online Donors Match This Filter Right Now</div>
          <p class="text-xs text-[#888888] max-w-md mx-auto">
            Try switching City to "All Goa Cities" or tap <strong>Urgent WhatsApp Broadcast</strong> below to alert Goa emergency groups immediately.
          </p>
        </div>
      `;
      return;
    }

    grid.innerHTML = displayList
      .map((donor) => {
        const cd = core.evaluateCooldown(donor.last_donated_at);
        const win = core.getOnlineWindowRemaining(donor);
        const available = core.isDonorAvailable(donor);
        const alreadyFlagged = global.RaktDaanDB.hasReportedDonor(donor.id);

        const statusBadge = available
          ? `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#4CAF50]/15 border border-[#4CAF50]/40 text-[#4CAF50] text-[11px] font-bold">
               <span class="w-2 h-2 rounded-full bg-[#4CAF50] pulse-online"></span>
               ONLINE · ${escapeHtml(win.label)}
             </span>`
          : cd.inCooldown
            ? `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#D32F2F]/15 border border-[#D32F2F]/40 text-[#EF9A9A] text-[11px] font-bold">
                 <span class="w-2 h-2 rounded-full bg-[#D32F2F]"></span>
                 COOLDOWN (${cd.daysRemaining}d left)
               </span>`
            : `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#555555]/25 border border-[#555555]/50 text-[#888888] text-[11px] font-bold">
                 <span class="w-2 h-2 rounded-full bg-[#555555]"></span>
                 ${win.expired ? "WINDOW EXPIRED" : "OFFLINE"}
               </span>`;

        const actionButtons = available
          ? `
            <div class="grid grid-cols-2 gap-2.5 pt-2">
              <button type="button" data-action="call" data-donor-id="${escapeHtml(donor.id)}"
                class="tap-target inline-flex items-center justify-center gap-2 rounded-xl bg-[#D32F2F] hover:bg-[#B71C1C] text-white font-bold text-sm transition">
                Call Donor
              </button>
              <button type="button" data-action="whatsapp" data-donor-id="${escapeHtml(donor.id)}"
                class="tap-target inline-flex items-center justify-center gap-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5a] text-[#0D0D0D] font-bold text-sm transition">
                WhatsApp
              </button>
            </div>
          `
          : `
            <div class="pt-2 text-xs text-[#888888] bg-[#161616] border border-white/5 rounded-xl px-3 py-2.5">
              ${cd.inCooldown ? `Protected by 90-day medical recovery until ${escapeHtml(cd.unlockDateFormatted)}.` : "Donor is currently offline or their 6-hour online window expired."}
            </div>
          `;

        return `
          <article class="rounded-2xl bg-[#0D0D0D] border ${available ? "border-white/15" : "border-white/5 opacity-75"} p-4 sm:p-5 flex flex-col justify-between gap-3.5">
            <div class="flex items-start justify-between gap-3">
              <div class="space-y-1">
                <div class="flex items-center gap-2 flex-wrap">
                  <h3 class="font-bold text-base text-[#E8E8E8]">${escapeHtml(donor.full_name)}</h3>
                  <span class="text-[11px] font-mono text-[#EF9A9A]">${escapeHtml(donor.id)}</span>
                  ${state.showCompatibleMode ? `<span class="px-2 py-0.5 rounded bg-[#4CAF50]/15 text-[#4CAF50] text-[10px] font-bold">COMPATIBLE</span>` : ""}
                </div>
                <div class="text-xs text-[#888888]">
                  ${escapeHtml(donor.city)}, Goa · <span class="text-[#E8E8E8]/90">${escapeHtml(donor.preferred_hospital)}</span>
                </div>
                <div class="text-xs text-[#888888] pt-0.5 flex items-center gap-3 flex-wrap">
                  <span>On-demand verified contact</span>
                  <button type="button" data-report-donor="${escapeHtml(donor.id)}" ${alreadyFlagged ? "disabled" : ""}
                    class="text-[11px] font-sans ${alreadyFlagged ? "text-[#555555]" : "text-[#888888] hover:text-[#EF9A9A] underline"}">
                    ${alreadyFlagged ? "Flagged" : "Report unreachable"}
                  </button>
                </div>
              </div>
              <div class="flex flex-col items-end gap-2 shrink-0">
                <span class="font-display text-xl font-extrabold px-3 py-1 rounded-xl bg-[#D32F2F] text-white leading-none">
                  ${escapeHtml(donor.blood_group)}
                </span>
                ${statusBadge}
              </div>
            </div>
            ${actionButtons}
          </article>
        `;
      })
      .join("");
  }

  // ---------------------------------------------------------------------------
  // View 2: Become a Donor -> Redirect Immediately to Home w/ Pinned Digi-Card
  // ---------------------------------------------------------------------------
  function initRegistrationForm() {
    const form = $("donor-register-form");
    const neverCheck = $("reg-never-donated");
    const dateInput = $("reg-last-donated");
    const preview = $("reg-cooldown-preview");
    const feedback = $("reg-feedback");

    dateInput.max = global.RaktDaanCore.getTodayYyyyMmDd();

    function updateRegCooldownPreview() {
      if (neverCheck.checked || !dateInput.value) {
        preview.className = "text-xs text-[#4CAF50] font-medium";
        preview.textContent = "Status on registration: ELIGIBLE — 6-hour Online window activated on Home.";
        return;
      }
      const cd = global.RaktDaanCore.evaluateCooldown(dateInput.value);
      if (cd.inCooldown) {
        preview.className = "text-xs text-[#EF9A9A] font-medium";
        preview.textContent = `Status on registration: COOLDOWN (${cd.daysRemaining} days left) — Profile locked Offline until ${cd.unlockDateFormatted}.`;
      } else {
        preview.className = "text-xs text-[#4CAF50] font-medium";
        preview.textContent = `Status on registration: ELIGIBLE (${cd.daysSince} days since last donation) — Online window unlocked.`;
      }
    }

    neverCheck.addEventListener("change", () => {
      dateInput.disabled = neverCheck.checked;
      dateInput.classList.toggle("opacity-50", neverCheck.checked);
      if (neverCheck.checked) dateInput.value = "";
      updateRegCooldownPreview();
    });

    dateInput.addEventListener("change", updateRegCooldownPreview);

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      feedback.classList.add("hidden");

      const phone = global.RaktDaanCore.normalizeIndianPhone($("reg-phone").value);
      if (!/^[6-9]\d{9}$/.test(phone)) {
        showBoxMessage(feedback, "Please enter a valid 10-digit Indian mobile number.", "error");
        return;
      }

      const pin = $("reg-pin").value.trim();
      if (!/^\d{4}$/.test(pin)) {
        showBoxMessage(feedback, "Please enter a 4-digit numeric PIN for self-service access.", "error");
        return;
      }

      const lastDonated = neverCheck.checked ? null : dateInput.value || null;
      try {
        const donor = await global.RaktDaanDB.registerDonor({
          full_name: $("reg-name").value,
          blood_group: $("reg-blood-group").value,
          city: $("reg-city").value,
          preferred_hospital: $("reg-hospital").value,
          phone,
          donor_pin: pin,
          last_donated_at: lastDonated
        });

        state.activeDonor = donor;
        state.pinnedDismissed = false;
        await refreshDonorsOnly();
        renderPinnedHomeCard();
        await renderDashboardState();

        setRoute("find");
      } catch (err) {
        showBoxMessage(feedback, `Registration failed: ${err.message}`, "error");
      }
    });
  }

  // ---------------------------------------------------------------------------
  // View 3: Donor Dashboard (Server-Side PIN Auth RPCs)
  // ---------------------------------------------------------------------------
  function initDashboard() {
    $("dash-lookup-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = $("dash-lookup-error");
      errBox.classList.add("hidden");
      const query = $("dash-lookup-input").value.trim();
      const pin = $("dash-pin-input").value.trim();

      try {
        const donor = await global.RaktDaanDB.authenticateDonor(query, pin);
        state.activeDonor = donor;
        state.pinnedDismissed = false;
        renderPinnedHomeCard();
        await renderDashboardState();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove("hidden");
      }
    });

    $("btn-dash-logout").addEventListener("click", async () => {
      state.activeDonor = null;
      global.RaktDaanDB.signOutDonor();
      renderPinnedHomeCard();
      await renderDashboardState();
    });

    $("btn-dash-toggle-online").addEventListener("click", async () => {
      if (!state.activeDonor) return;
      const core = global.RaktDaanCore;
      const cd = core.evaluateCooldown(state.activeDonor.last_donated_at);
      if (cd.inCooldown) return;
      const fb = $("dash-profile-feedback");
      fb.classList.add("hidden");

      const win = core.getOnlineWindowRemaining(state.activeDonor);
      const goOnline = !(state.activeDonor.is_online && win.active);
      try {
        const updated = await global.RaktDaanDB.toggleDonorOnline(state.activeDonor.id, goOnline);
        state.activeDonor = updated;
        await refreshDonorsOnly();
        renderPinnedHomeCard();
        await renderDashboardState();
      } catch (err) {
        showBoxMessage(fb, err.message, "error");
      }
    });

    $("dash-profile-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.activeDonor) return;
      const fb = $("dash-profile-feedback");
      const phone = global.RaktDaanCore.normalizeIndianPhone($("dash-edit-phone").value);
      if (!/^[6-9]\d{9}$/.test(phone)) {
        showBoxMessage(fb, "Enter a valid 10-digit Indian mobile number.", "error");
        return;
      }
      try {
        const updated = await global.RaktDaanDB.updateDonorProfile(state.activeDonor.id, {
          city: $("dash-edit-city").value,
          preferred_hospital: $("dash-edit-hospital").value,
          phone
        });
        state.activeDonor = updated;
        await refreshDonorsOnly();
        renderPinnedHomeCard();
        await renderDashboardState();
        showBoxMessage(fb, "Profile updated successfully.", "success");
      } catch (err) {
        showBoxMessage(fb, err.message, "error");
      }
    });

    $("btn-dash-download-png").addEventListener("click", async () => {
      const card = $("dash-digicard-mount").querySelector("#dash-digi-card-capture");
      if (card && state.activeDonor) {
        await global.RaktDaanQR.downloadDigiCardPng(card, state.activeDonor.id);
      }
    });

    $("btn-dash-write-nfc").addEventListener("click", async () => {
      if (!state.activeDonor) return;
      try {
        await global.RaktDaanQR.writeNfcTag(state.activeDonor);
      } catch (err) {
        alert(`NFC write failed: ${err.message}`);
      }
    });

    $("btn-dash-delete-account").addEventListener("click", async () => {
      if (!state.activeDonor) return;
      const confirmed = window.confirm(
        `Permanently delete donor profile ${state.activeDonor.id} (${state.activeDonor.full_name}) and all donation logs? This cannot be undone.`
      );
      if (!confirmed) return;

      const fb = $("dash-delete-feedback");
      fb.classList.add("hidden");
      try {
        await global.RaktDaanDB.deleteDonorAccount(state.activeDonor.id);
        state.activeDonor = null;
        state.pinnedDismissed = true;
        await refreshDonorsOnly();
        renderPinnedHomeCard();
        await renderDashboardState();
        setRoute("find");
      } catch (err) {
        showBoxMessage(fb, err.message, "error");
      }
    });
  }

  async function renderDashboardState() {
    const loginPanel = $("dash-login-panel");
    const activePanel = $("dash-active-panel");
    const logoutBtn = $("btn-dash-logout");
    const hasSessionPin = Boolean(global.RaktDaanDB.getSessionPin());

    if (!state.activeDonor || !hasSessionPin) {
      loginPanel.classList.remove("hidden");
      activePanel.classList.add("hidden");
      logoutBtn.classList.add("hidden");
      if (state.activeDonor && !hasSessionPin) {
        $("dash-lookup-input").value = state.activeDonor.id;
      }
      return;
    }

    const donor = state.activeDonor;
    const core = global.RaktDaanCore;
    const cd = core.evaluateCooldown(donor.last_donated_at);
    const win = core.getOnlineWindowRemaining(donor);

    loginPanel.classList.add("hidden");
    activePanel.classList.remove("hidden");
    logoutBtn.classList.remove("hidden");

    $("dash-donor-id").textContent = donor.id;
    $("dash-donor-name").textContent = donor.full_name;
    $("dash-donor-bg").textContent = donor.blood_group;
    $("dash-verify-link").setAttribute("href", core.buildLocalVerifyHref(donor.id));

    const nfcDashBtn = $("btn-dash-write-nfc");
    if (global.RaktDaanQR.isWebNfcSupported()) {
      nfcDashBtn.classList.remove("hidden");
      nfcDashBtn.classList.add("inline-flex");
    } else {
      nfcDashBtn.classList.add("hidden");
      nfcDashBtn.classList.remove("inline-flex");
    }

    const statusHeading = $("dash-status-heading");
    const statusSub = $("dash-status-subtext");
    const toggleBtn = $("btn-dash-toggle-online");
    const cdWrap = $("dash-cooldown-progress-wrap");

    if (cd.inCooldown) {
      statusHeading.innerHTML = `<span class="w-2.5 h-2.5 rounded-full bg-[#D32F2F]"></span> <span class="text-[#EF9A9A]">Locked Offline — 90-Day Cooldown</span>`;
      statusSub.textContent = `Recovery protects your health. Unlocks on ${cd.unlockDateFormatted} (${cd.daysRemaining} days left).`;
      toggleBtn.disabled = true;
      toggleBtn.textContent = "Cooldown Locked";
      toggleBtn.className = "tap-target px-5 py-2.5 rounded-xl font-bold text-sm bg-[#222222] text-[#888888] border border-white/10 cursor-not-allowed shrink-0";

      cdWrap.classList.remove("hidden");
      $("dash-cooldown-days-label").textContent = `${cd.daysSince} / 90 days (${cd.daysRemaining} remaining)`;
      $("dash-cooldown-bar").style.width = `${cd.progressPct}%`;
    } else if (donor.is_online && win.active) {
      statusHeading.innerHTML = `<span class="w-2.5 h-2.5 rounded-full bg-[#4CAF50] pulse-online"></span> <span class="text-[#4CAF50]">Online Now · ${escapeHtml(win.label)}</span>`;
      statusSub.textContent = "Auto-expires after 6 hours to prevent stale availability.";
      toggleBtn.disabled = false;
      toggleBtn.textContent = "Go Offline";
      toggleBtn.className = "tap-target px-5 py-2.5 rounded-xl font-bold text-sm bg-[#555555]/40 hover:bg-[#555555]/60 text-white border border-white/15 shrink-0";
      cdWrap.classList.add("hidden");
    } else {
      statusHeading.innerHTML = `<span class="w-2.5 h-2.5 rounded-full bg-[#555555]"></span> <span class="text-[#888888]">${win.expired ? "6-Hour Window Expired" : "Offline — Hidden from Search"}</span>`;
      statusSub.textContent = "You are eligible to donate. Toggle Online to appear for the next 6 hours.";
      toggleBtn.disabled = false;
      toggleBtn.textContent = "Go Online (6h)";
      toggleBtn.className = "tap-target px-5 py-2.5 rounded-xl font-bold text-sm bg-[#4CAF50] hover:bg-[#43a047] text-[#0D0D0D] shrink-0";
      cdWrap.classList.add("hidden");
    }

    $("dash-edit-city").value = donor.city;
    $("dash-edit-phone").value = donor.phone || "";
    $("dash-edit-hospital").value = donor.preferred_hospital;

    global.RaktDaanQR.mountDigiCard($("dash-digicard-mount"), donor, {
      cardId: "dash-digi-card-capture"
    });

    const logs = await global.RaktDaanDB.listDonationLogs(donor.id);
    const historyEl = $("dash-history-list");
    if (logs.length === 0) {
      historyEl.innerHTML = `<div class="text-xs text-[#888888]">No hospital-verified donations logged yet.</div>`;
    } else {
      historyEl.innerHTML = logs
        .map(
          (l) => `
          <div class="flex items-center justify-between gap-3 rounded-xl bg-[#0D0D0D] border border-white/10 px-3.5 py-2.5">
            <div>
              <div class="text-xs font-bold text-[#E8E8E8]">${escapeHtml(l.hospital_name)}</div>
              <div class="text-[11px] text-[#888888]">Verified by ${escapeHtml(l.verified_by || "Hospital QR/NFC Portal")}</div>
            </div>
            <span class="text-xs font-mono text-[#EF9A9A] shrink-0">${escapeHtml(core.formatDateDisplay(l.donated_on))}</span>
          </div>
        `
        )
        .join("");
    }
  }

  // ---------------------------------------------------------------------------
  // View 4: Goa Hospital Directory
  // ---------------------------------------------------------------------------
  function initHospitalDirectory() {
    $("hosp-city-filter").addEventListener("change", renderHospitalsGrid);
  }

  function renderHospitalsGrid() {
    const city = $("hosp-city-filter").value;
    const grid = $("hospital-cards-grid");
    const list = state.hospitals.filter((h) => city === "ALL" || h.city === city);

    grid.innerHTML = list
      .map(
        (h) => `
        <article class="rounded-2xl bg-[#161616] border border-white/10 p-5 flex flex-col justify-between gap-4">
          <div class="space-y-2">
            <div class="flex items-start justify-between gap-2">
              <h3 class="font-display text-lg font-extrabold text-[#E8E8E8] leading-snug">${escapeHtml(h.name)}</h3>
              <span class="px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                h.has_blood_bank ? "bg-[#4CAF50]/15 text-[#4CAF50] border border-[#4CAF50]/35" : "bg-[#555555]/25 text-[#888888]"
              }">
                ${h.has_blood_bank ? "Blood Bank Available" : "Collection Only"}
              </span>
            </div>
            <div class="text-xs text-[#EF9A9A] font-semibold">${escapeHtml(h.city)}, Goa · ${escapeHtml(h.timings)}</div>
            <p class="text-xs text-[#888888]">${escapeHtml(h.address)}</p>
          </div>
          <div class="grid grid-cols-2 gap-2.5 pt-2 border-t border-white/10">
            <a href="tel:${escapeHtml(h.phone)}" class="tap-target inline-flex items-center justify-center rounded-xl bg-[#D32F2F] hover:bg-[#B71C1C] text-white font-bold text-xs transition">
              Call ${escapeHtml(h.phone)}
            </a>
            <a href="${escapeHtml(h.map_url)}" target="_blank" rel="noopener noreferrer" class="tap-target inline-flex items-center justify-center rounded-xl bg-[#0D0D0D] border border-white/15 hover:border-[#D32F2F] text-[#E8E8E8] font-bold text-xs transition">
              Open Google Maps
            </a>
          </div>
        </article>
      `
      )
      .join("");
  }

  // ---------------------------------------------------------------------------
  // View 6: Hospital QR Verification Portal
  // ---------------------------------------------------------------------------
  function resetScannerButtons() {
    $("btn-start-scan").classList.remove("hidden");
    $("btn-stop-scan").classList.add("hidden");
  }

  function initHospitalScanner() {
    const startBtn = $("btn-start-scan");
    const stopBtn = $("btn-stop-scan");
    const qrBox = $("qr-reader");

    startBtn.addEventListener("click", async () => {
      startBtn.classList.add("hidden");
      stopBtn.classList.remove("hidden");
      qrBox.innerHTML = "";
      try {
        await global.RaktDaanQR.startCameraScanner(
          "qr-reader",
          async (decodedText) => {
            await global.RaktDaanQR.stopCameraScanner();
            resetScannerButtons();
            qrBox.innerHTML = `<div class="p-4 text-xs text-[#4CAF50]">QR scanned: <span class="font-mono break-all">${escapeHtml(decodedText)}</span></div>`;
            await handleScanVerification(decodedText);
          },
          () => {}
        );
      } catch (err) {
        resetScannerButtons();
        qrBox.innerHTML = `<div class="p-4 text-xs text-[#EF9A9A]">Camera unavailable (${escapeHtml(err.message || "permission denied")}). Use Manual Donor ID Lookup below.</div>`;
      }
    });

    stopBtn.addEventListener("click", async () => {
      await global.RaktDaanQR.stopCameraScanner();
      resetScannerButtons();
      qrBox.innerHTML = `<div class="p-4 text-xs text-[#888888]">Camera stopped. Tap "Start Camera" or use Manual Lookup.</div>`;
    });

    $("scanner-manual-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      await handleScanVerification($("scanner-manual-input").value);
    });
  }

  async function handleScanVerification(rawInput) {
    const parsed = global.RaktDaanCore.parseQrPayload(rawInput);
    const emptyEl = $("scanner-result-empty");
    const cardEl = $("scanner-result-card");

    if (!parsed) {
      emptyEl.classList.add("hidden");
      cardEl.classList.remove("hidden");
      cardEl.innerHTML = `
        <div class="rounded-2xl bg-[#161616] border border-[#D32F2F]/50 p-6 space-y-2">
          <div class="font-display text-lg font-bold text-[#EF9A9A]">Invalid QR Payload or Donor ID</div>
          <p class="text-xs text-[#888888]">Expected format: <code class="text-[#E8E8E8]">RD-GOA-XXXX</code> or <code class="text-[#E8E8E8]">https://raktdaan.in/verify.html?id=RD-GOA-XXXX</code>.</p>
        </div>
      `;
      return;
    }

    let dbDonor = null;
    try {
      dbDonor = await global.RaktDaanDB.findDonorById(parsed.donorId);
    } catch (err) {
      emptyEl.classList.add("hidden");
      cardEl.classList.remove("hidden");
      cardEl.innerHTML = `
        <div class="rounded-2xl bg-[#161616] border border-[#D32F2F]/50 p-6 space-y-2">
          <div class="font-display text-lg font-bold text-[#EF9A9A]">Verification Error</div>
          <p class="text-xs text-[#888888]">${escapeHtml(err.message)}</p>
        </div>
      `;
      return;
    }

    if (!dbDonor && parsed.format !== "QR_PAYLOAD") {
      emptyEl.classList.add("hidden");
      cardEl.classList.remove("hidden");
      cardEl.innerHTML = `
        <div class="rounded-2xl bg-[#161616] border border-[#D32F2F]/50 p-6 space-y-2">
          <div class="font-display text-lg font-bold text-[#EF9A9A]">Donor Not Found (${escapeHtml(parsed.donorId)})</div>
          <p class="text-xs text-[#888888]">No matching donor exists in the database.</p>
        </div>
      `;
      return;
    }

    const donor = dbDonor || {
      id: parsed.donorId,
      full_name: parsed.fullName,
      blood_group: parsed.bloodGroup,
      city: "Goa",
      preferred_hospital: state.hospitals[0] ? state.hospitals[0].name : "Goa Medical College (GMC) Blood Bank",
      last_donated_at: parsed.lastDonatedAt,
      is_online: true
    };

    state.scannedDonor = donor;
    renderScannedDonorCard(donor, Boolean(dbDonor));
  }

  function renderScannedDonorCard(donor, existsInDb) {
    const core = global.RaktDaanCore;
    const cd = core.evaluateCooldown(donor.last_donated_at);
    const emptyEl = $("scanner-result-empty");
    const cardEl = $("scanner-result-card");

    emptyEl.classList.add("hidden");
    cardEl.classList.remove("hidden");

    const hospitalOptions = state.hospitals
      .map(
        (h) => `<option value="${escapeHtml(h.name)}" ${h.name === donor.preferred_hospital ? "selected" : ""}>${escapeHtml(h.name)}</option>`
      )
      .join("");

    const bannerHtml = cd.inCooldown
      ? `
        <div class="rounded-xl bg-[#D32F2F]/20 border border-[#D32F2F] p-4 flex items-center justify-between gap-3">
          <div>
            <div class="font-display text-lg font-extrabold text-[#EF9A9A]">COOLDOWN — DEFER DONATION</div>
            <div class="text-xs text-[#E8E8E8]">Donated ${cd.daysSince} days ago. ${cd.daysRemaining} days left (unlocks ${escapeHtml(cd.unlockDateFormatted)}).</div>
          </div>
          <span class="px-3 py-1 rounded-full bg-[#D32F2F] text-white text-xs font-bold shrink-0">RED</span>
        </div>
      `
      : `
        <div class="rounded-xl bg-[#4CAF50]/20 border border-[#4CAF50] p-4 flex items-center justify-between gap-3">
          <div>
            <div class="font-display text-lg font-extrabold text-[#4CAF50]">ELIGIBLE FOR SCREENING</div>
            <div class="text-xs text-[#E8E8E8]">
              ${cd.daysSince === null ? "First-time donor (no prior cooldown)." : `Cleared (${cd.daysSince} days since last donation).`}
            </div>
          </div>
          <span class="px-3 py-1 rounded-full bg-[#4CAF50] text-[#0D0D0D] text-xs font-bold shrink-0">GREEN</span>
        </div>
      `;

    cardEl.innerHTML = `
      <div class="rounded-2xl bg-[#161616] border border-white/15 p-5 md:p-6 space-y-4">
        ${bannerHtml}
        <div class="flex items-start justify-between gap-3">
          <div>
            <div class="text-xs font-mono text-[#EF9A9A]">${escapeHtml(donor.id)}</div>
            <h3 class="font-display text-2xl font-extrabold">${escapeHtml(donor.full_name)}</h3>
            <div class="text-xs text-[#888888]">${escapeHtml(donor.city)}, Goa · Last Donated: ${escapeHtml(core.formatDateDisplay(donor.last_donated_at))}</div>
          </div>
          <span class="font-display text-2xl font-extrabold px-3.5 py-1.5 rounded-xl bg-[#D32F2F] text-white">${escapeHtml(donor.blood_group)}</span>
        </div>

        ${
          !cd.inCooldown && existsInDb
            ? `
          <div class="pt-3 border-t border-white/10 space-y-3">
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div class="sm:col-span-2">
                <label for="scan-log-hospital" class="block text-xs uppercase tracking-wider text-[#888888] mb-1.5">Collection Blood Bank</label>
                <select id="scan-log-hospital" class="rd-input">${hospitalOptions}</select>
              </div>
              <div>
                <label for="scan-staff-pin" class="block text-xs uppercase tracking-wider text-[#888888] mb-1.5">Hospital Staff PIN</label>
                <input id="scan-staff-pin" type="password" inputmode="numeric" maxlength="4" placeholder="••••" class="rd-input font-mono tracking-widest" />
              </div>
            </div>
            <div id="scan-log-error" class="hidden text-xs text-[#EF9A9A] bg-[#D32F2F]/15 border border-[#D32F2F]/35 rounded-xl p-2.5"></div>
            <button type="button" id="btn-log-donation-today"
              class="tap-target w-full rounded-xl bg-[#4CAF50] hover:bg-[#43a047] text-[#0D0D0D] font-bold text-sm py-3 transition">
              Mark Donated Today &amp; Activate 90-Day Cooldown
            </button>
          </div>
        `
            : `
          <div class="pt-3 border-t border-white/10 text-xs text-[#888888]">
            ${cd.inCooldown ? "Donation logging is blocked during the mandatory 90-day medical recovery period." : "Offline QR preview only (donor not found in active database)."}
          </div>
        `
        }
      </div>
    `;

    const logBtn = $("btn-log-donation-today");
    if (logBtn) {
      logBtn.addEventListener("click", async () => {
        const hospitalName = $("scan-log-hospital").value;
        const staffPin = $("scan-staff-pin").value.trim();
        const errEl = $("scan-log-error");
        errEl.classList.add("hidden");
        if (!/^\d{4}$/.test(staffPin)) {
          errEl.textContent = "Enter the 4-digit Hospital Staff PIN.";
          errEl.classList.remove("hidden");
          return;
        }
        try {
          const result = await global.RaktDaanDB.logDonation(donor.id, hospitalName, staffPin);
          state.scannedDonor = result.donor;
          if (state.activeDonor && state.activeDonor.id === result.donor.id) {
            state.activeDonor = result.donor;
            renderPinnedHomeCard();
            await renderDashboardState();
          }
          await refreshDonorsOnly();
          renderScannedDonorCard(result.donor, true);
        } catch (err) {
          errEl.textContent = err.message;
          errEl.classList.remove("hidden");
        }
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Data Loading, Offline PWA Registration & Initialization
  // ---------------------------------------------------------------------------
  async function refreshDonorsOnly() {
    try {
      state.donors = await global.RaktDaanDB.listDonors();
      state.donorLoadError = "";
    } catch (err) {
      state.donors = [];
      state.donorLoadError = err.message;
    }
    renderHeroStats();
    renderFindBloodResults();
  }

  async function refreshAllData() {
    state.hospitals = await global.RaktDaanDB.listHospitals();
    populateHospitalSelectors();
    renderHospitalsGrid();
    updateUrgentWhatsAppLink();
    await refreshDonorsOnly();
  }

  async function restoreActiveDonor() {
    const cached = global.RaktDaanDB.getCachedActiveDonor();
    if (!cached || !cached.id) return;

    state.activeDonor = cached;
    renderPinnedHomeCard();
    await renderDashboardState();

    try {
      const fresh = await global.RaktDaanDB.findDonorById(cached.id);
      if (fresh) {
        state.activeDonor = fresh;
        global.RaktDaanDB.setCachedActiveDonor(fresh);
        renderPinnedHomeCard();
        await renderDashboardState();
      }
    } catch (_) {
      // Offline fallback keeps cached Digi-Card active
    }
  }

  function registerServiceWorker() {
    if ("serviceWorker" in navigator) {
      let reloading = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!reloading) {
          reloading = true;
          window.location.reload();
        }
      });
      navigator.serviceWorker
        .register("./sw.js", { updateViaCache: "none" })
        .then((reg) => reg.update().catch(() => {}))
        .catch(() => {
          // ignore SW registration failure in non-HTTPS contexts
        });
    }
  }

  async function bootstrap() {
    registerServiceWorker();
    populateStaticSelectors();
    initRouting();
    initPinnedHomeCard();
    initFindBloodListeners();
    initRegistrationForm();
    initDashboard();
    initHospitalDirectory();
    initHospitalScanner();

    await refreshAllData();
    await restoreActiveDonor();
  }

  document.addEventListener("DOMContentLoaded", bootstrap);
})(window);
