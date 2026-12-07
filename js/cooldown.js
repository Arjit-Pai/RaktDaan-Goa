/**
 * RaktDaan v2.0 Core Domain Helpers
 * - 90-Day Medical Cooldown Engine
 * - 6-Hour Auto-Expiring Availability Window
 * - Smart Blood Compatibility Matrix
 * - Unified QR/NFC Verification URL Builder & Parser
 * - Privacy-First Phone Masking & WhatsApp Broadcast Links
 */
(function (global) {
  const cfg = global.RaktDaanConfig || {};
  const COOLDOWN_DAYS = cfg.COOLDOWN_DAYS || 90;
  const ONLINE_WINDOW_HOURS = cfg.ONLINE_WINDOW_HOURS || 6;
  const MAX_FLAG_COUNT = cfg.MAX_FLAG_COUNT || 3;
  const PUBLIC_BASE_URL = cfg.PUBLIC_BASE_URL || "https://raktdaan.in";
  const MS_PER_DAY = 24 * 60 * 60 * 1000;

  function toUtcMidnightMs(dateInput) {
    if (!dateInput) return null;
    if (typeof dateInput === "string") {
      const match = dateInput.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (match) {
        return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
      }
    }
    const d = new Date(dateInput);
    if (Number.isNaN(d.getTime())) return null;
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }

  function getTodayYyyyMmDd() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function formatDateDisplay(yyyyMmDd) {
    if (!yyyyMmDd || yyyyMmDd === "NONE") return "First-time donor";
    const ms = toUtcMidnightMs(yyyyMmDd);
    if (ms === null) return yyyyMmDd;
    return new Date(ms).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "UTC"
    });
  }

  function evaluateCooldown(lastDonatedAt, referenceDateStr) {
    if (!lastDonatedAt) {
      return {
        inCooldown: false,
        daysSince: null,
        daysRemaining: 0,
        progressPct: 100,
        unlockDate: null,
        unlockDateFormatted: null,
        statusLabel: "ELIGIBLE"
      };
    }

    const lastMs = toUtcMidnightMs(lastDonatedAt);
    const refMs = toUtcMidnightMs(referenceDateStr || getTodayYyyyMmDd());
    if (lastMs === null || refMs === null) {
      return {
        inCooldown: false,
        daysSince: null,
        daysRemaining: 0,
        progressPct: 100,
        unlockDate: null,
        unlockDateFormatted: null,
        statusLabel: "ELIGIBLE"
      };
    }

    const rawDays = Math.floor((refMs - lastMs) / MS_PER_DAY);
    const daysSince = Math.max(0, rawDays);
    const inCooldown = daysSince < COOLDOWN_DAYS;
    const daysRemaining = inCooldown ? COOLDOWN_DAYS - daysSince : 0;
    const unlockMs = lastMs + COOLDOWN_DAYS * MS_PER_DAY;
    const unlockDateObj = new Date(unlockMs);
    const unlockDate = `${unlockDateObj.getUTCFullYear()}-${String(unlockDateObj.getUTCMonth() + 1).padStart(2, "0")}-${String(unlockDateObj.getUTCDate()).padStart(2, "0")}`;

    return {
      inCooldown,
      daysSince,
      daysRemaining,
      progressPct: Math.min(100, Math.round((daysSince / COOLDOWN_DAYS) * 100)),
      unlockDate,
      unlockDateFormatted: formatDateDisplay(unlockDate),
      statusLabel: inCooldown ? "COOLDOWN" : "ELIGIBLE"
    };
  }

  function computeOnlineExpiresAt(hours = ONLINE_WINDOW_HOURS, nowMs = Date.now()) {
    return new Date(nowMs + hours * 3600 * 1000).toISOString();
  }

  function getOnlineWindowRemaining(donor, nowMs = Date.now()) {
    if (!donor || !donor.is_online) {
      return { active: false, expired: false, msRemaining: 0, label: "Offline" };
    }
    if (!donor.online_expires_at) {
      return { active: true, expired: false, msRemaining: ONLINE_WINDOW_HOURS * 3600 * 1000, label: "Active" };
    }
    const expMs = new Date(donor.online_expires_at).getTime();
    if (Number.isNaN(expMs)) {
      return { active: true, expired: false, msRemaining: ONLINE_WINDOW_HOURS * 3600 * 1000, label: "Active" };
    }
    const diff = expMs - nowMs;
    if (diff <= 0) {
      return { active: false, expired: true, msRemaining: 0, label: "6h window expired" };
    }
    const totalMins = Math.ceil(diff / 60000);
    const hrs = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    return {
      active: true,
      expired: false,
      msRemaining: diff,
      label: hrs > 0 ? `${hrs}h ${mins}m left` : `${mins}m left`
    };
  }

  function isDonorFlagHidden(donor) {
    return Number((donor && donor.flag_count) || 0) >= MAX_FLAG_COUNT;
  }

  function isDonorAvailable(donor, nowMs = Date.now()) {
    if (!donor) return false;
    if (isDonorFlagHidden(donor)) return false;
    const cd = evaluateCooldown(donor.last_donated_at);
    if (cd.inCooldown) return false;
    if (!donor.is_online) return false;
    const win = getOnlineWindowRemaining(donor, nowMs);
    return win.active;
  }

  function getCompatibleDonorGroups(neededBloodGroup) {
    const matrix = (global.RaktDaanConfig && global.RaktDaanConfig.COMPATIBILITY_MATRIX) || {};
    if (!neededBloodGroup || neededBloodGroup === "ALL") {
      return (global.RaktDaanConfig && global.RaktDaanConfig.BLOOD_GROUPS) || [];
    }
    return matrix[neededBloodGroup] || [neededBloodGroup];
  }

  function normalizeIndianPhone(phone) {
    const digits = String(phone || "").replace(/\D/g, "");
    if (digits.length === 10) return digits;
    if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
    if (digits.length > 10) return digits.slice(-10);
    return digits;
  }

  function maskPhone(phone) {
    const clean = normalizeIndianPhone(phone);
    if (clean.length < 6) return "•• •••••";
    return `+91 ${clean.slice(0, 2)}••• ••${clean.slice(-3)}`;
  }

  function buildTelHref(phone) {
    const clean = normalizeIndianPhone(phone);
    return `tel:+91${clean}`;
  }

  function buildDonorWhatsAppHref(donor, seekerContext, phoneOverride) {
    const clean = normalizeIndianPhone(phoneOverride || (donor && donor.phone));
    const city = (seekerContext && seekerContext.city) || (donor && donor.city) || "Goa";
    const hospital = (seekerContext && seekerContext.hospital) || (donor && donor.preferred_hospital) || "";
    const name = (donor && donor.full_name) || "Donor";
    const bg = (donor && donor.blood_group) || "";
    const msg = `Hi ${name}, I found your profile on RaktDaan (raktdaan.in). We urgently need ${bg} blood in ${city}${hospital ? ` (${hospital})` : ""}. Are you available to donate?`;
    return `https://wa.me/91${clean}?text=${encodeURIComponent(msg)}`;
  }

  function buildUrgentBroadcastHref({ bloodGroup, hospital, city, contactPhone }) {
    const bg = bloodGroup && bloodGroup !== "ALL" ? bloodGroup : "ANY BLOOD GROUP";
    const locCity = city && city !== "ALL" ? city : "Goa";
    const locHospital = hospital && hospital !== "ALL" ? hospital : "nearest Goa blood bank";
    const contactPart = contactPhone ? ` Please contact: ${contactPhone}.` : "";
    const msg = `🚨 URGENT: Need ${bg} blood at ${locHospital}, ${locCity}.${contactPart} Verified donor needed immediately — via RaktDaan (raktdaan.in)`;
    return `https://wa.me/?text=${encodeURIComponent(msg)}`;
  }

  /**
   * Minimal QR & NFC Verification Payload:
   * https://raktdaan.in/verify.html?id=<DONOR_ID>
   */
  function buildVerifyUrl(donorOrId) {
    const id = typeof donorOrId === "string" ? donorOrId : donorOrId && donorOrId.id;
    return `${PUBLIC_BASE_URL}/verify.html?id=${encodeURIComponent(String(id || "").trim().toUpperCase())}`;
  }

  function buildLocalVerifyHref(donorOrId) {
    const id = typeof donorOrId === "string" ? donorOrId : donorOrId && donorOrId.id;
    return `./verify.html?id=${encodeURIComponent(String(id || "").trim().toUpperCase())}`;
  }

  function buildQrPayload(donor) {
    return buildVerifyUrl(donor);
  }

  function parseQrPayload(rawText) {
    const text = String(rawText || "").trim();
    if (!text) return null;

    // 1. Minimal HTTPS Verification URL (https://raktdaan.in/verify.html?id=RD-GOA-XXXX)
    const urlIdMatch = text.match(/[?&]id=(RD-GOA-\d+)/i);
    if (urlIdMatch) {
      return {
        format: "VERIFY_URL",
        donorId: urlIdMatch[1].toUpperCase()
      };
    }

    // 2. Direct Donor ID entry (RD-GOA-XXXX)
    if (/^RD-GOA-\d+/i.test(text)) {
      return {
        format: "DONOR_ID",
        donorId: text.toUpperCase()
      };
    }

    return null;
  }

  global.RaktDaanCore = {
    COOLDOWN_DAYS,
    ONLINE_WINDOW_HOURS,
    MAX_FLAG_COUNT,
    getTodayYyyyMmDd,
    formatDateDisplay,
    evaluateCooldown,
    computeOnlineExpiresAt,
    getOnlineWindowRemaining,
    isDonorFlagHidden,
    isDonorAvailable,
    getCompatibleDonorGroups,
    normalizeIndianPhone,
    maskPhone,
    buildTelHref,
    buildDonorWhatsAppHref,
    buildUrgentBroadcastHref,
    buildVerifyUrl,
    buildLocalVerifyHref,
    buildQrPayload,
    parseQrPayload
  };
})(window);
