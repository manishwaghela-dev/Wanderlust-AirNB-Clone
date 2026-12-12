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

  // 3. Interactive Leaflet Map (show.ejs) — never render fake default coordinates
  const mapEl = document.getElementById("listingMap");
  if (mapEl && typeof window.L !== "undefined") {
    const lat = Number.parseFloat(mapEl.dataset.lat);
    const lng = Number.parseFloat(mapEl.dataset.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      const title = mapEl.dataset.title || "Property Location";
      const loc = mapEl.dataset.location || "";

      const map = window.L.map(mapEl).setView([lat, lng], 12);
      window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18,
        attribution: "&copy; OpenStreetMap contributors",
      }).addTo(map);
      window.L.marker([lat, lng])
        .addTo(map)
        .bindPopup(`<strong>${escapeHtml(title)}</strong><br>${escapeHtml(loc)}`)
        .openPopup();
    }
  }

  // 3b. Host Location Search & Interactive Map Picker (new.ejs & edit.ejs)
  const pickerMapEl = document.getElementById("locationPickerMap");
  if (pickerMapEl && typeof window.L !== "undefined") {
    const searchInput = document.getElementById("locationSearchInput");
    const searchBtn = document.getElementById("locationSearchBtn");
    const confirmPinBtn = document.getElementById("confirmPinBtn");
    const suggestionsBox = document.getElementById("locationSuggestions");
    const errorBox = document.getElementById("locationSearchError");
    const badgeEl = document.getElementById("locationVerifyBadge");
    const locInput = document.getElementById("location");
    const countryInput = document.getElementById("country");
    const formattedInput = document.getElementById("formattedAddress");
    const latInput = document.getElementById("coordLat");
    const lngInput = document.getElementById("coordLng");
    const verifiedInput = document.getElementById("locationVerified");

    const initLat = Number.parseFloat(pickerMapEl.dataset.lat);
    const initLng = Number.parseFloat(pickerMapEl.dataset.lng);
    const hasInitial = Number.isFinite(initLat) && Number.isFinite(initLng);

    const pickerMap = window.L.map(pickerMapEl).setView(
      hasInitial ? [initLat, initLng] : [20.5937, 78.9629],
      hasInitial ? 13 : 3
    );
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(pickerMap);

    let marker = null;

    function updateBadge(lat, lng) {
      if (!badgeEl) return;
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        badgeEl.className = "badge bg-success";
        badgeEl.textContent = `Pinned: ${lat.toFixed(4)}, ${lng.toFixed(4)}`;
      } else {
        badgeEl.className = "badge bg-secondary";
        badgeEl.textContent = "Location not pinned yet";
      }
    }

    function setMarker(lat, lng, popupLabel = "") {
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      if (!marker) {
        marker = window.L.marker([lat, lng], { draggable: true }).addTo(pickerMap);
        marker.on("dragend", async (ev) => {
          const pos = ev.target.getLatLng();
          await applyManualPin(pos.lat, pos.lng);
        });
      } else {
        marker.setLatLng([lat, lng]);
      }
      pickerMap.setView([lat, lng], 13);
      if (popupLabel) {
        marker.bindPopup(escapeHtml(popupLabel)).openPopup();
      }
      if (latInput) latInput.value = String(lat);
      if (lngInput) lngInput.value = String(lng);
      if (verifiedInput) verifiedInput.value = "true";
      updateBadge(lat, lng);
    }

    async function applyManualPin(lat, lng) {
      setMarker(lat, lng);
      try {
        const res = await fetch(`/api/geocode/reverse?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (formattedInput && data.displayName) formattedInput.value = data.displayName;
        if (locInput && !locInput.value.trim() && data.location) locInput.value = data.location;
        if (countryInput && !countryInput.value.trim() && data.country) countryInput.value = data.country;
        if (marker && data.displayName) {
          marker.bindPopup(escapeHtml(data.displayName)).openPopup();
        }
      } catch {
        // Coordinates remain valid even if reverse lookup fails
      }
    }

    if (hasInitial) {
      setMarker(initLat, initLng, formattedInput?.value || `${locInput?.value || ""}, ${countryInput?.value || ""}`);
    }

    pickerMap.on("click", async (e) => {
      await applyManualPin(e.latlng.lat, e.latlng.lng);
    });

    function showSearchError(msg) {
      if (!errorBox) return;
      if (!msg) {
        errorBox.classList.add("d-none");
        errorBox.textContent = "";
      } else {
        errorBox.classList.remove("d-none");
        errorBox.textContent = msg;
      }
    }

    async function runLocationSearch(query, autoPickFirst = false) {
      const q = String(query || "").trim();
      showSearchError("");
      if (suggestionsBox) suggestionsBox.classList.add("d-none");
      if (q.length < 2) {
        showSearchError("Please enter at least 2 characters to search a location.");
        return;
      }

      try {
        const res = await fetch(`/api/geocode/search?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Location search failed.");
        const results = Array.isArray(data.results) ? data.results : [];

        if (results.length === 0) {
          showSearchError(`No matching location found for "${q}". Try another city name or click directly on the map.`);
          return;
        }

        if (autoPickFirst) {
          const first = results[0];
          if (locInput && first.location) locInput.value = first.location;
          if (countryInput && first.country) countryInput.value = first.country;
          if (formattedInput) formattedInput.value = first.displayName;
          if (searchInput) searchInput.value = first.displayName;
          setMarker(first.lat, first.lng, first.displayName);
          return;
        }

        if (suggestionsBox) {
          suggestionsBox.innerHTML = results
            .map(
              (item, idx) => `
              <button type="button" class="list-group-item list-group-item-action small py-2" data-idx="${idx}">
                <div class="fw-semibold">${escapeHtml(item.displayName)}</div>
                <div class="text-muted" style="font-size: 0.74rem;">
                  Lat: ${Number(item.lat).toFixed(4)}, Lng: ${Number(item.lng).toFixed(4)} (${escapeHtml(item.source)})
                </div>
              </button>`
            )
            .join("");
          suggestionsBox.classList.remove("d-none");

          suggestionsBox.querySelectorAll("button[data-idx]").forEach((btn) => {
            btn.addEventListener("click", () => {
              const picked = results[Number(btn.dataset.idx)];
              if (!picked) return;
              if (locInput) locInput.value = picked.location || locInput.value;
              if (countryInput && picked.country) countryInput.value = picked.country;
              if (formattedInput) formattedInput.value = picked.displayName;
              if (searchInput) searchInput.value = picked.displayName;
              setMarker(picked.lat, picked.lng, picked.displayName);
              suggestionsBox.classList.add("d-none");
            });
          });
        }
      } catch (err) {
        showSearchError(err.message || "Unable to search locations right now.");
      }
    }

    searchBtn?.addEventListener("click", () => runLocationSearch(searchInput?.value || "", false));
    searchInput?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        runLocationSearch(searchInput.value, false);
      }
    });
    confirmPinBtn?.addEventListener("click", () => {
      const combined = [locInput?.value || "", countryInput?.value || ""].filter(Boolean).join(", ");
      runLocationSearch(combined || searchInput?.value || "", true);
    });

    const resetCoordsOnManualEdit = () => {
      if (latInput) latInput.value = "";
      if (lngInput) lngInput.value = "";
      if (verifiedInput) verifiedInput.value = "false";
      updateBadge(NaN, NaN);
    };
    locInput?.addEventListener("input", resetCoordsOnManualEdit);
    countryInput?.addEventListener("input", resetCoordsOnManualEdit);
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
