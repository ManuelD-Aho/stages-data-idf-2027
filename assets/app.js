(() => {
  "use strict";

  const STORAGE_KEY = "stages-data-idf-2027-tracker-v1";
  const PAGE_SIZE = 50;

  const STATUS_LABELS = {
    "": "Non suivi",
    a_postuler: "À postuler",
    postule: "Postulé",
    entretien: "Entretien",
    ecarte: "Écarté",
  };

  const payload = window.STAGE_DATA || { offers: [], stats: {} };
  const OFFERS = Array.isArray(payload.offers) ? payload.offers : [];
  const STATS = payload.stats || {};

  const BUCKET_TABS = new Set(["bac3", "autres_bac", "non_precise"]);
  const BUCKET_LABELS = {
    bac3: "Bac+3",
    autres_bac: "Autres Bac+",
    non_precise: "Non précisé",
  };
  const BUCKET_NOTES = {
    bac3: {
      cls: "bucket-note bucket-note--bac3",
      html: "<strong>Catégorie Bac+3 :</strong> uniquement les stages explicitement ouverts aux niveaux Bac+2/3, Bac+3 ou Bac+3/4/5. Aucun stage exclusivement Bac+4/5 ni doctorat n'est mélangé ici.",
    },
    autres_bac: {
      cls: "bucket-note bucket-note--autres",
      html: "<strong>Catégorie Autres Bac+ :</strong> stages réservés aux niveaux Bac+4, Bac+4/5, Bac+5 ou PhD / Doctorat, isolés hors de la vue Bac+3.",
    },
    non_precise: {
      cls: "bucket-note bucket-note--nc",
      html: "<strong>Catégorie Non précisé :</strong> offres publiées sans niveau d'études explicite dans le flux source. Vérifiez l'éligibilité Bac+3 directement sur l'annonce.",
    },
  };

  // Precompute lowercase searchable text once for sub-5ms filtering
  for (const o of OFFERS) {
    if (!o.bac_bucket) {
      o.bac_bucket = o.bac3_compatible
        ? "bac3"
        : String(o.bac_level || "").startsWith("Bac+") || String(o.bac_level || "").startsWith("PhD")
        ? "autres_bac"
        : "non_precise";
    }
    o._q = [
      o.title,
      o.company,
      o.city,
      o.dept,
      o.dept_label,
      o.domain,
      o.description,
      o.source,
      o.bac_level,
      o.start_date,
      (o.stack || []).join(" "),
      (o.sectors || []).join(" "),
    ]
      .join(" ")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  const state = {
    tab: "bac3",
    layout: "list",
    q: "",
    sort: "score",
    page: 1,
    months: new Set(),
    bacLevels: new Set(),
    domains: new Set(),
    depts: new Set(),
    starts: new Set(),
    stack: new Set(),
    sources: new Set(),
    coreOnly: false,
    directOnly: false,
    savedFilter: "all",
    activeOfferId: null,
  };

  // Load saved tracker state safely
  let tracker = {};
  try {
    tracker = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") || {};
  } catch {
    tracker = {};
  }

  const saveTracker = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tracker));
    } catch {
      /* storage quota ignored */
    }
    updateSavedCounter();
  };

  const normText = (s) =>
    String(s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

  const esc = (s) =>
    String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const safeUrl = (u) => {
    try {
      const parsed = new URL(String(u || ""));
      return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : "#";
    } catch {
      return "#";
    }
  };

  const formatDateFR = (iso) => {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "Date n.c.";
    const [y, m, d] = iso.split("-");
    const months = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
    return `${parseInt(d, 10)} ${months[parseInt(m, 10) - 1]} ${y}`;
  };

  const formatNum = (n) => new Intl.NumberFormat("fr-FR").format(n || 0);

  // DOM refs
  const $ = (id) => document.getElementById(id);
  const elOffers = $("offers-container");
  const elPagination = $("pagination");
  const elCount = $("results-count");
  const elActiveTags = $("active-tags");
  const elSearch = $("search-input");
  const elSort = $("sort-select");
  const elDialog = $("offer-dialog");

  function countMap(field, arr = OFFERS) {
    const m = new Map();
    for (const o of arr) {
      if (field === "stack") {
        for (const s of o.stack || []) m.set(s, (m.get(s) || 0) + 1);
      } else {
        const k = String(o[field] || "");
        if (k) m.set(k, (m.get(k) || 0) + 1);
      }
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }

  function buildFacetGroup(containerId, legend, name, entries, limit = 14) {
    const fs = $(containerId);
    if (!fs) return;
    const shown = entries.slice(0, limit);
    fs.innerHTML =
      `<legend>${esc(legend)}</legend>` +
      shown
        .map(
          ([val, cnt]) =>
            `<label class="check"><input type="checkbox" name="${esc(name)}" value="${esc(val)}"> ` +
            `<span title="${esc(val)}">${esc(val)}</span> <em data-cnt="${esc(name)}:${esc(val)}">${cnt}</em></label>`
        )
        .join("");
  }

  function bucketOffers(tab = state.tab) {
    if (!BUCKET_TABS.has(tab)) return OFFERS;
    return OFFERS.filter((o) => o.bac_bucket === tab);
  }

  function initIntro() {
    const nBac3 = OFFERS.filter((o) => o.bac_bucket === "bac3").length;
    const nAutres = OFFERS.filter((o) => o.bac_bucket === "autres_bac").length;
    const nNc = OFFERS.filter((o) => o.bac_bucket === "non_precise").length;

    $("fact-bac3").textContent = formatNum(nBac3);
    $("fact-autres").textContent = formatNum(nAutres);
    $("fact-nc").textContent = formatNum(nNc);
    $("fact-total").textContent = formatNum(OFFERS.length);

    $("nav-count-bac3").textContent = formatNum(nBac3);
    $("nav-count-autres_bac").textContent = formatNum(nAutres);
    $("nav-count-non_precise").textContent = formatNum(nNc);

    const directCount = OFFERS.filter((o) => o.direct_posting).length;
    const novCount = OFFERS.filter((o) => o.month === "2026-11").length;
    const decCount = OFFERS.filter((o) => o.month === "2026-12").length;
    const atsScanned = STATS.ats_sites_scanned || 11292;
    $("intro-summary").textContent =
      `${formatNum(OFFERS.length)} offres uniques vérifiées en Île-de-France ` +
      `(${formatNum(decCount)} en décembre 2026, ${formatNum(novCount)} en novembre 2026, ${formatNum(directCount)} annonces directes), ` +
      `séparées strictement entre Bac+3 (${formatNum(nBac3)}), Autres Bac+ (${formatNum(nAutres)}) et Non précisé (${formatNum(nNc)}). ` +
      `${formatNum(atsScanned)} sites ATS et portails français parcourus.`;

    if (STATS.total_raw) {
      const ft = $("footer-meta");
      if (ft) {
        ft.textContent =
          `Données collectées le 31 décembre 2026 : ${formatNum(STATS.total_raw)} annonces brutes analysées sur ${formatNum(atsScanned)} sites ATS et portails publics, ` +
          `${formatNum(STATS.duplicates_removed || 0)} doublons écartés, ${formatNum(OFFERS.length)} offres uniques en Île-de-France ` +
          `(Welcome to the Jungle, Jobijoba, 1jeune1solution, Glassdoor FR, Adzuna FR, Talent.com FR, LinkedIn Jobs, Meteojob, SmartRecruiters, Greenhouse, Lever, Ashby, Workday, SuccessFactors, TalentSoft, Teamtailor, Inria, Orange Jobs, TotalEnergies, France Travail, Station F, suivi GitHub 2027 et pages carrières entreprises).`;
      }
    }
  }

  function updateBucketBanner() {
    const el = $("bucket-note");
    if (!el || !BUCKET_TABS.has(state.tab)) return;
    const info = BUCKET_NOTES[state.tab];
    el.className = info.cls;
    el.innerHTML = info.html;
    const viewEl = $("view-offres");
    if (viewEl) viewEl.setAttribute("aria-labelledby", `tab-${state.tab}`);
  }

  function buildDynamicFacetsForBucket() {
    const pool = bucketOffers();
    const fsBac = $("facet-bac");
    if (fsBac) {
      if (state.tab === "non_precise") {
        fsBac.hidden = true;
        fsBac.innerHTML = "";
      } else {
        fsBac.hidden = false;
        const entries = countMap("bac_level", pool);
        buildFacetGroup("facet-bac", "Niveau exact", "bacLevels", entries, 10);
      }
    }
    buildFacetGroup("facet-domains", "Domaine", "domains", countMap("domain", pool));
    const deptEntries = countMap("dept", pool).map(([code, cnt]) => {
      const sample = OFFERS.find((o) => o.dept === code);
      return [code, cnt, sample ? sample.dept_label : code];
    });
    const fsDept = $("facet-depts");
    fsDept.innerHTML =
      `<legend>Département (IDF)</legend>` +
      deptEntries
        .map(
          ([code, cnt, lbl]) =>
            `<label class="check"><input type="checkbox" name="depts" value="${esc(code)}"> ` +
            `<span>${esc(lbl)}</span> <em data-cnt="depts:${esc(code)}">${cnt}</em></label>`
        )
        .join("");

    buildFacetGroup("facet-starts", "Début souhaité", "starts", countMap("start_date", pool), 12);
    buildFacetGroup("facet-stack", "Outils mentionnés", "stack", countMap("stack", pool), 14);
    buildFacetGroup("facet-sources", "Source", "sources", countMap("source", pool), 18);

    document.querySelectorAll('#filters-panel input[type="checkbox"]').forEach((cb) => {
      cb.removeEventListener("change", onFilterChange);
      cb.addEventListener("change", onFilterChange);
    });
    syncCheckboxesFromState();
  }

  function initFacets() {
    buildDynamicFacetsForBucket();
  }

  function onFilterChange(e) {
    const t = e.target;
    if (t.id === "chk-core-only") state.coreOnly = t.checked;
    else if (t.id === "chk-direct-only") state.directOnly = t.checked;
    else {
      const set =
        t.name === "month"
          ? state.months
          : t.name === "bacLevels"
          ? state.bacLevels
          : t.name === "domains"
          ? state.domains
          : t.name === "depts"
          ? state.depts
          : t.name === "starts"
          ? state.starts
          : t.name === "stack"
          ? state.stack
          : t.name === "sources"
          ? state.sources
          : null;
      if (set) {
        if (t.checked) set.add(t.value);
        else set.delete(t.value);
      }
    }
    state.page = 1;
    syncQuickChips();
    render();
  }

  function syncCheckboxesFromState() {
    $("chk-core-only").checked = state.coreOnly;
    $("chk-direct-only").checked = state.directOnly;
    const map = {
      month: state.months,
      bacLevels: state.bacLevels,
      domains: state.domains,
      depts: state.depts,
      starts: state.starts,
      stack: state.stack,
      sources: state.sources,
    };
    for (const [name, set] of Object.entries(map)) {
      document.querySelectorAll(`input[name="${name}"]`).forEach((cb) => {
        cb.checked = set.has(cb.value);
      });
    }
  }

  function syncQuickChips() {
    const has = (key) => {
      switch (key) {
        case "dec": return state.months.has("2026-12") && state.months.size === 1;
        case "april": return state.starts.has("Avril 2027") && state.starts.has("Printemps 2027 (mars–mai)");
        case "ia": return state.domains.has("IA & ML / GenAI") && state.domains.size === 1;
        case "data_bi": return state.domains.has("Data Analyst & BI") && state.domains.size === 1;
        case "data_eng": return state.domains.has("Data Engineering") && state.domains.size === 1;
        case "data_sci": return state.domains.has("Data Science") && state.domains.size === 1;
        case "paris75": return state.depts.has("75") && state.depts.size === 1;
        case "hd92": return state.depts.has("92") && state.depts.size === 1;
        case "core": return state.coreOnly;
        default: return false;
      }
    };
    document.querySelectorAll(".chip[data-quick]").forEach((btn) => {
      btn.classList.toggle("is-active", has(btn.dataset.quick));
    });
  }

  function applyQuick(key) {
    switch (key) {
      case "dec":
        if (state.months.has("2026-12") && state.months.size === 1) state.months.clear();
        else { state.months.clear(); state.months.add("2026-12"); }
        break;
      case "april":
        if (state.starts.has("Avril 2027") && state.starts.has("Printemps 2027 (mars–mai)")) {
          state.starts.delete("Avril 2027");
          state.starts.delete("Printemps 2027 (mars–mai)");
          state.starts.delete("Mars 2027");
        } else {
          state.starts.add("Avril 2027");
          state.starts.add("Printemps 2027 (mars–mai)");
          state.starts.add("Mars 2027");
        }
        break;
      case "ia":
        toggleSolo(state.domains, "IA & ML / GenAI");
        break;
      case "data_bi":
        toggleSolo(state.domains, "Data Analyst & BI");
        break;
      case "data_eng":
        toggleSolo(state.domains, "Data Engineering");
        break;
      case "data_sci":
        toggleSolo(state.domains, "Data Science");
        break;
      case "paris75":
        toggleSolo(state.depts, "75");
        break;
      case "hd92":
        toggleSolo(state.depts, "92");
        break;
      case "core":
        state.coreOnly = !state.coreOnly;
        break;
    }
    state.page = 1;
    syncCheckboxesFromState();
    syncQuickChips();
    render();
  }

  function toggleSolo(set, val) {
    if (set.has(val) && set.size === 1) set.clear();
    else { set.clear(); set.add(val); }
  }

  function resetFilters() {
    state.q = "";
    elSearch.value = "";
    state.months.clear();
    state.bacLevels.clear();
    state.domains.clear();
    state.depts.clear();
    state.starts.clear();
    state.stack.clear();
    state.sources.clear();
    state.coreOnly = false;
    state.directOnly = false;
    state.page = 1;
    syncCheckboxesFromState();
    syncQuickChips();
    render();
  }

  function getFiltered(skipGroup = "", useAllBuckets = false) {
    const tokens = normText(state.q).split(/\s+/).filter(Boolean);
    const pool = useAllBuckets ? OFFERS : bucketOffers();
    return pool.filter((o) => {
      if (tokens.length && !tokens.every((tk) => o._q.includes(tk))) return false;
      if (skipGroup !== "month" && state.months.size && !state.months.has(o.month)) return false;
      if (skipGroup !== "bacLevels" && state.bacLevels.size && !state.bacLevels.has(o.bac_level)) return false;
      if (skipGroup !== "domains" && state.domains.size && !state.domains.has(o.domain)) return false;
      if (skipGroup !== "depts" && state.depts.size && !state.depts.has(o.dept)) return false;
      if (skipGroup !== "starts" && state.starts.size && !state.starts.has(o.start_date)) return false;
      if (skipGroup !== "sources" && state.sources.size && !state.sources.has(o.source)) return false;
      if (skipGroup !== "stack" && state.stack.size) {
        const sArr = o.stack || [];
        let ok = false;
        for (const s of state.stack) if (sArr.includes(s)) { ok = true; break; }
        if (!ok) return false;
      }
      if (state.coreOnly && o.tier !== "core") return false;
      if (state.directOnly && !o.direct_posting) return false;
      return true;
    });
  }

  function sortOffers(list) {
    const arr = [...list];
    switch (state.sort) {
      case "date_desc":
        arr.sort((a, b) => (b.published_at || "0000").localeCompare(a.published_at || "0000") || b.score - a.score);
        break;
      case "date_asc":
        arr.sort((a, b) => (a.published_at || "9999").localeCompare(b.published_at || "9999") || b.score - a.score);
        break;
      case "april":
        arr.sort((a, b) => (b.april_fit || 0) - (a.april_fit || 0) || (b.published_at || "0000").localeCompare(a.published_at || "0000"));
        break;
      case "company":
        arr.sort((a, b) => a.company.localeCompare(b.company, "fr") || (b.published_at || "0000").localeCompare(a.published_at || "0000"));
        break;
      default:
        arr.sort((a, b) => b.score - a.score || (b.published_at || "0000").localeCompare(a.published_at || "0000"));
    }
    return arr;
  }

  function updateFacetCounts() {
    const setCount = (key, val) => {
      const el = document.querySelector(`[data-cnt="${CSS.escape(key)}"]`);
      if (el) el.textContent = val;
    };
    const byMonth = getFiltered("month");
    for (const k of ["2026-12", "2026-11", "non_date"]) {
      setCount(`month:${k}`, byMonth.filter((o) => o.month === k).length);
    }
    const base = getFiltered();
    setCount("tier:core", base.filter((o) => o.tier === "core").length);
    setCount("direct:true", base.filter((o) => o.direct_posting).length);

    for (const [grp, field] of [["bacLevels", "bac_level"], ["domains", "domain"], ["depts", "dept"], ["starts", "start_date"], ["sources", "source"]]) {
      const sub = getFiltered(grp);
      const map = new Map();
      for (const o of sub) {
        const v = String(o[field] || "");
        map.set(v, (map.get(v) || 0) + 1);
      }
      document.querySelectorAll(`[data-cnt^="${grp}:"]`).forEach((el) => {
        const val = el.dataset.cnt.slice(grp.length + 1);
        el.textContent = map.get(val) || 0;
      });
    }
    const subStack = getFiltered("stack");
    const smap = new Map();
    for (const o of subStack) for (const s of o.stack || []) smap.set(s, (smap.get(s) || 0) + 1);
    document.querySelectorAll(`[data-cnt^="stack:"]`).forEach((el) => {
      const val = el.dataset.cnt.slice(6);
      el.textContent = smap.get(val) || 0;
    });
  }

  function renderActiveTags() {
    const tags = [];
    if (state.q) tags.push({ lbl: `« ${state.q} »`, rm: () => { state.q = ""; elSearch.value = ""; } });
    for (const m of state.months) tags.push({ lbl: m === "2026-12" ? "Déc 2026" : m === "2026-11" ? "Nov 2026" : "Non daté", rm: () => state.months.delete(m) });
    if (state.coreOnly) tags.push({ lbl: "Cœur Data/IA", rm: () => { state.coreOnly = false; } });
    if (state.directOnly) tags.push({ lbl: "Annonces directes", rm: () => { state.directOnly = false; } });
    for (const v of state.bacLevels) tags.push({ lbl: v, rm: () => state.bacLevels.delete(v) });
    for (const v of state.domains) tags.push({ lbl: v, rm: () => state.domains.delete(v) });
    for (const v of state.depts) tags.push({ lbl: `Dépt ${v}`, rm: () => state.depts.delete(v) });
    for (const v of state.starts) tags.push({ lbl: v, rm: () => state.starts.delete(v) });
    for (const v of state.stack) tags.push({ lbl: v, rm: () => state.stack.delete(v) });
    for (const v of state.sources) tags.push({ lbl: v, rm: () => state.sources.delete(v) });

    elActiveTags.innerHTML = tags
      .map((t, i) => `<button type="button" class="active-tag" data-rm="${i}" title="Retirer ce filtre">${esc(t.lbl)} ×</button>`)
      .join("");
    elActiveTags.querySelectorAll("[data-rm]").forEach((btn) => {
      btn.addEventListener("click", () => {
        tags[parseInt(btn.dataset.rm, 10)].rm();
        state.page = 1;
        syncCheckboxesFromState();
        syncQuickChips();
        render();
      });
    });
  }

  function renderOfferRowHtml(o) {
    const tInfo = tracker[o.id];
    const isSaved = Boolean(tInfo && tInfo.saved);
    const url = safeUrl(o.url);
    const badges = [];
    badges.push(`<span class="badge badge--accent">${esc(o.domain)}</span>`);
    if (o.month === "2026-12") badges.push(`<span class="badge badge--warn">Déc 2026</span>`);
    else if (o.month === "2026-11") badges.push(`<span class="badge">Nov 2026</span>`);
    if (o.april_fit >= 2) badges.push(`<span class="badge badge--ok">${esc(o.start_date)}</span>`);
    else if (o.start_date !== "Non précisé") badges.push(`<span class="badge">${esc(o.start_date)}</span>`);
    if (String(o.bac_level || "").startsWith("Bac+3") || o.bac_level === "Bac+2/3") badges.push(`<span class="badge badge--accent">${esc(o.bac_level)}</span>`);
    else if (o.bac_level && o.bac_level !== "Non précisé") badges.push(`<span class="badge">${esc(o.bac_level)}</span>`);
    if (o.duration && o.duration !== "Non précisée") badges.push(`<span class="badge">${esc(o.duration)}</span>`);
    if (!o.direct_posting) badges.push(`<span class="badge">Site carrière</span>`);
    for (const st of (o.stack || []).slice(0, 4)) badges.push(`<span class="badge badge--mono">${esc(st)}</span>`);

    const statusBadge = tInfo && tInfo.status ? `<span class="tracker-pill">${esc(STATUS_LABELS[tInfo.status])}</span>` : "";

    return `
      <article class="offer-row" data-id="${esc(o.id)}">
        <div class="offer-row__main">
          <div class="offer-row__top">
            <h3 class="offer-row__title"><button type="button" data-open="${esc(o.id)}">${esc(o.title)}</button></h3>
            ${statusBadge}
          </div>
          <div class="offer-row__meta">
            <span class="offer-row__company">${esc(o.company)}</span>
            <span>${esc(o.city)} · ${esc(o.dept)}</span>
            <span class="offer-row__date">${esc(formatDateFR(o.published_at))}</span>
            <span>${esc(o.source)}</span>
          </div>
          <p class="offer-row__desc">${esc(o.description)}</p>
          <div class="badge-row">${badges.join("")}</div>
        </div>
        <div class="offer-row__actions">
          <button type="button" class="icon-btn ${isSaved ? "is-saved" : ""}" data-save="${esc(o.id)}" aria-label="${isSaved ? "Retirer des favoris" : "Enregistrer dans le suivi"}" title="${isSaved ? "Enregistrée" : "Enregistrer"}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="${isSaved ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
          </button>
          <a class="btn btn--secondary btn--sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${o.direct_posting ? "Voir l'offre" : "Site carrière"}</a>
        </div>
      </article>
    `;
  }

  function renderTableHtml(slice) {
    const rows = slice
      .map((o) => {
        const tInfo = tracker[o.id];
        const isSaved = Boolean(tInfo && tInfo.saved);
        const url = safeUrl(o.url);
        return `
          <tr>
            <td class="mono-cell">${esc(formatDateFR(o.published_at))}</td>
            <td>
              <button type="button" class="table-title-btn" data-open="${esc(o.id)}">${esc(o.title)}</button>
            </td>
            <td>${esc(o.company)}</td>
            <td class="mono-cell">${esc(o.dept)} · ${esc(o.city)}</td>
            <td><span class="badge badge--accent">${esc(o.domain)}</span></td>
            <td>${esc(o.bac_level)}</td>
            <td>${o.april_fit >= 2 ? `<span class="badge badge--ok">${esc(o.start_date)}</span>` : esc(o.start_date)}</td>
            <td>${esc(o.source)}</td>
            <td>
              <div style="display:flex;gap:8px;align-items:center;">
                <button type="button" class="icon-btn ${isSaved ? "is-saved" : ""}" style="width:32px;height:32px;" data-save="${esc(o.id)}" aria-label="${isSaved ? "Retirer" : "Enregistrer"}">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="${isSaved ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.8"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
                </button>
                <a class="table-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Ouvrir</a>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
    return `
      <div class="table-wrap">
        <table class="offers-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Intitulé</th>
              <th>Entreprise</th>
              <th>Lieu (IDF)</th>
              <th>Domaine</th>
              <th>Niveau</th>
              <th>Démarrage</th>
              <th>Source</th>
              <th>Lien</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  function renderPagination(total) {
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    if (state.page > pages) state.page = pages;
    if (total === 0) {
      elPagination.innerHTML = "";
      return;
    }
    const start = (state.page - 1) * PAGE_SIZE + 1;
    const end = Math.min(total, state.page * PAGE_SIZE);
    const nums = [];
    const lo = Math.max(1, state.page - 2);
    const hi = Math.min(pages, state.page + 2);
    if (lo > 1) nums.push(1);
    if (lo > 2) nums.push("…");
    for (let i = lo; i <= hi; i++) nums.push(i);
    if (hi < pages - 1) nums.push("…");
    if (hi < pages) nums.push(pages);

    elPagination.innerHTML = `
      <span class="pagination__info">Affichage ${formatNum(start)}–${formatNum(end)} sur ${formatNum(total)}</span>
      <div class="pagination__btns">
        <button type="button" class="page-btn" data-pg="${state.page - 1}" ${state.page <= 1 ? "disabled" : ""} aria-label="Page précédente">←</button>
        ${nums
          .map((n) =>
            n === "…"
              ? `<span style="padding:0 6px;color:var(--ink-muted);">…</span>`
              : `<button type="button" class="page-btn ${n === state.page ? "is-current" : ""}" data-pg="${n}" ${n === state.page ? 'aria-current="page"' : ""}>${n}</button>`
          )
          .join("")}
        <button type="button" class="page-btn" data-pg="${state.page + 1}" ${state.page >= pages ? "disabled" : ""} aria-label="Page suivante">→</button>
      </div>
    `;
    elPagination.querySelectorAll("[data-pg]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = parseInt(btn.dataset.pg, 10);
        if (target >= 1 && target <= pages) {
          state.page = target;
          render();
          window.scrollTo({ top: document.querySelector(".results").offsetTop - 72, behavior: "smooth" });
        }
      });
    });
  }

  function bindOfferButtons(root) {
    root.querySelectorAll("[data-open]").forEach((btn) => {
      btn.addEventListener("click", () => openDialog(btn.dataset.open));
    });
    root.querySelectorAll("[data-save]").forEach((btn) => {
      btn.addEventListener("click", () => toggleSave(btn.dataset.save));
    });
  }

  function render() {
    const filtered = sortOffers(getFiltered());
    const total = filtered.length;
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    if (state.page > pages) state.page = pages;
    const slice = filtered.slice((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE);

    elCount.textContent = `${formatNum(total)} offre${total > 1 ? "s" : ""} dans ${BUCKET_LABELS[state.tab] || "la sélection"}`;
    renderActiveTags();
    updateFacetCounts();

    if (total === 0) {
      elOffers.className = "offers-list";
      const altHint = state.tab === "bac3"
        ? "Vous pouvez aussi explorer les onglets Autres Bac+ ou Non précisé."
        : "Élargissez la période ou le domaine pour retrouver des annonces.";
      elOffers.innerHTML = `
        <div class="empty">
          <h3>Aucune offre ne correspond à ces critères dans ${esc(BUCKET_LABELS[state.tab] || "")}</h3>
          <p>${esc(altHint)}</p>
          <button type="button" class="btn btn--secondary" id="btn-empty-reset">Réinitialiser les filtres</button>
        </div>
      `;
      $("btn-empty-reset").addEventListener("click", resetFilters);
    } else if (state.layout === "table") {
      elOffers.className = "";
      elOffers.innerHTML = renderTableHtml(slice);
      bindOfferButtons(elOffers);
    } else {
      elOffers.className = "offers-list";
      elOffers.innerHTML = slice.map(renderOfferRowHtml).join("");
      bindOfferButtons(elOffers);
    }

    renderPagination(total);
  }

  function toggleSave(id) {
    const cur = tracker[id] || {};
    const nextSaved = !cur.saved;
    if (!nextSaved && !cur.status && !cur.note) {
      delete tracker[id];
    } else {
      tracker[id] = {
        ...cur,
        saved: nextSaved,
        status: nextSaved ? cur.status || "a_postuler" : "",
      };
    }
    saveTracker();
    if (BUCKET_TABS.has(state.tab)) render();
    else if (state.tab === "favoris") renderSaved();
    if (state.activeOfferId === id && elDialog.open) syncDialogTracker(id);
  }

  function updateSavedCounter() {
    const cnt = Object.values(tracker).filter((t) => t && (t.saved || t.status)).length;
    $("nav-count-favoris").textContent = formatNum(cnt);
  }

  function syncDialogTracker(id) {
    const tInfo = tracker[id] || {};
    $("dlg-status").value = tInfo.status || "";
    $("dlg-note").value = tInfo.note || "";
    $("dlg-save-toggle").textContent = tInfo.saved ? "Retirer du suivi" : "Enregistrer";
  }

  function openDialog(id) {
    const o = OFFERS.find((x) => x.id === id);
    if (!o) return;
    state.activeOfferId = id;
    $("dlg-title").textContent = o.title;
    $("dlg-company").textContent = `${o.company} · ${o.city} (${o.dept_label})`;
    $("dlg-meta").innerHTML = [
      `<span class="badge badge--accent">${esc(o.domain)}</span>`,
      o.month === "2026-12" ? `<span class="badge badge--warn">Déc 2026</span>` : o.month === "2026-11" ? `<span class="badge">Nov 2026</span>` : `<span class="badge">Non daté</span>`,
      o.direct_posting ? `<span class="badge badge--ok">Annonce directe</span>` : `<span class="badge">Site carrière</span>`,
    ].join("");
    $("dlg-facts").innerHTML = [
      ["Publiée le", formatDateFR(o.published_at)],
      ["Démarrage indiqué", o.start_date],
      ["Niveau d'études", o.bac_level],
      ["Durée", o.duration],
      ["Gratification", o.salary || "Non précisée"],
      ["Source", o.source],
    ]
      .map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`)
      .join("");
    $("dlg-desc").textContent = o.description;

    const sw = $("dlg-stack-wrap");
    if ((o.stack || []).length) {
      sw.hidden = false;
      $("dlg-stack").innerHTML = o.stack.map((s) => `<span class="badge badge--mono">${esc(s)}</span>`).join("");
    } else {
      sw.hidden = true;
    }

    const apply = $("dlg-apply");
    apply.href = safeUrl(o.url);
    apply.querySelector("span").textContent = o.direct_posting ? "Ouvrir l'annonce" : "Ouvrir le site carrière";
    syncDialogTracker(id);
    if (typeof elDialog.showModal === "function") elDialog.showModal();
    else elDialog.setAttribute("open", "");
  }

  function renderBars(containerId, entries, onClick) {
    const el = $(containerId);
    if (!el) return;
    const total = OFFERS.length || 1;
    const max = entries.reduce((m, [, v]) => Math.max(m, v), 1);
    el.innerHTML = entries
      .map(([label, val, rawKey]) => {
        const pct = ((val / max) * 100).toFixed(1);
        const share = ((val / total) * 100).toFixed(1);
        const keyAttr = rawKey !== undefined ? `data-key="${esc(rawKey)}"` : "";
        return `
          <button type="button" class="bar-row" ${keyAttr} ${onClick ? "" : "disabled"}>
            <span class="bar-row__label" title="${esc(label)}">${esc(label)}</span>
            <span class="bar-row__track"><span class="bar-row__fill" style="width:${pct}%"></span></span>
            <span class="bar-row__val">${formatNum(val)} (${share}%)</span>
          </button>
        `;
      })
      .join("");
    if (onClick) {
      el.querySelectorAll(".bar-row[data-key]").forEach((btn) => {
        btn.addEventListener("click", () => onClick(btn.dataset.key));
      });
    }
  }

  function pickBestTabForFilter(fn) {
    for (const tab of ["bac3", "autres_bac", "non_precise"]) {
      if (OFFERS.some((o) => o.bac_bucket === tab && fn(o))) return tab;
    }
    return "bac3";
  }

  function renderAnalysis() {
    const atsScanned = STATS.ats_sites_scanned || 11292;
    const sub = $("analyse-subtitle");
    if (sub) {
      sub.textContent = `Cliquez sur une barre pour ouvrir directement la catégorie correspondante. ${formatNum(OFFERS.length)} offres uniques issues de ${formatNum(STATS.total_raw || OFFERS.length)} annonces brutes et ${formatNum(atsScanned)} sites ATS et portails parcourus le 31 décembre 2026.`;
    }
    const lim = $("limits-summary");
    if (lim) {
      lim.textContent = `${formatNum(atsScanned)} sites ATS d'entreprises et les grands portails français ouverts ont été parcourus. Les plateformes protégées par vérification anti-bot, limite de requêtes ou connexion obligatoire n'ont pas été contournées :`;
    }
    renderBars("chart-bac-buckets", [
      ["Bac+3", OFFERS.filter((o) => o.bac_bucket === "bac3").length, "bac3"],
      ["Autres Bac+ (4/5/PhD)", OFFERS.filter((o) => o.bac_bucket === "autres_bac").length, "autres_bac"],
      ["Non précisé", OFFERS.filter((o) => o.bac_bucket === "non_precise").length, "non_precise"],
    ], (bucket) => {
      resetFilters(); switchTab(bucket);
    });
    renderBars("chart-bac", countMap("bac_level").map(([k, v]) => [k, v, k]), (lvl) => {
      resetFilters();
      const targetTab = pickBestTabForFilter((o) => o.bac_level === lvl);
      if (targetTab !== "non_precise") state.bacLevels.add(lvl);
      switchTab(targetTab);
    });
    renderBars("chart-domains", countMap("domain").map(([k, v]) => [k, v, k]), (k) => {
      resetFilters(); state.domains.add(k); switchTab(pickBestTabForFilter((o) => o.domain === k));
    });
    renderBars("chart-depts", countMap("dept").map(([code, v]) => {
      const s = OFFERS.find((o) => o.dept === code);
      return [s ? s.dept_label : code, v, code];
    }), (code) => {
      resetFilters(); state.depts.add(code); switchTab(pickBestTabForFilter((o) => o.dept === code));
    });
    renderBars("chart-starts", countMap("start_date").map(([k, v]) => [k, v, k]), (k) => {
      resetFilters(); state.starts.add(k); switchTab(pickBestTabForFilter((o) => o.start_date === k));
    });
    renderBars("chart-stack", countMap("stack").slice(0, 14).map(([k, v]) => [k, v, k]), (k) => {
      resetFilters(); state.stack.add(k); switchTab(pickBestTabForFilter((o) => (o.stack || []).includes(k)));
    });
    const comp = countMap("company").filter(([k]) => k !== "Entreprise non précisée").slice(0, 14);
    renderBars("chart-companies", comp.map(([k, v]) => [k, v, k]), (k) => {
      resetFilters(); state.q = k; elSearch.value = k; switchTab(pickBestTabForFilter((o) => o.company === k));
    });
    renderBars("chart-sources", countMap("source").map(([k, v]) => [k, v, k]), (k) => {
      resetFilters(); state.sources.add(k); switchTab(pickBestTabForFilter((o) => o.source === k));
    });
  }

  function renderSaved() {
    const f = state.savedFilter;
    const savedOffers = OFFERS.filter((o) => {
      const t = tracker[o.id];
      if (!t || (!t.saved && !t.status)) return false;
      if (f !== "all" && t.status !== f) return false;
      return true;
    });
    const cont = $("saved-container");
    if (savedOffers.length === 0) {
      cont.innerHTML = `
        <div class="empty">
          <h3>Aucune offre enregistrée pour ce statut</h3>
          <p>Cliquez sur le marque-page d'une annonce dans Bac+3, Autres Bac+ ou Non précisé pour suivre vos candidatures.</p>
          <button type="button" class="btn btn--secondary" id="btn-go-offres">Parcourir Bac+3</button>
        </div>
      `;
      $("btn-go-offres").addEventListener("click", () => switchTab("bac3"));
      return;
    }
    cont.innerHTML = savedOffers.map(renderOfferRowHtml).join("");
    bindOfferButtons(cont);
  }

  function switchTab(tab) {
    const prevBucket = BUCKET_TABS.has(state.tab);
    const nextBucket = BUCKET_TABS.has(tab);
    if (nextBucket && prevBucket && state.tab !== tab) {
      state.bacLevels.clear();
      state.page = 1;
    }
    state.tab = tab;
    document.querySelectorAll(".tab[data-tab]").forEach((btn) => {
      const active = btn.dataset.tab === tab;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    $("view-offres").hidden = !nextBucket;
    $("view-analyse").hidden = tab !== "analyse";
    $("view-favoris").hidden = tab !== "favoris";
    if (tab === "analyse") renderAnalysis();
    if (tab === "favoris") renderSaved();
    if (nextBucket) {
      updateBucketBanner();
      buildDynamicFacetsForBucket();
      syncQuickChips();
      render();
    }
  }

  function exportCsv(rows, filename) {
    const cols = ["id", "bac_bucket", "published_at", "title", "company", "dept", "city", "domain", "tier", "bac_level", "start_date", "duration", "salary", "source", "direct_posting", "stack", "description", "url", "statut_suivi", "note_suivi"];
    const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [cols.join(";")];
    for (const o of rows) {
      const t = tracker[o.id] || {};
      lines.push([
        o.id, o.bac_bucket || "", o.published_at, o.title, o.company, o.dept, o.city, o.domain, o.tier,
        o.bac_level, o.start_date, o.duration, o.salary, o.source, o.direct_posting ? "direct" : "carriere",
        (o.stack || []).join(", "), o.description, o.url, STATUS_LABELS[t.status || ""], t.note || "",
      ].map(cell).join(";"));
    }
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }

  // Mobile filters drawer
  const openMobileFilters = () => {
    $("filters-panel").classList.add("is-open");
    $("filters-backdrop").hidden = false;
    $("btn-open-filters").setAttribute("aria-expanded", "true");
  };
  const closeMobileFilters = () => {
    $("filters-panel").classList.remove("is-open");
    $("filters-backdrop").hidden = true;
    $("btn-open-filters").setAttribute("aria-expanded", "false");
  };

  // Wire events
  let searchTimer = null;
  elSearch.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.q = elSearch.value.trim();
      state.page = 1;
      render();
    }, 90);
  });

  elSort.addEventListener("change", () => {
    state.sort = elSort.value;
    state.page = 1;
    render();
  });

  document.querySelectorAll(".seg[data-layout]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.layout = btn.dataset.layout;
      document.querySelectorAll(".seg[data-layout]").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", String(active));
      });
      render();
    });
  });

  document.querySelectorAll(".chip[data-quick]").forEach((btn) => {
    btn.addEventListener("click", () => applyQuick(btn.dataset.quick));
  });

  document.querySelectorAll(".tab[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  $("brand-home").addEventListener("click", (e) => {
    e.preventDefault();
    switchTab("bac3");
  });

  $("btn-reset-filters").addEventListener("click", resetFilters);
  $("btn-open-filters").addEventListener("click", openMobileFilters);
  $("btn-close-filters").addEventListener("click", closeMobileFilters);
  $("filters-backdrop").addEventListener("click", closeMobileFilters);

  $("btn-export-csv").addEventListener("click", () => {
    const isBucket = BUCKET_TABS.has(state.tab);
    const fn = isBucket ? `stages-data-ia-idf-2027-${state.tab}.csv` : "stages-data-ia-idf-2027-tous.csv";
    exportCsv(sortOffers(getFiltered("", !isBucket)), fn);
  });
  $("btn-export-saved").addEventListener("click", () => {
    const saved = OFFERS.filter((o) => tracker[o.id] && (tracker[o.id].saved || tracker[o.id].status));
    exportCsv(saved, "suivi-candidatures-stages-idf-2027.csv");
  });
  $("saved-filter").addEventListener("change", (e) => {
    state.savedFilter = e.target.value;
    renderSaved();
  });

  // Dialog events
  $("dlg-close").addEventListener("click", () => elDialog.close());
  elDialog.addEventListener("click", (e) => {
    if (e.target === elDialog) elDialog.close();
  });
  $("dlg-save-toggle").addEventListener("click", () => {
    if (state.activeOfferId) toggleSave(state.activeOfferId);
  });
  $("dlg-status").addEventListener("change", (e) => {
    const id = state.activeOfferId;
    if (!id) return;
    const val = e.target.value;
    tracker[id] = { ...(tracker[id] || {}), saved: Boolean(val) || Boolean((tracker[id] || {}).saved), status: val };
    saveTracker();
    if (BUCKET_TABS.has(state.tab)) render();
    if (state.tab === "favoris") renderSaved();
    syncDialogTracker(id);
  });
  $("dlg-note").addEventListener("input", (e) => {
    const id = state.activeOfferId;
    if (!id) return;
    tracker[id] = { ...(tracker[id] || {}), note: e.target.value };
    saveTracker();
  });

  // Global keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement !== elSearch && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
      e.preventDefault();
      if (!BUCKET_TABS.has(state.tab)) switchTab("bac3");
      elSearch.focus();
    } else if (e.key === "Escape") {
      closeMobileFilters();
    }
  });

  // Boot
  initIntro();
  updateBucketBanner();
  initFacets();
  updateSavedCounter();
  render();
})();
