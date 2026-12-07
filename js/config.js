/**
 * RaktDaan Goa (raktdaan.in) — Production Configuration
 * Paste your Supabase Project URL and Anon Public Key below
 * (Recommended Region: ap-south-1 Mumbai for sub-50ms latency in Goa).
 */
window.RaktDaanConfig = {
  SUPABASE_URL: "https://bkbxajjdrgzesgjkgziy.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_U5puIszKAlttKsUNgQjhVA_44P8rgrL",

  PUBLIC_BASE_URL: "https://raktdaan.in",
  COOLDOWN_DAYS: 90,
  ONLINE_WINDOW_HOURS: 6,
  MAX_FLAG_COUNT: 3,
  ERAKTKOSH_GOA_URL: "https://www.eraktkosh.in/BLDAHIMS/bloodbank/stockAvailability.cnt",

  BLOOD_GROUPS: ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"],

  // Smart Blood Compatibility Matrix (Recipient Group -> Compatible Donor Groups)
  COMPATIBILITY_MATRIX: {
    "A+": ["A+", "A-", "O+", "O-"],
    "A-": ["A-", "O-"],
    "B+": ["B+", "B-", "O+", "O-"],
    "B-": ["B-", "O-"],
    "AB+": ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"],
    "AB-": ["AB-", "A-", "B-", "O-"],
    "O+": ["O+", "O-"],
    "O-": ["O-"]
  },

  GOA_CITIES: [
    "Panaji",
    "Bambolim",
    "Mapusa",
    "Margao",
    "Vasco",
    "Ponda",
    "Dona Paula",
    "Porvorim",
    "Calangute",
    "Candolim"
  ],

  ELIGIBILITY_CRITERIA: [
    { id: "age", label: "Age", requirement: "18 to 65 years" },
    { id: "weight", label: "Weight", requirement: "Minimum 45 kg" },
    { id: "cooldown", label: "Last Donation", requirement: "90+ days ago (or first-time donor)" },
    { id: "health", label: "Health", requirement: "No fever, cold, or active infection in last 7 days" },
    { id: "alcohol", label: "Alcohol", requirement: "None in the last 24 hours" },
    { id: "pregnancy", label: "Pregnancy", requirement: "Not pregnant or breastfeeding" },
    { id: "infections", label: "Infections", requirement: "No HIV, Hepatitis B/C, or recent Malaria" },
    { id: "medications", label: "Medications", requirement: "No blood thinners or recent antibiotics" }
  ],

  GOA_HOSPITALS_FALLBACK: [
    {
      id: 1,
      name: "Goa Medical College (GMC) Blood Bank",
      city: "Bambolim",
      address: "NH-66, Bambolim, North Goa 403202",
      has_blood_bank: true,
      timings: "24/7 Emergency Blood Bank",
      phone: "08322458727",
      map_url: "https://maps.google.com/?q=Goa+Medical+College+Bambolim"
    },
    {
      id: 2,
      name: "North Goa District Hospital (Asilo)",
      city: "Mapusa",
      address: "Pedem, Mapusa, Goa 403507",
      has_blood_bank: true,
      timings: "24/7 Blood Storage & Transfusion",
      phone: "08322262372",
      map_url: "https://maps.google.com/?q=North+Goa+District+Hospital+Mapusa"
    },
    {
      id: 3,
      name: "South Goa District Hospital (Hospicio)",
      city: "Margao",
      address: "Fatorda, Margao, South Goa 403602",
      has_blood_bank: true,
      timings: "24/7 Blood Bank",
      phone: "08322705664",
      map_url: "https://maps.google.com/?q=South+Goa+District+Hospital+Margao"
    },
    {
      id: 4,
      name: "Manipal Hospital Goa",
      city: "Dona Paula",
      address: "Dr. E Borges Road, Dona Paula, Panaji 403004",
      has_blood_bank: true,
      timings: "24/7 Emergency & Blood Bank",
      phone: "08326632500",
      map_url: "https://maps.google.com/?q=Manipal+Hospital+Goa"
    },
    {
      id: 5,
      name: "Sub-District Hospital Ponda",
      city: "Ponda",
      address: "Tisk, Ponda, Goa 403401",
      has_blood_bank: true,
      timings: "24/7 Blood Storage Unit",
      phone: "08322312115",
      map_url: "https://maps.google.com/?q=Sub+District+Hospital+Ponda"
    }
  ]
};
