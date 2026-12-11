(() => {
  "use strict";

  const FALLBACK_IMG =
    "https://images.unsplash.com/photo-1499793983690-e29da59ef1c2?auto=format&fit=crop&w=800&q=80";

  document.querySelectorAll("img.card-img-top, img.show-img").forEach((img) => {
    img.addEventListener("error", () => {
      if (img.dataset.fallbackApplied) return;
      img.dataset.fallbackApplied = "1";
      img.src = FALLBACK_IMG;
    });
  });

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // 1. AI Smart Search (listings/index.ejs)
  const aiSearchForm = document.getElementById("aiSearchForm");
  if (aiSearchForm) {
    const aiInput = document.getElementById("aiSearchInput");
    const aiBtn = document.getElementById("aiSearchBtn");
    const aiResultsBox = document.getElementById("aiSearchResults");
    const aiResultsGrid = document.getElementById("aiResultsGrid");
    const aiMetaBox = document.getElementById("aiSearchMeta");
    const defaultGrid = document.getElementById("defaultListingsSection");
    const clearAiBtn = document.getElementById("clearAiSearchBtn");

    aiSearchForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const query = aiInput ? aiInput.value.trim() : "";
      if (!query) return;

      const origText = aiBtn.innerHTML;
      aiBtn.disabled = true;
      aiBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Searching...';

      try {
        const res = await fetch("/api/ai/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Search failed");

        const f = data.filters || {};
        const tags = [];
        if (f.category) tags.push(`Category: ${f.category}`);
        if (f.location) tags.push(`Location: ${f.location}`);
        if (f.country) tags.push(`Country: ${f.country}`);
        if (f.maxPrice) tags.push(`Max ₹${Number(f.maxPrice).toLocaleString("en-IN")}/night`);
        if (f.keywords) tags.push(`Keywords: ${f.keywords}`);

        const modeLabel = f.poweredBy === "gemini" ? "Gemini AI" : "Smart Filter Fallback";

        aiMetaBox.innerHTML = `
          <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
            <div>
              <span class="ai-badge me-2">${escapeHtml(modeLabel)}</span>
              <strong>${data.count}</strong> ${data.count === 1 ? "stay" : "stays"} matched
            </div>
            <div class="small text-muted">${tags.map((t) => `<span class="badge bg-light text-dark border me-1">${escapeHtml(t)}</span>`).join("")}</div>
          </div>
          ${f.tripTip ? `<p class="mb-0 small text-secondary"><i class="fa-solid fa-wand-magic-sparkles text-danger me-1"></i>${escapeHtml(f.tripTip)}</p>` : ""}
        `;

        if (!data.listings || data.listings.length === 0) {
          aiResultsGrid.innerHTML = `
            <div class="col-12">
              <div class="alert alert-light border text-center py-4">
                No listings matched those exact criteria. Try broadening your location or budget.
              </div>
            </div>
          `;
        } else {
          aiResultsGrid.innerHTML = data.listings
            .map((item) => {
              const imgUrl = (item.image && item.image.url) || "";
              const price = Number(item.price || 0).toLocaleString("en-IN");
              return `
                <div class="col">
                  <a href="/listings/${escapeHtml(item._id)}" class="listings-link">
                    <div class="card listing-card h-100">
                      <div class="card-img-wrapper">
                        <img src="${escapeHtml(imgUrl)}" class="card-img-top" alt="${escapeHtml(item.title)}" loading="lazy">
                        <span class="category-badge">${escapeHtml(item.category || "Trending")}</span>
                      </div>
                      <div class="card-body pt-2">
                        <div class="fw-semibold text-truncate">${escapeHtml(item.title)}</div>
                        <div class="text-muted small text-truncate">${escapeHtml(item.location)}, ${escapeHtml(item.country)}</div>
                        <div class="mt-1"><span class="fw-bold">&#8377; ${price}</span> <span class="text-muted small">/ night</span></div>
                      </div>
                    </div>
                  </a>
                </div>
              `;
            })
            .join("");
        }

        aiResultsBox.classList.remove("d-none");
        if (defaultGrid) defaultGrid.classList.add("d-none");
      } catch (err) {
        aiMetaBox.innerHTML = `<div class="text-danger small">${escapeHtml(err.message)}</div>`;
        aiResultsBox.classList.remove("d-none");
      } finally {
        aiBtn.disabled = false;
        aiBtn.innerHTML = origText;
      }
    });

    if (clearAiBtn) {
      clearAiBtn.addEventListener("click", () => {
        aiResultsBox.classList.add("d-none");
        if (defaultGrid) defaultGrid.classList.remove("d-none");
        if (aiInput) aiInput.value = "";
      });
    }
  }

  // 2. Host AI Listing Drafter (new.ejs & edit.ejs)
  const aiDraftBtn = document.getElementById("aiDraftBtn");
  if (aiDraftBtn) {
    const statusEl = document.getElementById("aiDraftStatus");
    aiDraftBtn.addEventListener("click", async () => {
      const location = document.getElementById("location")?.value || "";
      const country = document.getElementById("country")?.value || "";
      const category = document.getElementById("category")?.value || "Trending";
      const price = document.getElementById("price")?.value || "";
      const notes = document.getElementById("aiHostNotes")?.value || "";

      const orig = aiDraftBtn.innerHTML;
      aiDraftBtn.disabled = true;
      aiDraftBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Drafting...';
      if (statusEl) statusEl.textContent = "";

      try {
        const res = await fetch("/api/ai/draft-listing", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ location, country, category, price, notes }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not generate listing draft.");

        const titleEl = document.getElementById("title");
        const descEl = document.getElementById("description");
        const priceEl = document.getElementById("price");
        const amenitiesEl = document.getElementById("amenities");

        if (titleEl && data.title) titleEl.value = data.title;
        if (descEl && data.description) descEl.value = data.description;
        if (priceEl && !priceEl.value && data.suggestedPrice) priceEl.value = data.suggestedPrice;
        if (amenitiesEl && Array.isArray(data.suggestedAmenities)) {
          amenitiesEl.value = data.suggestedAmenities.join(", ");
        }

        if (statusEl) {
          const modeText = data.poweredBy === "gemini" ? "Generated with Gemini AI" : "Generated with Smart Template Fallback";
          statusEl.innerHTML = `<span class="text-success small"><i class="fa-solid fa-check me-1"></i>${modeText}</span>`;
        }
      } catch (err) {
        if (statusEl) {
          statusEl.innerHTML = `<span class="text-danger small">${escapeHtml(err.message)}</span>`;
        }
      } finally {
        aiDraftBtn.disabled = false;
        aiDraftBtn.innerHTML = orig;
      }
    });
  }

  // 3. Interactive Leaflet Map (show.ejs)
  const mapEl = document.getElementById("listingMap");
  if (mapEl && typeof window.L !== "undefined") {
    const lat = Number.parseFloat(mapEl.dataset.lat) || 20.5937;
    const lng = Number.parseFloat(mapEl.dataset.lng) || 78.9629;
    const title = mapEl.dataset.title || "Property Location";
    const loc = mapEl.dataset.location || "";

    const map = window.L.map(mapEl).setView([lat, lng], 11);
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(map);
    window.L.marker([lat, lng])
      .addTo(map)
      .bindPopup(`<strong>${escapeHtml(title)}</strong><br>${escapeHtml(loc)}`)
      .openPopup();
  }

  // 4. Booking Live Price Calculator (show.ejs)
  const bookingForm = document.getElementById("bookingForm");
  if (bookingForm) {
    const checkInEl = document.getElementById("checkIn");
    const checkOutEl = document.getElementById("checkOut");
    const calcBox = document.getElementById("bookingSummaryBox");
    const nightsEl = document.getElementById("nightsCount");
    const totalEl = document.getElementById("estimatedTotal");
    const pricePerNight = Number(bookingForm.dataset.price || 0);

    const updateEstimate = () => {
      if (!checkInEl?.value || !checkOutEl?.value) {
        calcBox?.classList.add("d-none");
        return;
      }
      const inDate = new Date(checkInEl.value);
      const outDate = new Date(checkOutEl.value);
      const nights = Math.round((outDate - inDate) / (1000 * 60 * 60 * 24));
      if (nights > 0) {
        if (nightsEl) nightsEl.textContent = `${nights} ${nights === 1 ? "night" : "nights"}`;
        if (totalEl) totalEl.textContent = `₹${(nights * pricePerNight).toLocaleString("en-IN")}`;
        calcBox?.classList.remove("d-none");
      } else {
        calcBox?.classList.add("d-none");
      }
    };

    checkInEl?.addEventListener("change", () => {
      if (checkInEl.value && checkOutEl) {
        const nextDay = new Date(checkInEl.value);
        nextDay.setDate(nextDay.getDate() + 1);
        checkOutEl.min = nextDay.toISOString().split("T")[0];
      }
      updateEstimate();
    });
    checkOutEl?.addEventListener("change", updateEstimate);
  }

  // 5. AI Review Summary (show.ejs)
  const aiSummaryBtn = document.getElementById("aiSummaryBtn");
  if (aiSummaryBtn) {
    const summaryContent = document.getElementById("aiSummaryContent");
    aiSummaryBtn.addEventListener("click", async () => {
      const listingId = aiSummaryBtn.dataset.listingId;
      const orig = aiSummaryBtn.innerHTML;
      aiSummaryBtn.disabled = true;
      aiSummaryBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Summarizing...';

      try {
        const res = await fetch(`/api/ai/listings/${encodeURIComponent(listingId)}/review-summary`, {
          method: "POST",
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not summarize reviews.");

        const highlights = (data.highlights || [])
          .map((h) => `<li><i class="fa-solid fa-check text-success me-1"></i>${escapeHtml(h)}</li>`)
          .join("");
        const notes = (data.considerations || [])
          .map((c) => `<li><i class="fa-solid fa-circle-info text-warning me-1"></i>${escapeHtml(c)}</li>`)
          .join("");

        summaryContent.innerHTML = `
          <p class="mb-2 fw-medium">${escapeHtml(data.summaryText)}</p>
          ${highlights ? `<div class="small fw-semibold text-muted mb-1">What guests loved</div><ul class="list-unstyled small mb-2">${highlights}</ul>` : ""}
          ${notes ? `<div class="small fw-semibold text-muted mb-1">Things to note</div><ul class="list-unstyled small mb-0">${notes}</ul>` : ""}
        `;
      } catch (err) {
        summaryContent.innerHTML = `<div class="text-danger small">${escapeHtml(err.message)}</div>`;
      } finally {
        aiSummaryBtn.disabled = false;
        aiSummaryBtn.innerHTML = orig;
      }
    });
  }

  // 6. AI Concierge Q&A (show.ejs)
  const conciergeForm = document.getElementById("aiConciergeForm");
  if (conciergeForm) {
    const qInput = document.getElementById("aiConciergeQuestion");
    const askBtn = document.getElementById("aiConciergeBtn");
    const answerBox = document.getElementById("aiConciergeAnswer");

    conciergeForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const listingId = conciergeForm.dataset.listingId;
      const question = qInput ? qInput.value.trim() : "";
      if (!question) return;

      const orig = askBtn.innerHTML;
      askBtn.disabled = true;
      askBtn.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';

      try {
        const res = await fetch(`/api/ai/listings/${encodeURIComponent(listingId)}/concierge`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Concierge unavailable.");

        const badge = data.poweredBy === "gemini" ? "Gemini AI" : "Property Assistant";
        answerBox.innerHTML = `
          <div class="p-3 bg-white rounded-3 border mt-2">
            <div class="small text-muted mb-1"><span class="ai-badge me-1">${escapeHtml(badge)}</span>Concierge Reply</div>
            <div class="small mb-0">${escapeHtml(data.answer)}</div>
          </div>
        `;
      } catch (err) {
        answerBox.innerHTML = `<div class="text-danger small mt-2">${escapeHtml(err.message)}</div>`;
      } finally {
        askBtn.disabled = false;
        askBtn.innerHTML = orig;
      }
    });
  }
})();
