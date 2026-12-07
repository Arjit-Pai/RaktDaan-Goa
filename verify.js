/**
 * RaktDaan Goa (raktdaan.in) — Standalone Verification Page Controller (verify.html?id=RD-GOA-XXXX)
 * Displays public read-only Eligibility (Green) vs. Cooldown (Red) badge,
 * plus server-side PIN-protected "Mark Donated Today" RPC action for hospital staff.
 */
(function (global) {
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

  async function loadAndRenderDonor(donorId, hospitals) {
    const mount = $("verify-result-mount");
    const cleanId = String(donorId || "").trim().toUpperCase();

    if (!cleanId) {
      mount.innerHTML = `
        <div class="rounded-2xl bg-[#161616] border border-dashed border-white/15 p-8 text-center space-y-2">
          <div class="font-display text-lg font-bold">Scan QR / Tap NFC or Enter Donor ID</div>
          <p class="text-xs text-[#888888]">Scan a donor's RaktDaan QR/NFC Digi-Card or enter their Donor ID above.</p>
        </div>
      `;
      return;
    }

    let donor = null;
    let loadError = "";
    try {
      donor = await global.RaktDaanDB.findDonorById(cleanId);
    } catch (err) {
      loadError = err.message;
      const cached = global.RaktDaanDB.getCachedActiveDonor();
      if (cached && cached.id && cached.id.toUpperCase() === cleanId) {
        donor = cached;
        loadError = "";
      }
    }

    if (loadError) {
      mount.innerHTML = `
        <div class="rounded-2xl bg-[#161616] border border-[#D32F2F]/50 p-6 space-y-2">
          <div class="font-display text-xl font-bold text-[#EF9A9A]">Verification Unavailable</div>
          <p class="text-xs text-[#888888]">${escapeHtml(loadError)}</p>
        </div>
      `;
      return;
    }

    if (!donor) {
      mount.innerHTML = `
        <div class="rounded-2xl bg-[#161616] border border-[#D32F2F]/50 p-6 space-y-2">
          <div class="font-display text-xl font-bold text-[#EF9A9A]">Donor Pass Not Found (${escapeHtml(cleanId)})</div>
          <p class="text-xs text-[#888888]">No verified RaktDaan donor matches this ID. Please ask the donor to register at raktdaan.in.</p>
        </div>
      `;
      return;
    }

    const core = global.RaktDaanCore;
    const cd = core.evaluateCooldown(donor.last_donated_at);
    const hospitalOptions = hospitals
      .map(
        (h) => `<option value="${escapeHtml(h.name)}" ${h.name === donor.preferred_hospital ? "selected" : ""}>${escapeHtml(h.name)}</option>`
      )
      .join("");

    const statusBanner = cd.inCooldown
      ? `
        <div class="rounded-2xl bg-[#D32F2F]/20 border-2 border-[#D32F2F] p-5 flex items-center justify-between gap-4">
          <div>
            <div class="text-xs font-bold uppercase tracking-widest text-[#EF9A9A]">Verification Status</div>
            <div class="font-display text-2xl font-extrabold text-white mt-0.5">COOLDOWN — DEFER</div>
            <p class="text-xs text-[#E8E8E8] mt-1">
              Last donated ${cd.daysSince} days ago (${escapeHtml(core.formatDateDisplay(donor.last_donated_at))}).
              <strong>${cd.daysRemaining} days remaining</strong> — unlocks ${escapeHtml(cd.unlockDateFormatted)}.
            </p>
          </div>
          <span class="px-3.5 py-1.5 rounded-full bg-[#D32F2F] text-white font-display font-extrabold text-xs shrink-0">RED</span>
        </div>
      `
      : `
        <div class="rounded-2xl bg-[#4CAF50]/20 border-2 border-[#4CAF50] p-5 flex items-center justify-between gap-4">
          <div>
            <div class="text-xs font-bold uppercase tracking-widest text-[#4CAF50]">Verification Status</div>
            <div class="font-display text-2xl font-extrabold text-[#4CAF50] mt-0.5">ELIGIBLE FOR SCREENING</div>
            <p class="text-xs text-[#E8E8E8] mt-1">
              ${cd.daysSince === null ? "First-time donor (no prior cooldown window)." : `Cleared (${cd.daysSince} days since last donation on ${escapeHtml(core.formatDateDisplay(donor.last_donated_at))}).`}
            </p>
          </div>
          <span class="px-3.5 py-1.5 rounded-full bg-[#4CAF50] text-[#0D0D0D] font-display font-extrabold text-xs shrink-0">GREEN</span>
        </div>
      `;

    mount.innerHTML = `
      <div class="rounded-2xl bg-[#161616] border border-white/15 p-5 md:p-6 space-y-5">
        ${statusBanner}

        <div class="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
          <div class="space-y-1">
            <div class="text-xs font-mono font-bold text-[#EF9A9A]">${escapeHtml(donor.id)}</div>
            <h1 class="font-display text-2xl sm:text-3xl font-extrabold">${escapeHtml(donor.full_name)}</h1>
            <div class="text-sm text-[#888888]">${escapeHtml(donor.city)}, Goa · Preferred: ${escapeHtml(donor.preferred_hospital)}</div>
          </div>
          <span class="font-display text-3xl font-extrabold px-4 py-2 rounded-2xl bg-[#D32F2F] text-white shrink-0">
            ${escapeHtml(donor.blood_group)}
          </span>
        </div>

        ${
          !cd.inCooldown
            ? `
          <form id="verify-staff-form" class="space-y-3">
            <div class="text-xs font-bold uppercase tracking-wider text-[#EF9A9A]">Hospital Staff Action (PIN Protected)</div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div class="sm:col-span-2">
                <label for="verify-hospital-select" class="block text-xs text-[#888888] mb-1">Collection Blood Bank</label>
                <select id="verify-hospital-select" class="rd-input">${hospitalOptions}</select>
              </div>
              <div>
                <label for="verify-staff-pin" class="block text-xs text-[#888888] mb-1">4-Digit Hospital Staff PIN</label>
                <input id="verify-staff-pin" type="password" inputmode="numeric" maxlength="4" required placeholder="••••" class="rd-input font-mono tracking-widest" />
              </div>
            </div>
            <div id="verify-action-feedback" class="hidden text-xs rounded-xl p-3"></div>
            <button type="submit" class="tap-target w-full rounded-xl bg-[#4CAF50] hover:bg-[#43a047] text-[#0D0D0D] font-bold text-sm py-3.5 transition">
              Mark Donated Today &amp; Lock Offline for 90 Days
            </button>
          </form>
        `
            : `
          <div class="rounded-xl bg-[#0D0D0D] border border-white/10 p-4 text-xs text-[#888888]">
            Donation logging is blocked because this donor is inside the mandatory 90-day recovery window.
          </div>
        `
        }
      </div>
    `;

    const staffForm = $("verify-staff-form");
    if (staffForm) {
      staffForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fb = $("verify-action-feedback");
        fb.classList.add("hidden");
        const hospitalName = $("verify-hospital-select").value;
        const staffPin = $("verify-staff-pin").value.trim();

        try {
          await global.RaktDaanDB.logDonation(donor.id, hospitalName, staffPin);
          await loadAndRenderDonor(donor.id, hospitals);
        } catch (err) {
          fb.textContent = err.message;
          fb.className = "text-xs rounded-xl p-3 bg-[#D32F2F]/15 text-[#EF9A9A] border border-[#D32F2F]/35";
        }
      });
    }
  }

  async function initVerifyPage() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("./sw.js", { updateViaCache: "none" })
        .then((reg) => reg.update().catch(() => {}))
        .catch(() => {});
    }

    const hospitals = await global.RaktDaanDB.listHospitals();
    const params = new URLSearchParams(window.location.search);
    const initialId = params.get("id") || "";
    $("verify-id-input").value = initialId;

    $("verify-lookup-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = $("verify-id-input").value.trim().toUpperCase();
      if (id) {
        const nextUrl = `${window.location.pathname}?id=${encodeURIComponent(id)}`;
        history.replaceState(null, "", nextUrl);
      }
      await loadAndRenderDonor(id, hospitals);
    });

    await loadAndRenderDonor(initialId, hospitals);
  }

  document.addEventListener("DOMContentLoaded", initVerifyPage);
})(window);
