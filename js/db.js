/**
 * RaktDaan Goa (raktdaan.in) — DPDP Zero-Exposure Production Data Layer
 * - Public reads query public.donors_public (no phone, no donor_pin_hash).
 * - Single-donor phone lookup is gated on-demand via get_donor_contact RPC.
 * - All writes/auth/erasure execute server-side via SECURITY DEFINER RPCs.
 * - localStorage caches only the signed-in donor's stripped Digi-Card (no phone or PIN hash).
 */
(function (global) {
  const STORAGE_KEYS = {
    CACHED_ACTIVE_DONOR: "raktdaan_cached_active_donor",
    REPORTED_IDS: "raktdaan_reported_donors"
  };
  const SESSION_KEYS = {
    DONOR_PIN: "raktdaan_session_pin"
  };

  let supabaseClient = null;
  let cachedCredKey = "";

  function getSupabaseClient() {
    const cfg = global.RaktDaanConfig || {};
    const url = (cfg.SUPABASE_URL || "").trim();
    const key = (cfg.SUPABASE_ANON_KEY || "").trim();
    if (!url || !key || !global.supabase || typeof global.supabase.createClient !== "function") {
      return null;
    }
    const sig = `${url}|${key}`;
    if (!supabaseClient || cachedCredKey !== sig) {
      supabaseClient = global.supabase.createClient(url, key);
      cachedCredKey = sig;
    }
    return supabaseClient;
  }

  function requireSupabase() {
    const sb = getSupabaseClient();
    if (!sb) {
      throw new Error("Supabase is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY in js/config.js.");
    }
    return sb;
  }

  function isConfigured() {
    return Boolean(getSupabaseClient());
  }

  function setSessionPin(pin) {
    try {
      if (pin) sessionStorage.setItem(SESSION_KEYS.DONOR_PIN, String(pin).trim());
      else sessionStorage.removeItem(SESSION_KEYS.DONOR_PIN);
    } catch (_) {
      // ignore storage failure
    }
  }

  function getSessionPin() {
    try {
      return sessionStorage.getItem(SESSION_KEYS.DONOR_PIN) || "";
    } catch (_) {
      return "";
    }
  }

  function stripSensitiveFields(donor) {
    if (!donor) return null;
    const {
      phone: _p,
      donor_pin: _dp,
      donor_pin_hash: _dph,
      ...safeDonor
    } = donor;
    return safeDonor;
  }

  function setCachedActiveDonor(donor) {
    try {
      if (donor && donor.id) {
        localStorage.setItem(STORAGE_KEYS.CACHED_ACTIVE_DONOR, JSON.stringify(stripSensitiveFields(donor)));
      } else {
        localStorage.removeItem(STORAGE_KEYS.CACHED_ACTIVE_DONOR);
      }
    } catch (_) {
      // ignore storage failure
    }
  }

  function getCachedActiveDonor() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.CACHED_ACTIVE_DONOR) || "null");
    } catch (_) {
      return null;
    }
  }

  function signOutDonor() {
    setSessionPin("");
    setCachedActiveDonor(null);
  }

  async function listHospitals() {
    const sb = getSupabaseClient();
    if (sb) {
      try {
        const { data, error } = await sb.from("hospitals").select("*").order("id", { ascending: true });
        if (!error && Array.isArray(data) && data.length > 0) return data;
      } catch (_) {
        // fallback to static Goa hospital list when offline
      }
    }
    return (global.RaktDaanConfig && global.RaktDaanConfig.GOA_HOSPITALS_FALLBACK) || [];
  }

  async function listDonors() {
    const sb = requireSupabase();
    const { data, error } = await sb
      .from("donors_public")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data || [];
  }

  async function findDonorById(donorId) {
    const cleanId = String(donorId || "").trim().toUpperCase();
    if (!cleanId) return null;
    const sb = requireSupabase();
    const { data, error } = await sb
      .from("donors_public")
      .select("*")
      .ilike("id", cleanId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data || null;
  }

  async function getDonorContact(donorId) {
    const sb = requireSupabase();
    const cleanId = String(donorId || "").trim().toUpperCase();
    const { data, error } = await sb.rpc("get_donor_contact", {
      p_donor_id: cleanId
    });
    if (error) throw new Error(error.message);
    if (!data) throw new Error("Donor contact is currently unavailable.");
    return String(data);
  }

  async function registerDonor(payload) {
    const sb = requireSupabase();
    const core = global.RaktDaanCore;
    const cleanPhone = core.normalizeIndianPhone(payload.phone);
    const pin = String(payload.donor_pin || "").replace(/\D/g, "").slice(0, 4);
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      throw new Error("Please enter a valid 10-digit Indian mobile number.");
    }
    if (!/^\d{4}$/.test(pin)) {
      throw new Error("Please enter a valid 4-digit numeric PIN.");
    }

    const { data, error } = await sb.rpc("register_donor_secure", {
      p_full_name: payload.full_name.trim(),
      p_blood_group: payload.blood_group,
      p_city: payload.city,
      p_hospital: payload.preferred_hospital,
      p_phone: cleanPhone,
      p_pin: pin,
      p_last_donated: payload.last_donated_at || null
    });
    if (error) throw new Error(error.message);

    setSessionPin(pin);
    setCachedActiveDonor(data);
    return data;
  }

  async function authenticateDonor(identifier, pin) {
    const sb = requireSupabase();
    const cleanPin = String(pin || "").trim();
    const { data, error } = await sb.rpc("authenticate_donor", {
      p_lookup: String(identifier || "").trim(),
      p_pin: cleanPin
    });
    if (error) throw new Error(error.message);
    if (!data) throw new Error("Authentication failed.");

    setSessionPin(cleanPin);
    setCachedActiveDonor(data);
    return data;
  }

  async function toggleDonorOnline(donorId, goOnline) {
    const sb = requireSupabase();
    const pin = getSessionPin();
    if (!pin) {
      throw new Error("Session PIN required. Please unlock your Donor Dashboard with your 4-digit PIN.");
    }
    const { data, error } = await sb.rpc("verify_and_toggle_donor", {
      p_donor_id: String(donorId || "").trim().toUpperCase(),
      p_pin: pin,
      p_go_online: Boolean(goOnline)
    });
    if (error) throw new Error(error.message);
    setCachedActiveDonor(data);
    return data;
  }

  async function updateDonorProfile(donorId, updates) {
    const sb = requireSupabase();
    const pin = getSessionPin();
    if (!pin) {
      throw new Error("Session PIN required. Please unlock your Donor Dashboard with your 4-digit PIN.");
    }
    const { data, error } = await sb.rpc("update_donor_profile", {
      p_donor_id: String(donorId || "").trim().toUpperCase(),
      p_pin: pin,
      p_city: updates.city,
      p_hospital: updates.preferred_hospital,
      p_phone: updates.phone
    });
    if (error) throw new Error(error.message);
    setCachedActiveDonor(data);
    return data;
  }

  async function deleteDonorAccount(donorId) {
    const sb = requireSupabase();
    const pin = getSessionPin();
    if (!pin) {
      throw new Error("Session PIN required. Please unlock your Donor Dashboard with your 4-digit PIN.");
    }
    const { error } = await sb.rpc("delete_donor_account", {
      p_donor_id: String(donorId || "").trim().toUpperCase(),
      p_pin: pin
    });
    if (error) throw new Error(error.message);
    signOutDonor();
    return true;
  }

  function hasReportedDonor(donorId) {
    try {
      const list = JSON.parse(localStorage.getItem(STORAGE_KEYS.REPORTED_IDS) || "[]");
      return list.includes(String(donorId || "").toUpperCase());
    } catch (_) {
      return false;
    }
  }

  async function reportDonor(donorId) {
    const cleanId = String(donorId || "").trim().toUpperCase();
    if (hasReportedDonor(cleanId)) {
      throw new Error("Already flagged");
    }
    const sb = requireSupabase();
    const { error } = await sb.rpc("report_donor_flag", { p_donor_id: cleanId });
    if (error) throw new Error(error.message);

    try {
      const list = JSON.parse(localStorage.getItem(STORAGE_KEYS.REPORTED_IDS) || "[]");
      list.push(cleanId);
      localStorage.setItem(STORAGE_KEYS.REPORTED_IDS, JSON.stringify(list));
    } catch (_) {
      // ignore storage failure
    }
    return true;
  }

  async function logDonation(donorId, hospitalName, staffPin) {
    const sb = requireSupabase();
    const cleanId = String(donorId || "").trim().toUpperCase();
    const { data, error } = await sb.rpc("hospital_mark_donated", {
      p_donor_id: cleanId,
      p_hospital: hospitalName,
      p_staff_pin: String(staffPin || "").trim()
    });
    if (error) throw new Error(error.message);

    const cached = getCachedActiveDonor();
    if (cached && cached.id && cached.id.toUpperCase() === cleanId) {
      setCachedActiveDonor(data);
    }
    return { donor: data };
  }

  async function listDonationLogs(donorId) {
    const cleanId = String(donorId || "").trim().toUpperCase();
    const pin = getSessionPin();
    if (!cleanId || !pin) return [];
    const sb = requireSupabase();
    const { data, error } = await sb.rpc("get_donor_logs", {
      p_donor_id: cleanId,
      p_pin: pin
    });
    if (error) return [];
    return data || [];
  }

  global.RaktDaanDB = {
    isConfigured,
    getSessionPin,
    setCachedActiveDonor,
    getCachedActiveDonor,
    signOutDonor,
    listHospitals,
    listDonors,
    findDonorById,
    getDonorContact,
    registerDonor,
    authenticateDonor,
    toggleDonorOnline,
    updateDonorProfile,
    deleteDonorAccount,
    hasReportedDonor,
    reportDonor,
    logDonation,
    listDonationLogs
  };
})(window);
