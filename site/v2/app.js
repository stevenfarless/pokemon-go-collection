"use strict";

(() => {
  const INDEX_URL = "../data/v2-index.json";
  const FILTER_KEY = "pokemon-go-collection:v2:filters";
  const DATA_KEY = "pokemon-go-collection:v2:imported-data";
  const $ = (id) => document.getElementById(id);
  const controls = {
    search: $("search"), stars: $("three-four"), iv: $("ninety-one"),
    sort: $("sort"), collection: $("collection"), visible: $("visible-count"),
    total: $("total-count"), status: $("status"), dialog: $("detail"),
    detailTitle: $("detail-title"), detailContent: $("detail-content"),
  };
  let records = [];
  let imported = false;
  let previousImport = null;
  let currentPage = 1;
  const PAGE_SIZE = 60;
  const shardCache = new Map();

  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
  const number = (value) => Number.isFinite(Number(value)) ? Number(value) : null;
  const label = (value) => value === null || value === undefined || value === "" ? "Not recorded" : String(value);

  function saveFilters() {
    try {
      localStorage.setItem(FILTER_KEY, JSON.stringify({
        query: controls.search.value, stars: controls.stars.checked,
        iv: controls.iv.checked, sort: controls.sort.value,
      }));
    } catch { /* Browsing remains usable when storage is unavailable. */ }
  }

  function restoreFilters() {
    try {
      const saved = JSON.parse(localStorage.getItem(FILTER_KEY) || "null");
      if (!saved || typeof saved !== "object") return;
      controls.search.value = typeof saved.query === "string" ? saved.query : "";
      controls.stars.checked = saved.stars === true;
      controls.iv.checked = saved.iv === true;
      controls.sort.value = ["dex", "name", "iv", "cp"].includes(saved.sort) ? saved.sort : "dex";
    } catch { /* Ignore malformed local preferences. */ }
  }

  function normalizeImported(raw) {
    if (!raw || typeof raw !== "object" || raw.schemaVersion !== 1 || !Array.isArray(raw.records)) {
      throw new Error("Choose a v2 collection JSON export (schemaVersion 1 with a records array).");
    }
    const seen = new Set();
    const normalized = [];
    for (const item of raw.records) {
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Every record must be an object.");
      const id = String(item.id || "").trim();
      const dex = Number(item.dex);
      const name = String(item.name || "").trim();
      const stars = item.stars === null || item.stars === undefined ? null : Number(item.stars);
      const ivPercent = item.ivPercent === null || item.ivPercent === undefined ? null : Number(item.ivPercent);
      const cp = item.cp === null || item.cp === undefined ? null : Number(item.cp);
      if (!id || !Number.isInteger(dex) || dex < 1 || dex > 2000 || !name) throw new Error("A record has an invalid ID, Pokédex number, or name.");
      if (seen.has(id)) continue;
      if (stars !== null && (!Number.isInteger(stars) || stars < 0 || stars > 4)) throw new Error(`Invalid star rating for ${name}.`);
      if (ivPercent !== null && (!Number.isFinite(ivPercent) || ivPercent < 0 || ivPercent > 100)) throw new Error(`Invalid IV percentage for ${name}.`);
      if (cp !== null && (!Number.isFinite(cp) || cp < 0)) throw new Error(`Invalid CP for ${name}.`);
      seen.add(id);
      normalized.push({
        id, dex, name, form: String(item.form || ""), stars, ivPercent, cp,
        caughtDate: item.caughtDate ? String(item.caughtDate) : null,
        shiny: item.shiny === true,
        shard: typeof item.shard === "string" ? item.shard : null,
      });
    }
    if (!normalized.length) throw new Error("The file contains no valid Pokémon records.");
    return normalized;
  }

  function persistImported() {
    try {
      localStorage.setItem(DATA_KEY, JSON.stringify({ schemaVersion: 1, records }));
      return true;
    } catch {
      controls.status.textContent = "Import loaded for this session, but browser storage is full or unavailable.";
      return false;
    }
  }

  function activeRecords() {
    const query = controls.search.value.trim().toLocaleLowerCase();
    let result = records.filter((record) => {
      if (controls.stars.checked && !(record.stars >= 3)) return false;
      if (controls.iv.checked && !(number(record.ivPercent) >= 91)) return false;
      return !query || [record.name, record.form, record.dex].join(" ").toLocaleLowerCase().includes(query);
    });
    const sort = controls.sort.value;
    result = [...result].sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name) || a.dex - b.dex;
      if (sort === "iv") return (number(b.ivPercent) ?? -1) - (number(a.ivPercent) ?? -1) || a.dex - b.dex;
      if (sort === "cp") return (number(b.cp) ?? -1) - (number(a.cp) ?? -1) || a.dex - b.dex;
      return a.dex - b.dex || a.name.localeCompare(b.name) || String(a.form).localeCompare(String(b.form));
    });
    return result;
  }

  function render() {
    const visible = activeRecords();
    controls.visible.textContent = visible.length.toLocaleString();
    controls.total.textContent = `of ${records.length.toLocaleString()} Pokémon`;
    if (!records.length) {
      controls.collection.innerHTML = '<p class="empty">No collection data. Import a v2 JSON file to get started.</p>';
      return;
    }
    if (!visible.length) {
      controls.collection.innerHTML = '<p class="empty">No Pokémon match these filters. Clear filters to see the full collection.</p>';
      $("pagination").hidden = true;
      return;
    }
    const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
    currentPage = Math.min(currentPage, pageCount);
    const pageRecords = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
    $("pagination").hidden = pageCount <= 1;
    $("page-label").textContent = `Page ${currentPage} of ${pageCount}`;
    $("previous-page").disabled = currentPage <= 1;
    $("next-page").disabled = currentPage >= pageCount;
    controls.collection.innerHTML = pageRecords.map((record) => {
      const detail = [record.form, record.shiny ? "Shiny" : "", record.cp === null ? "" : `CP ${record.cp}`].filter(Boolean).join(" · ");
      const iv = record.ivPercent === null ? "IV not recorded" : `${Number(record.ivPercent).toFixed(1)}% IV`;
      const stars = record.stars === null ? "★ not recorded" : `${"★".repeat(record.stars)}${"☆".repeat(4 - record.stars)}`;
      return `<button class="card" type="button" data-record-id="${escapeHtml(record.id)}" aria-label="View ${escapeHtml(record.name)} details">
        <span class="sprite" aria-hidden="true">#${record.dex}</span>
        <span class="card-main"><span class="card-name">${escapeHtml(record.name)}</span><span class="card-meta">${escapeHtml(detail || `Pokédex #${record.dex}`)}</span><span class="card-iv">${escapeHtml(stars)} · ${escapeHtml(iv)}</span></span>
      </button>`;
    }).join("");
  }

  async function loadDetail(record) {
    if (!record.shard) return record;
    if (!shardCache.has(record.shard)) {
      shardCache.set(record.shard, fetch(`../${record.shard}`).then((response) => {
        if (!response.ok) throw new Error("Could not load Pokémon details.");
        return response.json();
      }));
    }
    const shard = await shardCache.get(record.shard);
    if (!Array.isArray(shard.records)) throw new Error("The detail file is malformed.");
    const full = shard.records.find((item) => item.identity?.record_id === record.id);
    return full ? { ...record, full } : record;
  }

  function showDetail(record) {
    controls.detailTitle.textContent = record.name;
    const full = record.full || {};
    const values = [
      ["Pokédex", record.dex], ["Form", record.form], ["Stars", record.stars],
      ["IV", record.ivPercent === null ? null : `${record.ivPercent}%`], ["CP", record.cp],
      ["Caught", record.caughtDate], ["Gender", full.gender],
      ["Fast move", full.moves?.fast], ["Charged move", full.moves?.charged],
      ["Record ID", record.id],
    ];
    controls.detailContent.innerHTML = `<div class="detail-grid">${values.map(([key, value]) => `<div class="detail-item"><span>${escapeHtml(key)}</span><strong>${escapeHtml(label(value))}</strong></div>`).join("")}</div>`;
    controls.dialog.showModal();
  }

  async function initialize() {
    try {
      const response = await fetch(INDEX_URL, { cache: "no-cache" });
      if (!response.ok) throw new Error(`Collection index unavailable (HTTP ${response.status}).`);
      const index = await response.json();
      if (index.schemaVersion !== 1 || !Array.isArray(index.records) || index.recordCount !== index.records.length) {
        throw new Error("Collection index failed validation.");
      }
      records = normalizeImported({ schemaVersion: 1, records: index.records });
      try {
        const local = JSON.parse(localStorage.getItem(DATA_KEY) || "null");
        if (local) { records = normalizeImported(local); imported = true; }
      } catch { controls.status.textContent = "Saved local import was invalid; showing published collection."; }
      restoreFilters();
      render();
      if (!imported) controls.status.textContent = `Collection data ${index.buildId} loaded.`;
    } catch (error) {
      records = [];
      render();
      controls.status.textContent = error.message;
    }
  }

  controls.search.addEventListener("input", () => { currentPage = 1; saveFilters(); render(); });
  controls.stars.addEventListener("change", () => { currentPage = 1; saveFilters(); render(); });
  controls.iv.addEventListener("change", () => { currentPage = 1; saveFilters(); render(); });
  controls.sort.addEventListener("change", () => { currentPage = 1; saveFilters(); render(); });
  $("previous-page").addEventListener("click", () => { currentPage = Math.max(1, currentPage - 1); render(); });
  $("next-page").addEventListener("click", () => { currentPage += 1; render(); });
  $("clear").addEventListener("click", () => {
    controls.search.value = ""; controls.stars.checked = false; controls.iv.checked = false;
    controls.sort.value = "dex"; currentPage = 1; saveFilters(); render(); controls.search.focus();
  });
  controls.collection.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-record-id]");
    if (!button) return;
    const record = records.find((item) => item.id === button.dataset.recordId);
    if (!record) return;
    try { showDetail(await loadDetail(record)); }
    catch (error) { controls.status.textContent = error.message; showDetail(record); }
  });
  $("close-detail").addEventListener("click", () => controls.dialog.close());
  controls.dialog.addEventListener("click", (event) => { if (event.target === controls.dialog) controls.dialog.close(); });
  $("export").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ schemaVersion: 1, exportedAt: new Date().toISOString(), records }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = "pokemon-go-collection-v2.json"; anchor.click();
    URL.revokeObjectURL(url);
    controls.status.textContent = "JSON export created.";
  });
  $("import-file").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text());
      const next = normalizeImported(raw);
      previousImport = { records, imported };
      records = next; imported = true; currentPage = 1; persistImported(); render();
      controls.status.textContent = `Imported ${records.length.toLocaleString()} records. `;
      const undo = document.createElement("button");
      undo.type = "button"; undo.textContent = "Undo import";
      undo.addEventListener("click", () => {
        records = previousImport.records; imported = previousImport.imported; previousImport = null;
        if (imported) persistImported(); else localStorage.removeItem(DATA_KEY);
        render(); controls.status.textContent = "Import undone.";
      }, { once: true });
      controls.status.append(undo);
    } catch (error) {
      controls.status.textContent = `Import failed: ${error.message} Existing data was preserved.`;
    }
  });

  initialize();
})();
