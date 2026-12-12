// Configurație comună pentru toate paginile care apelează API-ul ZebraHack.
// Cheie read-only de browser, furnizată pentru site-ul echipei (ZebraHack Pages).
// Se încarcă înaintea scripturilor de pagină; acestea citesc window.ZEBRAHACK_CONFIG.
window.ZEBRAHACK_CONFIG = Object.freeze({
  apiUrl: "https://zebrahack.iqnox.tech/api/v1",
  appKey: "zh4-dffd088ca5f24c49a0637cc8b9ff038c",
});
