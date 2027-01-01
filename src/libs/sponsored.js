// Dawn Studio sponsored strip — link config.
//
// ONE place to edit. Each entry: `url` + the pill's label/colors.
// Empty `url` ("") hides that pill; fill it in later and the button
// appears automatically — no code changes needed.
const SPONSORED_LINKS = {
  // Hector's own product — always set, never carries rel="sponsored".
  tipJar: {
    label: "☕ Tip jar",
    url: "https://dawnlimited.gumroad.com/l/openq-tip",
    bg: "#F0A832",
    color: "#000",
  },
  // Referral links — render with rel="noopener sponsored".
  wise: {
    label: "Send money abroad",
    url: "https://wise.com/invite/dic/hotungc3",
    bg: "#9FE870",
    color: "#000",
  },
  coinbase: {
    label: "Buy crypto",
    url: "https://advanced.coinbase.com/join/F95MLKD?src=referral-link",
    bg: "#0052FF",
    color: "#fff",
  },
  binance: {
    label: "Trade on Binance",
    url: "https://www.binance.com/activity/referral-entry/CPA?ref=CPA_0027L6WVRQ",
    bg: "#F0B90B",
    color: "#000",
  },
  // Placeholders — urls stay "" until Hector pastes real links in.
  airalo: {
    label: "eSIMs for travel",
    url: "",
    bg: "#00d67d",
    color: "#000",
  },
  koinly: {
    label: "Crypto taxes",
    url: "",
    bg: "#7c5cfc",
    color: "#fff",
  },
  airwallex: {
    label: "Business banking",
    url: "",
    bg: "#ff6b35",
    color: "#000",
  },
};

export const STORAGE_KEY = "dawn_sponsored_hidden";

const hasUrl = (entry) => Boolean(entry && entry.url);

// Ordered list of referral pills with real urls (tip jar is rendered first,
// separately, because it is Hector's own product, not a referral).
const REFERRAL_ORDER = ["wise", "coinbase", "binance", "airalo", "koinly", "airwallex"];

export const tipJar = () => SPONSORED_LINKS.tipJar;

export const visibleReferralLinks = () =>
  REFERRAL_ORDER.map((id) => ({ id, ...SPONSORED_LINKS[id] })).filter((entry) =>
    hasUrl(entry)
  );

export default SPONSORED_LINKS;

// --- Hide flow ------------------------------------------------------------
// The strip renders nothing ONLY while dawn_sponsored_hidden === "1". The
// flag is only ever written by the "Hide sponsored strip" toggle in
// Settings — verification alone never sets it, and dawn_supporter alone
// never hides the strip. The old honor-system × is gone.
//
// SPONSORED_HIDE_EVENT keeps the strip in sync without a reload: the strip
// re-reads localStorage whenever the settings page changes the flag in the
// same tab; the native "storage" event covers other tabs.
export const SPONSORED_HIDE_EVENT = "dawn:sponsored-hidden-changed";

export const isSponsoredHidden = () => {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false; // storage unavailable — strip stays visible
  }
};

export const setSponsoredHidden = (hidden) => {
  try {
    if (hidden) localStorage.setItem(STORAGE_KEY, "1");
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(SPONSORED_HIDE_EVENT));
  }
};

// --- Supporter status ------------------------------------------------------
// Set once on a successful license-key verification; never auto-cleared.
// Being a supporter alone does NOT hide the strip (see hide flow above).
// For future supporter-gated features — nothing is gated yet.
export const SUPPORTER_KEY = "dawn_supporter";

export const isSupporter = () => {
  try {
    return localStorage.getItem(SUPPORTER_KEY) === "1";
  } catch {
    return false;
  }
};

export const setSupporter = () => {
  try {
    localStorage.setItem(SUPPORTER_KEY, "1");
  } catch {
    // ignore
  }
};

// --- Stored tip key ------------------------------------------------------
// The tipper's own license key, persisted on THEIR device so Settings can
// pre-fill it (and copy it for reuse on other devices/apps). This is the
// user's own key on their own device — localStorage is fine. It is never
// sent anywhere except /api/verify-tip, and only on an explicit Verify
// click (never auto-submitted on load).
export const TIP_KEY_STORAGE_KEY = "dawn_tip_license_key";

export const getStoredTipKey = () => {
  try {
    return localStorage.getItem(TIP_KEY_STORAGE_KEY) || "";
  } catch {
    return "";
  }
};

export const setStoredTipKey = (key) => {
  try {
    localStorage.setItem(TIP_KEY_STORAGE_KEY, key);
  } catch {
    // ignore
  }
};
