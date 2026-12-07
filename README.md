# 🩸 RaktDaan Goa (`raktdaan.in`)

> **Find Blood. Save Life. No Login Needed.** 🚑  
> A zero-login, offline-ready emergency blood donor network engineered specifically for Goa, India. 🇮🇳

![How RaktDaan Goa Works](assets/how-it-works.png)

---

## 🎯 Overview

In medical emergencies, families lose critical minutes scrolling through outdated WhatsApp forwards and calling unreachable numbers. **RaktDaan** connects hospital seekers across North and South Goa with verified, ready-to-donate locals in under **30 seconds**, while safeguarding donor health and privacy under India's **Digital Personal Data Protection (DPDP) Act**.

---

## ✨ Key Features

- 🔍 **Zero-Login Seeker Search (< 30 Seconds):** Filter live donors by blood group (`A+`, `A-`, `B+`, `B-`, `O+`, `O-`, `AB+`, `AB-`), Goa taluka, or preferred blood bank—with automatic **Smart Blood Compatibility** fallback when exact matches are offline.
- 🪪 **Offline QR + NFC Donor Pass:** Donors register once with a 4-digit PIN to receive an instant Digi-Card cached locally via PWA Service Workers (`sw.js`) for zero-signal hospital basements, complete with PNG export and Android Web NFC (`NDEFReader`) tag writing.
- ⏱️ **6-Hour Auto-Expiring Availability:** Active donor status automatically expires after 6 hours so seekers never waste time calling stale listings.
- 🏥 **Hospital Gate Verification & 90-Day Medical Cooldown:** Blood bank staff scan the donor's QR code or tap their NFC tag (`verify.html?id=RD-GOA-XXXX`) to confirm screening eligibility and lock the donor offline for **90 days** post-donation using a server-verified Hospital Staff PIN.
- 📍 **Verified Goa Blood Bank Directory:** Direct 24x7 emergency lines, Google Maps navigation, and 1-click **e-RaktKosh Goa** stock lookup across GMC Bambolim, Asilo Mapusa, Hospicio Margao, Manipal Dona Paula, and SDH Ponda.
- 📢 **Urgent Goa WhatsApp Broadcast:** Pre-filled emergency alert generator for rapid sharing across Goa WhatsApp groups on low-bandwidth 2G/3G connections.

---

## ⚙️ How It Works

1. **🪪 Donor Registers (30 Seconds):** Enters name, blood group, Goa taluka, phone number, and a 4-digit PIN -> receives an instant **QR + NFC Digi-Card** cached offline on their phone.
2. **🔍 Seeker Searches (Zero Login):** Filters by blood group and taluka -> connects via **1-tap Call or WhatsApp** (with anti-scraping contact protection) or triggers a **WhatsApp Emergency Broadcast**.
3. **🏥 Hospital Verifies & Locks (90-Day Cooldown):** Blood bank staff scan the donor's QR/NFC pass -> enter the **Hospital Staff PIN** -> profile automatically locks offline for **90 days** to protect donor recovery.

---

## 🛡️ Privacy & Security Architecture

- 🔒 **Row Level Security (RLS):** Direct `SELECT`, `INSERT`, `UPDATE`, and `DELETE` access on `public.donors`, `public.donation_logs`, and `public.app_settings` is revoked from public roles. Public search queries read exclusively from the restricted `public.donors_public` view.
- 🔐 **Server-Side `bcrypt` PIN Hashing:** Donor PINs and Hospital Staff PINs are hashed in PostgreSQL via `pgcrypto` (`crypt(..., gen_salt('bf'))`) and verified strictly inside `SECURITY DEFINER` RPC functions.
- 📵 **Anti-Scraping Contact Protection:** Raw donor phone numbers are excluded from public search listings and retrieved only on-demand per active donor via `get_donor_contact()`.
- 🗑️ **DPDP Act Right to Erasure:** Donors can permanently erase their profile, phone number, and donation logs in one tap (`delete_donor_account()`).
- 🌐 **Hardened HTTP Headers:** Configured via `vercel.json` and `_headers` (`HSTS`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and strict `Permissions-Policy`).

---

## 🧰 Tech Stack

- 🎨 **Frontend:** HTML5, Tailwind CSS, Vanilla JavaScript (ES6+), PWA (`manifest.json` + Network-First `sw.js`)
- 📱 **Client APIs & Libraries:** `qrcode.js` (QR generation), `html2canvas` (PNG Digi-Card download), `html5-qrcode` (camera scanner), Web NFC API (`NDEFReader`)
- 🗄️ **Backend & Database:** Supabase PostgreSQL (`ap-south-1` Mumbai), Row Level Security (RLS), `pgcrypto`, PL/pgSQL `SECURITY DEFINER` RPCs
- 🚀 **Hosting:** Static HTTPS deployment on Vercel / Cloudflare Pages

---

## 📁 Project Structure

```text
├── index.html          # 🏠 Main SPA (Find Blood, Digi-Card, Register, Dashboard, Hospitals, QR Portal)
├── verify.html         # 🏥 Standalone hospital-gate QR/NFC donor verification page
├── app.js              # ⚡ SPA routing, state management, compatibility engine & UI controller
├── verify.js           # 🔐 Standalone verification & staff PIN donation logger
├── style.css           # 🎨 Dark-mode design tokens & mobile-first tap targets
├── manifest.json       # 📲 PWA manifest
├── sw.js               # 📡 Service Worker for offline Digi-Card caching
├── icon.svg            # 🩸 App icon
├── vercel.json         # 🛡️ Vercel security headers
├── _headers            # 🛡️ Cloudflare Pages / Netlify security headers
├── assets/
│   └── how-it-works.png # 🖼️ Architecture & workflow diagram
├── js/
│   ├── config.js       # 🔑 Public Supabase URL/Anon key, Goa talukas & hospital constants
│   ├── cooldown.js     # ⏳ 90-day cooldown math, 6-hr window helper & compatibility matrix
│   ├── db.js           # 🗄️ Supabase RPC client & offline Digi-Card cache
│   └── qr.js           # 📷 QR generator, PNG exporter, Web NFC writer & camera scanner
└── supabase/
    └── schema.sql      # 🧩 PostgreSQL tables, RLS policies, hashed PINs & RPC functions
```
