// ==========================================
// KONFIGURÁCIÓ
// API_URL:
//   ''      → automatikus: ha az oldal a server/server.js-ről érkezik (http://localhost:3000), az /api használatos.
//             Ha fájlként nyitod meg (file://), az alkalmazás szerver nélkül, csak LocalStorage-zal működik.
//   'https://sajat-szerver.hu' → külön futtatott szerver (ilyenkor a szerveren állítsd be: FP_CORS_ORIGIN)
//   'off'   → a szerver használata kikapcsolva
// ==========================================
window.FP_CONFIG = {
  API_URL: '',
  SYNC_INTERVAL_MS: 20000   // ennyi időnként kérdezi le az újdonságokat (csoport, értesítések)
};
