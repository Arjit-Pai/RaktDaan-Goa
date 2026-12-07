/**
 * RaktDaan v2.0 QR & Web NFC Module
 * - Digital Donor Card (Digi-Card) QR rendering via qrcode.js (https://raktdaan.in/verify.html?id=...)
 * - High-DPI PNG Download via html2canvas
 * - Android Web NFC (NDEFReader) NTAG213 tag writer (auto-hidden on iOS/Desktop)
 * - Hospital Camera QR Scanner via html5-qrcode
 */
(function (global) {
  let activeScanner = null;
  let scannerRunning = false;

  function renderQrInto(containerEl, payloadText, size = 132) {
    if (!containerEl) return;
    containerEl.innerHTML = "";
    if (typeof global.QRCode === "function") {
      new global.QRCode(containerEl, {
        text: payloadText,
        width: size,
        height: size,
        colorDark: "#0D0D0D",
        colorLight: "#FFFFFF",
        correctLevel: global.QRCode.CorrectLevel.M
      });
    } else {
      containerEl.innerHTML = `<div class="p-3 text-xs text-black bg-white rounded break-all">${escapeHtml(payloadText)}</div>`;
    }
  }

  function renderDigiCardMarkup(donor, options = {}) {
    const core = global.RaktDaanCore;
    const cd = core.evaluateCooldown(donor.last_donated_at);
    const payload = core.buildQrPayload(donor);
    const statusText = cd.inCooldown
      ? `COOLDOWN (${cd.daysRemaining}d left)`
      : "ELIGIBLE TO DONATE";
    const statusColor = cd.inCooldown ? "#D32F2F" : "#4CAF50";
    const statusBg = cd.inCooldown ? "rgba(211, 47, 47, 0.16)" : "rgba(76, 175, 80, 0.16)";
    const lastText = donor.last_donated_at ? core.formatDateDisplay(donor.last_donated_at) : "First-time Donor";
    const cardDomId = options.cardId || "digi-card-capture";

    return {
      payload,
      html: `
        <div id="${escapeHtml(cardDomId)}" class="digi-card digi-card-sheen relative overflow-hidden rounded-2xl border border-[#2D1616] bg-gradient-to-br from-[#1B1010] via-[#161616] to-[#0D0D0D] p-5 text-[#E8E8E8] shadow-2xl max-w-md w-full mx-auto">
          <div class="flex items-start justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <div class="font-display text-xl font-extrabold tracking-tight">
                Rakt<span class="text-[#D32F2F]">Daan</span>
              </div>
              <div class="text-[10px] uppercase tracking-[0.22em] text-[#888888] mt-0.5">
                Goa QR + NFC Donor Pass
              </div>
            </div>
            <div class="flex flex-col items-end">
              <span class="font-display text-2xl font-extrabold px-3 py-1 rounded-xl bg-[#D32F2F] text-white leading-none shadow">
                ${escapeHtml(donor.blood_group)}
              </span>
              <span class="mt-1.5 text-xs font-mono font-semibold text-[#EF9A9A]">
                ${escapeHtml(donor.id)}
              </span>
            </div>
          </div>

          <div class="mt-4 grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-4 items-center">
            <div class="space-y-2.5">
              <div>
                <div class="text-[11px] uppercase tracking-wider text-[#888888]">Donor Name</div>
                <div class="text-lg font-bold text-[#E8E8E8] leading-tight">${escapeHtml(donor.full_name)}</div>
              </div>
              <div class="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <div class="text-[10px] uppercase tracking-wider text-[#888888]">City</div>
                  <div class="font-medium text-[#E8E8E8]">${escapeHtml(donor.city)}, Goa</div>
                </div>
                <div>
                  <div class="text-[10px] uppercase tracking-wider text-[#888888]">Last Donated</div>
                  <div class="font-medium text-[#E8E8E8]">${escapeHtml(lastText)}</div>
                </div>
              </div>
              <div>
                <div class="text-[10px] uppercase tracking-wider text-[#888888]">Preferred Hospital</div>
                <div class="text-xs font-medium text-[#E8E8E8] line-clamp-2">${escapeHtml(donor.preferred_hospital)}</div>
              </div>
              <div class="pt-1">
                <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold tracking-wide"
                      style="color: ${statusColor}; background: ${statusBg}; border: 1px solid ${statusColor}44;">
                  <span class="w-2 h-2 rounded-full" style="background: ${statusColor};"></span>
                  ${statusText}
                </span>
              </div>
            </div>

            <div class="flex flex-col items-center justify-center bg-white p-2.5 rounded-xl shadow-inner mx-auto sm:mx-0">
              <div data-qr-target class="w-[132px] h-[132px] flex items-center justify-center"></div>
              <span class="mt-1 text-[9px] font-bold tracking-widest text-black/70 uppercase">Scan at Blood Bank</span>
            </div>
          </div>

          <div class="mt-4 pt-3 border-t border-white/10 flex items-center justify-between text-[10px] text-[#888888]">
            <span>raktdaan.in/verify.html</span>
            <span>90-Day Cooldown Enforced</span>
          </div>
        </div>
      `
    };
  }

  function mountDigiCard(containerEl, donor, options = {}) {
    if (!containerEl || !donor) return;
    const { payload, html } = renderDigiCardMarkup(donor, options);
    containerEl.innerHTML = html;
    const qrTarget = containerEl.querySelector("[data-qr-target]");
    renderQrInto(qrTarget, payload, 132);
  }

  async function downloadDigiCardPng(cardEl, donorId) {
    if (!cardEl) throw new Error("Digi-Card element not found.");
    if (typeof global.html2canvas !== "function") {
      throw new Error("html2canvas library is still loading. Please try again.");
    }
    const canvas = await global.html2canvas(cardEl, {
      backgroundColor: "#0D0D0D",
      scale: 2,
      useCORS: true,
      logging: false
    });
    const link = document.createElement("a");
    link.download = `RaktDaan-Pass-${donorId || "Donor"}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  }

  function isWebNfcSupported() {
    return typeof global.NDEFReader === "function";
  }

  async function writeNfcTag(donor) {
    if (!isWebNfcSupported()) {
      throw new Error("Web NFC is supported on Android Chrome over HTTPS only.");
    }
    const verifyUrl = global.RaktDaanCore.buildVerifyUrl(donor);
    const ndef = new global.NDEFReader();
    await ndef.write({
      records: [
        { recordType: "url", data: verifyUrl }
      ]
    });
    return verifyUrl;
  }

  async function startCameraScanner(elementId, onScanSuccess, onScanError) {
    if (typeof global.Html5Qrcode !== "function") {
      throw new Error("QR scanner library not loaded. Use Manual ID lookup below.");
    }
    await stopCameraScanner();
    activeScanner = new global.Html5Qrcode(elementId);
    scannerRunning = true;

    try {
      await activeScanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 230, height: 230 } },
        (decodedText) => {
          if (onScanSuccess) onScanSuccess(decodedText);
        },
        () => {
          // frame decode miss is normal
        }
      );
    } catch (err) {
      scannerRunning = false;
      activeScanner = null;
      if (onScanError) onScanError(err);
      throw err;
    }
  }

  async function stopCameraScanner() {
    if (activeScanner && scannerRunning) {
      try {
        await activeScanner.stop();
        await activeScanner.clear();
      } catch (_) {
        // ignore stop errors
      }
    }
    scannerRunning = false;
    activeScanner = null;
  }

  function isScannerRunning() {
    return scannerRunning;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  global.RaktDaanQR = {
    mountDigiCard,
    downloadDigiCardPng,
    isWebNfcSupported,
    writeNfcTag,
    startCameraScanner,
    stopCameraScanner,
    isScannerRunning
  };
})(window);
