(function () {
  // Set your live Render backend URL here before deploying frontend/ to Vercel:
  // e.g. "https://vani-api.onrender.com"
  // Leave empty ("") for same-origin local server testing.
  var storedOverride = "";
  try {
    storedOverride = localStorage.getItem("vani_api_base_url") || "";
  } catch {}

  window.VANI_API_BASE_URL = window.VANI_API_BASE_URL || storedOverride || "";
  window.VANI_GOOGLE_CLIENT_ID = window.VANI_GOOGLE_CLIENT_ID || "";
})();
