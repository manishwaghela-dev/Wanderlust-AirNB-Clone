const KNOWN_COORDINATES = {
  malibu: { lat: 34.0259, lng: -118.7798 },
  "new york city": { lat: 40.7128, lng: -74.006 },
  aspen: { lat: 39.1911, lng: -106.8175 },
  florence: { lat: 43.7696, lng: 11.2558 },
  portland: { lat: 45.5152, lng: -122.6784 },
  cancun: { lat: 21.1619, lng: -86.8515 },
  "lake tahoe": { lat: 39.0968, lng: -120.0324 },
  "los angeles": { lat: 34.0522, lng: -118.2437 },
  verbier: { lat: 46.0961, lng: 7.2286 },
  "serengeti national park": { lat: 2.3333, lng: 34.8333 },
  amsterdam: { lat: 52.3676, lng: 4.9041 },
  fiji: { lat: -17.7134, lng: 178.065 },
  cotswolds: { lat: 51.833, lng: -1.8433 },
  boston: { lat: 42.3601, lng: -71.0589 },
  bali: { lat: -8.4095, lng: 115.1889 },
  banff: { lat: 51.1784, lng: -115.5708 },
  miami: { lat: 25.7617, lng: -80.1918 },
  phuket: { lat: 7.8804, lng: 98.3923 },
  "scottish highlands": { lat: 57.12, lng: -4.71 },
  dubai: { lat: 25.2048, lng: 55.2708 },
  montana: { lat: 46.8797, lng: -110.3626 },
  mykonos: { lat: 37.4467, lng: 25.3289 },
  "lake como": { lat: 46.016, lng: 9.2572 },
  charleston: { lat: 32.7765, lng: -79.9311 },
  tokyo: { lat: 35.6762, lng: 139.6503 },
  "new hampshire": { lat: 43.1939, lng: -71.5724 },
  maldives: { lat: 3.2028, lng: 73.2207 },
  "costa rica": { lat: 9.7489, lng: -83.7534 },
  udaipur: { lat: 24.5854, lng: 73.7125 },
  goa: { lat: 15.2993, lng: 74.124 },
  jaipur: { lat: 26.9124, lng: 75.7873 },
  manali: { lat: 32.2432, lng: 77.1892 },
  paris: { lat: 48.8566, lng: 2.3522 },
  london: { lat: 51.5072, lng: -0.1276 },
};

const COUNTRY_FALLBACKS = {
  "united states": { lat: 39.8283, lng: -98.5795 },
  italy: { lat: 41.8719, lng: 12.5674 },
  mexico: { lat: 23.6345, lng: -102.5528 },
  switzerland: { lat: 46.8182, lng: 8.2275 },
  tanzania: { lat: -6.369, lng: 34.8888 },
  netherlands: { lat: 52.1326, lng: 5.2913 },
  "united kingdom": { lat: 55.3781, lng: -3.436 },
  indonesia: { lat: -0.7893, lng: 113.9213 },
  canada: { lat: 56.1304, lng: -106.3468 },
  thailand: { lat: 15.87, lng: 100.9925 },
  "united arab emirates": { lat: 23.4241, lng: 53.8478 },
  greece: { lat: 39.0742, lng: 21.8243 },
  japan: { lat: 36.2048, lng: 138.2529 },
  india: { lat: 20.5937, lng: 78.9629 },
  france: { lat: 46.2276, lng: 2.2137 },
};

function lookupOfflineCoordinates(location = "", country = "") {
  const locLower = location.toLowerCase();
  for (const [key, coords] of Object.entries(KNOWN_COORDINATES)) {
    if (locLower.includes(key)) {
      return { ...coords };
    }
  }
  const countryLower = country.toLowerCase().trim();
  if (COUNTRY_FALLBACKS[countryLower]) {
    return { ...COUNTRY_FALLBACKS[countryLower] };
  }
  return { lat: 20.5937, lng: 78.9629 };
}

async function resolveCoordinates(location = "", country = "") {
  const query = [location, country].filter(Boolean).join(", ").trim();
  if (!query) {
    return { lat: 20.5937, lng: 78.9629 };
  }

  // Check offline cache first for instant resolution of known destinations
  const locLower = location.toLowerCase();
  for (const [key, coords] of Object.entries(KNOWN_COORDINATES)) {
    if (locLower.includes(key)) {
      return { ...coords };
    }
  }

  // Best-effort Nominatim lookup when network is available
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      headers: { "User-Agent": "WanderLust-App/1.0" },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const results = await res.json();
      if (Array.isArray(results) && results.length > 0) {
        const lat = Number.parseFloat(results[0].lat);
        const lng = Number.parseFloat(results[0].lon);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          return { lat, lng };
        }
      }
    }
  } catch {
    // Offline or timeout — fall back cleanly
  }

  return lookupOfflineCoordinates(location, country);
}

module.exports = { resolveCoordinates, lookupOfflineCoordinates };
