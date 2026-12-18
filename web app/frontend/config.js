(function () {
  var storedOverride = "";
  try {
    storedOverride = localStorage.getItem("vani_api_base_url") || "";
  } catch {}

  var isLocalHost = /^(127\.0\.0\.1|localhost)$/i.test(window.location.hostname || "");
  var defaultCloudApi = isLocalHost ? "" : "https://vani-54g3.onrender.com";

  window.VANI_API_BASE_URL = window.VANI_API_BASE_URL || storedOverride || defaultCloudApi;
  window.VANI_GOOGLE_CLIENT_ID = window.VANI_GOOGLE_CLIENT_ID || "";
})();
