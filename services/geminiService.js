const { GoogleGenAI } = require("@google/genai");
const { LISTING_CATEGORIES } = require("../schema.js");

const PRIMARY_MODEL = process.env.GEMINI_MODEL || "gemini-4-hydrogen";
const FAST_MODEL = process.env.GEMINI_FAST_MODEL || "gemini-3.5-flash-lite";

function getClient() {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "").trim();
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({ apiKey });
}

function isGeminiConfigured() {
  return Boolean((process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "").trim());
}

function parseJsonSafe(rawText) {
  if (!rawText || typeof rawText !== "string") return null;
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

// Deterministic fallback parser when GEMINI_API_KEY is unset or unavailable
function fallbackParseSearch(query = "") {
  const q = query.trim();
  const lower = q.toLowerCase();

  let maxPrice = null;
  const underMatch = lower.match(/(?:under|below|less than|max|<=?)\s*(?:₹|rs\.?|inr|\$)?\s*(\d[\d,]*)/i);
  if (underMatch) {
    maxPrice = Number(underMatch[1].replace(/,/g, ""));
  }

  let category = "";
  if (/beach|ocean|sea|island|coast|surf/.test(lower)) category = "Beachfront";
  else if (/mountain|ski|alps|snow|peak|hill/.test(lower)) category = "Mountain";
  else if (/cabin|treehouse|woods|forest/.test(lower)) category = "Cabins";
  else if (/lake|lakefront/.test(lower)) category = "Lakefront";
  else if (/city|urban|downtown|loft|apartment/.test(lower)) category = "City";
  else if (/luxury|villa|penthouse|castle|palace|pool/.test(lower)) category = "Luxury";
  else if (/countryside|village|farm|cottage/.test(lower)) category = "Countryside";

  const stopWords = new Set([
    "a", "an", "the", "in", "at", "on", "for", "with", "under", "below", "less", "than",
    "max", "stay", "stays", "place", "places", "find", "me", "cozy", "romantic", "cheap",
    "affordable", "nice", "best", "night", "per", "rs", "inr", "usd", "getaway", "vacation",
  ]);

  const cleanedTokens = q
    .replace(/(?:under|below|less than|max|<=?)\s*(?:₹|rs\.?|inr|\$)?\s*\d[\d,]*/gi, " ")
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !stopWords.has(w.toLowerCase()));

  return {
    keywords: cleanedTokens.join(" "),
    location: "",
    country: "",
    category,
    maxPrice: Number.isFinite(maxPrice) ? maxPrice : null,
    tripTip:
      "Tip: Compare neighborhood proximity, guest capacity, and recent reviews before locking in your dates.",
    poweredBy: "fallback",
  };
}

async function parseSmartSearchQuery(query) {
  const fallback = fallbackParseSearch(query);
  const client = getClient();
  if (!client || !query || !query.trim()) {
    return fallback;
  }

  try {
    const interaction = await client.interactions.create({
      model: PRIMARY_MODEL,
      store: false,
      system_instruction:
        "You are a travel search parser for WanderLust (an accommodation booking app with prices in INR ₹). Extract structured search filters from the user's natural language query. Keep keywords concise and only set category to one of the allowed categories if clearly implied.",
      input: `Parse this accommodation search query: "${query.trim()}"`,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            keywords: { type: "string" },
            location: { type: "string" },
            country: { type: "string" },
            category: {
              type: "string",
              enum: ["", ...LISTING_CATEGORIES],
            },
            maxPrice: { type: ["number", "null"] },
            tripTip: { type: "string" },
          },
          required: ["keywords", "location", "country", "category", "maxPrice", "tripTip"],
        },
      },
    });

    const parsed = parseJsonSafe(interaction.output_text);
    if (!parsed) return fallback;

    return {
      keywords: typeof parsed.keywords === "string" ? parsed.keywords : fallback.keywords,
      location: typeof parsed.location === "string" ? parsed.location : "",
      country: typeof parsed.country === "string" ? parsed.country : "",
      category: LISTING_CATEGORIES.includes(parsed.category) ? parsed.category : "",
      maxPrice: typeof parsed.maxPrice === "number" && parsed.maxPrice > 0 ? parsed.maxPrice : null,
      tripTip: typeof parsed.tripTip === "string" && parsed.tripTip ? parsed.tripTip : fallback.tripTip,
      poweredBy: "gemini",
    };
  } catch (err) {
    console.warn("Gemini smart search fallback activated:", err.message);
    return fallback;
  }
}

function fallbackDraftListing({ location = "", country = "", category = "Trending", price = "", notes = "" }) {
  const place = location.trim() || country.trim() || "Scenic Retreat";
  const fullLoc = [location.trim(), country.trim()].filter(Boolean).join(", ") || "your destination";
  const cleanNotes = notes.trim();
  const basePrice = Number(price) > 0 ? Number(price) : category === "Luxury" ? 4500 : 1800;

  return {
    title: `${category === "Trending" ? "Charming" : category} Stay in ${place}`,
    description:
      `Welcome to this thoughtfully curated ${category.toLowerCase()} stay in ${fullLoc}. ` +
      (cleanNotes ? `${cleanNotes}. ` : "") +
      `Designed for comfort and convenience with high-speed WiFi, a well-equipped kitchen, and easy access to local attractions.`,
    suggestedPrice: basePrice,
    suggestedAmenities: ["WiFi", "Kitchen", "Air conditioning", "Free parking", "Dedicated workspace"],
    poweredBy: "fallback",
  };
}

async function draftListingWithAI(input) {
  const fallback = fallbackDraftListing(input);
  const client = getClient();
  if (!client) {
    return fallback;
  }

  try {
    const prompt = [
      `Location: ${input.location || "Not specified"}`,
      `Country: ${input.country || "Not specified"}`,
      `Category: ${input.category || "Trending"}`,
      `Target Price (INR/night): ${input.price || "Suggest a realistic INR rate"}`,
      `Host Notes: ${input.notes || "None provided"}`,
    ].join("\n");

    const interaction = await client.interactions.create({
      model: PRIMARY_MODEL,
      store: false,
      system_instruction:
        "You are an expert hospitality copywriter for WanderLust. Write an inviting, accurate listing title (max 80 chars), a vivid 2-3 sentence description (max 450 chars), suggest a realistic nightly rate in INR, and list 4-6 concise amenities. Never invent untrue claims outside the prompt.",
      input: prompt,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            title: { type: "string" },
            description: { type: "string" },
            suggestedPrice: { type: "number" },
            suggestedAmenities: {
              type: "array",
              items: { type: "string" },
            },
          },
          required: ["title", "description", "suggestedPrice", "suggestedAmenities"],
        },
      },
    });

    const parsed = parseJsonSafe(interaction.output_text);
    if (!parsed || !parsed.title || !parsed.description) return fallback;

    return {
      title: String(parsed.title).slice(0, 120),
      description: String(parsed.description).slice(0, 1800),
      suggestedPrice:
        typeof parsed.suggestedPrice === "number" && parsed.suggestedPrice > 0
          ? Math.round(parsed.suggestedPrice)
          : fallback.suggestedPrice,
      suggestedAmenities: Array.isArray(parsed.suggestedAmenities)
        ? parsed.suggestedAmenities.slice(0, 8).map(String)
        : fallback.suggestedAmenities,
      poweredBy: "gemini",
    };
  } catch (err) {
    console.warn("Gemini listing drafter fallback activated:", err.message);
    return fallback;
  }
}

function fallbackSummarizeReviews(reviews = []) {
  if (!reviews.length) {
    return {
      highlights: [],
      considerations: [],
      summaryText: "No guest reviews yet. Be the first to share your experience!",
      poweredBy: "fallback",
    };
  }
  const avg = (reviews.reduce((sum, r) => sum + (Number(r.rating) || 0), 0) / reviews.length).toFixed(1);
  const positive = reviews.filter((r) => r.rating >= 4).slice(0, 3).map((r) => r.comment);
  const critical = reviews.filter((r) => r.rating <= 3).slice(0, 2).map((r) => r.comment);

  return {
    highlights: positive.length ? positive : ["Guests appreciated the location and stay experience."],
    considerations: critical,
    summaryText: `Rated ${avg}/5 across ${reviews.length} guest ${reviews.length === 1 ? "review" : "reviews"}.`,
    poweredBy: "fallback",
  };
}

async function summarizeListingReviews({ title, location, country, reviews = [] }) {
  const fallback = fallbackSummarizeReviews(reviews);
  const client = getClient();
  if (!client || reviews.length === 0) {
    return fallback;
  }

  try {
    const reviewLines = reviews
      .slice(0, 25)
      .map((r, i) => `${i + 1}. [${r.rating}/5] ${r.comment}`)
      .join("\n");

    const interaction = await client.interactions.create({
      model: FAST_MODEL,
      store: false,
      system_instruction:
        "Summarize guest reviews for a vacation rental concisely and objectively. Return 2-4 short highlights, 0-2 considerations (only if mentioned by guests), and a 1-2 sentence summary.",
      input: `Property: ${title} (${location}, ${country})\nReviews:\n${reviewLines}`,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            highlights: { type: "array", items: { type: "string" } },
            considerations: { type: "array", items: { type: "string" } },
            summaryText: { type: "string" },
          },
          required: ["highlights", "considerations", "summaryText"],
        },
      },
    });

    const parsed = parseJsonSafe(interaction.output_text);
    if (!parsed || !parsed.summaryText) return fallback;

    return {
      highlights: Array.isArray(parsed.highlights) ? parsed.highlights.slice(0, 4).map(String) : fallback.highlights,
      considerations: Array.isArray(parsed.considerations)
        ? parsed.considerations.slice(0, 3).map(String)
        : [],
      summaryText: String(parsed.summaryText),
      poweredBy: "gemini",
    };
  } catch (err) {
    console.warn("Gemini review summary fallback activated:", err.message);
    return fallback;
  }
}

function fallbackConciergeAnswer({ listing, question }) {
  const q = (question || "").toLowerCase();
  const amenities = (listing.amenities || []).join(", ") || "standard essentials";
  if (q.includes("guest") || q.includes("people") || q.includes("capacity")) {
    return {
      answer: `${listing.title} accommodates up to ${listing.maxGuests || 4} guests at ₹${(listing.price || 0).toLocaleString("en-IN")}/night.`,
      poweredBy: "fallback",
    };
  }
  if (q.includes("amenity") || q.includes("amenities") || q.includes("wifi") || q.includes("pool")) {
    return {
      answer: `Listed amenities for ${listing.title} include: ${amenities}.`,
      poweredBy: "fallback",
    };
  }
  return {
    answer: `${listing.title} is a ${listing.category || "featured"} stay located in ${listing.location}, ${listing.country} (₹${(listing.price || 0).toLocaleString("en-IN")}/night, up to ${listing.maxGuests || 4} guests). Highlights include: ${amenities}.`,
    poweredBy: "fallback",
  };
}

async function askListingConcierge({ listing, question }) {
  const fallback = fallbackConciergeAnswer({ listing, question });
  const client = getClient();
  if (!client || !question || !question.trim()) {
    return fallback;
  }

  try {
    const context = [
      `Title: ${listing.title}`,
      `Location: ${listing.location}, ${listing.country}`,
      `Category: ${listing.category}`,
      `Price: ₹${listing.price}/night`,
      `Max Guests: ${listing.maxGuests || 4}`,
      `Amenities: ${(listing.amenities || []).join(", ")}`,
      `Description: ${listing.description}`,
    ].join("\n");

    const interaction = await client.interactions.create({
      model: PRIMARY_MODEL,
      store: false,
      system_instruction:
        "You are the WanderLust AI Concierge. Answer guest questions about this property and suggest helpful local destination tips for its city/country. Be concise (2-4 sentences), accurate about property facts, and clearly state if a specific property detail isn't listed.",
      input: `Property Details:\n${context}\n\nGuest Question: ${question.trim()}`,
    });

    const text = interaction.output_text && interaction.output_text.trim();
    if (!text) return fallback;

    return {
      answer: text,
      poweredBy: "gemini",
    };
  } catch (err) {
    console.warn("Gemini concierge fallback activated:", err.message);
    return fallback;
  }
}

module.exports = {
  isGeminiConfigured,
  parseSmartSearchQuery,
  draftListingWithAI,
  summarizeListingReviews,
  askListingConcierge,
};
