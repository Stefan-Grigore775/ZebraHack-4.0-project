// Client minimal pentru API-ul ZebraHack (folosit de harta APV).
// URL-ul și cheia vin din configurația comună: js/config.js.
const { apiUrl: API_URL, appKey: APP_KEY } = window.ZEBRAHACK_CONFIG;

async function getData(path, params = {}, signal) {
  const url = new URL(API_URL + path);
  url.search = new URLSearchParams(params);
  const response = await fetch(url, { signal, headers: { "X-App-Key": APP_KEY } });
  if (!response.ok) throw new Error(`ZebraHack · HTTP ${response.status}`);
  return response.json();
}
