const KNOWN_COORDINATES = {
  malibu: { lat: 34.0259, lng: -118.7798, country: "United States", displayName: "Malibu, California, United States" },
  "new york city": { lat: 40.7128, lng: -74.006, country: "United States", displayName: "New York City, New York, United States" },
  "new york": { lat: 40.7128, lng: -74.006, country: "United States", displayName: "New York, United States" },
  aspen: { lat: 39.1911, lng: -106.8175, country: "United States", displayName: "Aspen, Colorado, United States" },
  florence: { lat: 43.7696, lng: 11.2558, country: "Italy", displayName: "Florence, Tuscany, Italy" },
  portland: { lat: 45.5152, lng: -122.6784, country: "United States", displayName: "Portland, Oregon, United States" },
  cancun: { lat: 21.1619, lng: -86.8515, country: "Mexico", displayName: "Cancun, Quintana Roo, Mexico" },
  "lake tahoe": { lat: 39.0968, lng: -120.0324, country: "United States", displayName: "Lake Tahoe, California, United States" },
  "los angeles": { lat: 34.0522, lng: -118.2437, country: "United States", displayName: "Los Angeles, California, United States" },
  verbier: { lat: 46.0961, lng: 7.2286, country: "Switzerland", displayName: "Verbier, Valais, Switzerland" },
  "serengeti national park": { lat: -2.3333, lng: 34.8333, country: "Tanzania", displayName: "Serengeti National Park, Tanzania" },
  amsterdam: { lat: 52.3676, lng: 4.9041, country: "Netherlands", displayName: "Amsterdam, North Holland, Netherlands" },
  fiji: { lat: -17.7134, lng: 178.065, country: "Fiji", displayName: "Fiji Islands" },
  cotswolds: { lat: 51.833, lng: -1.8433, country: "United Kingdom", displayName: "Cotswolds, England, United Kingdom" },
  boston: { lat: 42.3601, lng: -71.0589, country: "United States", displayName: "Boston, Massachusetts, United States" },
  bali: { lat: -8.4095, lng: 115.1889, country: "Indonesia", displayName: "Bali, Indonesia" },
  banff: { lat: 51.1784, lng: -115.5708, country: "Canada", displayName: "Banff, Alberta, Canada" },
  miami: { lat: 25.7617, lng: -80.1918, country: "United States", displayName: "Miami, Florida, United States" },
  phuket: { lat: 7.8804, lng: 98.3923, country: "Thailand", displayName: "Phuket, Thailand" },
  "scottish highlands": { lat: 57.12, lng: -4.71, country: "United Kingdom", displayName: "Scottish Highlands, Scotland, United Kingdom" },
  dubai: { lat: 25.2048, lng: 55.2708, country: "United Arab Emirates", displayName: "Dubai, United Arab Emirates" },
  montana: { lat: 46.8797, lng: -110.3626, country: "United States", displayName: "Montana, United States" },
  mykonos: { lat: 37.4467, lng: 25.3289, country: "Greece", displayName: "Mykonos, South Aegean, Greece" },
  "lake como": { lat: 46.016, lng: 9.2572, country: "Italy", displayName: "Lake Como, Lombardy, Italy" },
  charleston: { lat: 32.7765, lng: -79.9311, country: "United States", displayName: "Charleston, South Carolina, United States" },
  tokyo: { lat: 35.6762, lng: 139.6503, country: "Japan", displayName: "Tokyo, Japan" },
  "new hampshire": { lat: 43.1939, lng: -71.5724, country: "United States", displayName: "New Hampshire, United States" },
  maldives: { lat: 3.2028, lng: 73.2207, country: "Maldives", displayName: "Maldives" },
  "costa rica": { lat: 9.7489, lng: -83.7534, country: "Costa Rica", displayName: "Costa Rica" },
  udaipur: { lat: 24.5854, lng: 73.7125, country: "India", displayName: "Udaipur, Rajasthan, India" },
  goa: { lat: 15.2993, lng: 74.124, country: "India", displayName: "Goa, India" },
  jaipur: { lat: 26.9124, lng: 75.7873, country: "India", displayName: "Jaipur, Rajasthan, India" },
  manali: { lat: 32.2432, lng: 77.1892, country: "India", displayName: "Manali, Himachal Pradesh, India" },
  pune: { lat: 18.5204, lng: 73.8567, country: "India", displayName: "Pune, Maharashtra, India" },
  mumbai: { lat: 19.076, lng: 72.8777, country: "India", displayName: "Mumbai, Maharashtra, India" },
  bengaluru: { lat: 12.9716, lng: 77.5946, country: "India", displayName: "Bengaluru, Karnataka, India" },
  delhi: { lat: 28.6139, lng: 77.209, country: "India", displayName: "New Delhi, Delhi, India" },
  shimla: { lat: 31.1048, lng: 77.1734, country: "India", displayName: "Shimla, Himachal Pradesh, India" },
  ooty: { lat: 11.4102, lng: 76.695, country: "India", displayName: "Ooty, Tamil Nadu, India" },
  lonavala: { lat: 18.7557, lng: 73.4091, country: "India", displayName: "Lonavala, Maharashtra, India" },
  mahabaleshwar: { lat: 17.9307, lng: 73.6477, country: "India", displayName: "Mahabaleshwar, Maharashtra, India" },
  rishikesh: { lat: 30.0869, lng: 78.2676, country: "India", displayName: "Rishikesh, Uttarakhand, India" },
  kochi: { lat: 9.9312, lng: 76.2673, country: "India", displayName: "Kochi, Kerala, India" },
  darjeeling: { lat: 27.041, lng: 88.2663, country: "India", displayName: "Darjeeling, West Bengal, India" },
  paris: { lat: 48.8566, lng: 2.3522, country: "France", displayName: "Paris, Ile-de-France, France" },
  london: { lat: 51.5072, lng: -0.1276, country: "United Kingdom", displayName: "London, England, United Kingdom" },
};

function isValidCoordinates(lat, lng) {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function lookupOfflineCoordinates(location = "", country = "") {
  const locLower = String(location || "").toLowerCase().trim();
  const countryLower = String(country || "").toLowerCase().trim();
  if (!locLower) return null;

  for (const [key, entry] of Object.entries(KNOWN_COORDINATES)) {
    if (locLower === key || locLower.includes(key)) {
      if (!countryLower || entry.country.toLowerCase() === countryLower || entry.country.toLowerCase().includes(countryLower)) {
        return {
          lat: entry.lat,
          lng: entry.lng,
          formattedAddress: entry.displayName,
          source: "known_destination",
        };
      }
    }
  }
  return null;
}

function searchOfflineSuggestions(query = "", limit = 6) {
  const q = String(query || "").toLowerCase().trim();
  if (!q) return [];

  const matches = [];
  const seen = new Set();
  for (const [key, entry] of Object.entries(KNOWN_COORDINATES)) {
    const haystack = `${key} ${entry.displayName}`.toLowerCase();
    if (haystack.includes(q)) {
      const coordKey = `${entry.lat},${entry.lng}`;
      if (seen.has(coordKey)) continue;
      seen.add(coordKey);
      const parts = entry.displayName.split(",").map((s) => s.trim());
      matches.push({
        displayName: entry.displayName,
        location: parts[0] || key,
        country: entry.country,
        lat: entry.lat,
        lng: entry.lng,
        source: "offline_cache",
      });
    }
    if (matches.length >= limit) break;
  }
  return matches;
}

async function searchLocations(query = "", limit = 6) {
  const cleanQuery = String(query || "").trim();
  if (cleanQuery.length < 2) {
    return { results: [], source: "none" };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=${limit}&q=${encodeURIComponent(cleanQuery)}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": "WanderLust-Academic-Project/1.0",
        "Accept-Language": "en",
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        const mapped = data
          .map((item) => {
            const lat = Number.parseFloat(item.lat);
            const lng = Number.parseFloat(item.lon);
            if (!isValidCoordinates(lat, lng)) return null;
            const addr = item.address || {};
            const city =
              addr.city ||
              addr.town ||
              addr.village ||
              addr.suburb ||
              addr.county ||
              addr.state ||
              item.name ||
              cleanQuery;
            const country = addr.country || "";
            return {
              displayName: item.display_name,
              location: city,
              country,
              lat,
              lng,
              source: "nominatim",
            };
          })
          .filter(Boolean);

        if (mapped.length > 0) {
          return { results: mapped, source: "nominatim" };
        }
      }
      const offline = searchOfflineSuggestions(cleanQuery, limit);
      return { results: offline, source: offline.length ? "offline_cache" : "nominatim" };
    }
  } catch {
    // Network unreachable or timeout — fall back to known destinations only (never fake defaults)
  }

  const offline = searchOfflineSuggestions(cleanQuery, limit);
  return { results: offline, source: offline.length ? "offline_cache" : "unavailable" };
}

async function reverseGeocode(lat, lng) {
  if (!isValidCoordinates(lat, lng)) {
    return null;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": "WanderLust-Academic-Project/1.0",
        "Accept-Language": "en",
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const item = await res.json();
      const addr = item.address || {};
      const city =
        addr.city ||
        addr.town ||
        addr.village ||
        addr.suburb ||
        addr.county ||
        addr.state ||
        "";
      const country = addr.country || "";
      return {
        lat,
        lng,
        location: city,
        country,
        displayName: item.display_name || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
        source: "nominatim",
      };
    }
  } catch {
    // Graceful fallback with coordinates only
  }
  return {
    lat,
    lng,
    location: "",
    country: "",
    displayName: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
    source: "manual_pin",
  };
}

async function resolveCoordinates(location = "", country = "") {
  const query = [location, country].filter(Boolean).join(", ").trim();
  if (!query) {
    return null;
  }

  const known = lookupOfflineCoordinates(location, country);
  if (known) {
    return known;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=1&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": "WanderLust-Academic-Project/1.0",
        "Accept-Language": "en",
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const results = await res.json();
      if (Array.isArray(results) && results.length > 0) {
        const lat = Number.parseFloat(results[0].lat);
        const lng = Number.parseFloat(results[0].lon);
        if (isValidCoordinates(lat, lng)) {
          return {
            lat,
            lng,
            formattedAddress: results[0].display_name || query,
            source: "nominatim",
          };
        }
      }
    }
  } catch {
    // Network unavailable or timeout — do NOT return random/default coordinates
  }

  return null;
}

module.exports = {
  isValidCoordinates,
  resolveCoordinates,
  lookupOfflineCoordinates,
  searchLocations,
  reverseGeocode,
};
