
(function(){
  // Safety checks: required existing DOM elements
  const controls = document.querySelector('.controls');
  const metroListEl = document.getElementById('metroList');
  const latInput = document.getElementById('lat');
  const lonInput = document.getElementById('lon');
  const locationNameEl = document.getElementById('locationName');
  if(!controls || !metroListEl || !latInput || !lonInput || !locationNameEl){
    console.warn('addon-search: required elements missing. Addon will not run.');
    return;
  }

  // Insert search widget at start of .controls
  const wrapper = document.createElement('div');
  wrapper.className = 'addon-search-wrap';
  wrapper.style.position = 'relative';
  wrapper.innerHTML = `
    <input id="addonSearchBox" type="search" placeholder="Search city or place (e.g. Tokyo, New York)" aria-label="Search location" autocomplete="off" />
    <ul id="addonSearchResults" class="addon-search-results" role="listbox" aria-label="Search suggestions" hidden></ul>
  `;
  controls.insertBefore(wrapper, controls.firstChild);

  // Inject minimal CSS that matches your theme (keeps original UI look)
  const css = `
  .addon-search-wrap { margin-right:12px; min-width:260px; }
  #addonSearchBox{
    padding:8px;border-radius:8px;background:#1e293b;color:inherit;border:1px solid #334155;
    min-width:260px; outline: none; font-family:inherit;
  }
  .addon-search-results{
    position:absolute;left:0;right:0;top:calc(100% + 6px);
    background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.04);
    max-height:260px;overflow:auto;border-radius:8px;padding:6px;margin:0;list-style:none;z-index:60;
  }
  .addon-search-results li{padding:8px;border-radius:6px;cursor:pointer;color:inherit}
  .addon-search-results li:hover{background:rgba(255,255,255,0.03)}
  .addon-search-results .place-desc{display:block;font-size:12px;color:#94a3b8}
  .addon-muted{color:#64748b;padding:6px}
  `;
  const styleEl = document.createElement('style');
  styleEl.textContent = css;
  document.head.appendChild(styleEl);

  const input = document.getElementById('addonSearchBox');
  const resultsEl = document.getElementById('addonSearchResults');

  // Simple fetch with timeout
  async function fetchWithTimeout(url, timeout = 9000, opts = {}) {
    const ctrl = new AbortController();
    const id = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(url, { signal: ctrl.signal, ...opts });
      clearTimeout(id);
      return res;
    } finally {
      try { clearTimeout(id); } catch(e) {}
    }
  }

  // Geocode via Open-Meteo geocoding API
  async function geocode(q){
    if(!q || !q.trim()) return [];
    const url = 'https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(q) + '&count=6&language=en&format=json';
    const r = await fetchWithTimeout(url, 7000);
    if(!r.ok) throw new Error('Geocoding failed: ' + r.status);
    const j = await r.json();
    // Open-Meteo returns results in j.results
    return j.results || [];
  }

  // Overpass query to find metro/subway stations near lat/lon
  async function overpassMetro(lat, lon, radius = 5000){
    const q = `
[out:json][timeout:25];
(
  node(around:${radius},${lat},${lon})[railway=station][subway=yes];
  node(around:${radius},${lat},${lon})[railway=station][station=subway];
  node(around:${radius},${lat},${lon})[public_transport=station][subway=yes];
  node(around:${radius},${lat},${lon})[railway=station][network~"metro|subway",i];
  way(around:${radius},${lat},${lon})[railway=station][subway=yes];
);
out center;
`;
    const url = 'https://overpass-api.de/api/interpreter';
    const r = await fetchWithTimeout(url, 20000, { method: 'POST', body: q, headers: { 'Content-Type': 'text/plain' }});
    if(!r.ok) throw new Error('Overpass failed: ' + r.status);
    return r.json();
  }

  // Escape HTML helper
  function esc(s){ return String(s||'').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }

  // Render NO Data exactly as requested
  function renderNoData(){
    metroListEl.innerHTML = `<div class="muted">NO Data</div>`;
  }

  // Render detected stations into existing metroList
  function renderStationsFromOverpass(overpassJson){
    if(!overpassJson || !Array.isArray(overpassJson.elements) || overpassJson.elements.length === 0){
      renderNoData();
      return;
    }
    const elems = overpassJson.elements;
    const names = new Map();
    elems.forEach(el => {
      if(el.tags && el.tags.name) {
        if(!names.has(el.tags.name)) names.set(el.tags.name, el);
      }
    });
    if(names.size === 0){
      renderNoData();
      return;
    }
    metroListEl.innerHTML = '';
    names.forEach((el, name) => {
      const div = document.createElement('div');
      div.className = 'line';
      div.innerHTML = `<div class="name"><span class="dot good" aria-hidden></span>${esc(name)}</div><div class="statusText">Detected</div>`;
      metroListEl.appendChild(div);
    });
  }

  // When a place is chosen: update lat/lon, location name, call updateAll(), then run Overpass and render results
  async function handlePlaceSelect(lat, lon, displayName){
    latInput.value = Number(lat).toFixed(6);
    lonInput.value = Number(lon).toFixed(6);
    locationNameEl.textContent = displayName || `${lat.toFixed(3)},${lon.toFixed(3)}`;

    // Trigger existing function to update weather/chart if available
    try { if(typeof updateAll === 'function') updateAll(); } catch(e){ console.warn('updateAll() call failed', e); }

    // Run Overpass detection and show results (5km)
    try {
      metroListEl.innerHTML = `<div class="muted">Detecting metro/subway stations nearby…</div>`;
      const over = await overpassMetro(lat, lon, 5000);
      renderStationsFromOverpass(over);
    } catch(err){
      console.warn('Overpass query failed', err);
      // If Overpass has an issue, show NO Data per requirement (avoid confusing errors in UI)
      renderNoData();
    }
  }

  // Wire up search box with debounced geocode suggestions
  let debounce = null;
  input.addEventListener('input', (ev) => {
    const q = ev.target.value.trim();
    if(debounce) clearTimeout(debounce);
    if(!q){ resultsEl.hidden = true; resultsEl.innerHTML = ''; return; }
    debounce = setTimeout(()=> doSearch(q), 300);
  });

  async function doSearch(q){
    resultsEl.hidden = true;
    resultsEl.innerHTML = '';
    try {
      const hits = await geocode(q);
      if(!Array.isArray(hits) || hits.length === 0){
        resultsEl.innerHTML = `<li class="addon-muted">No results</li>`;
        resultsEl.hidden = false;
        return;
      }
      hits.slice(0,6).forEach(h=>{
        const name = h.name || '';
        const admin = h.admin1 || h.admin2 || h.admin || '';
        const country = h.country || h.country_code || '';
        const desc = [admin, country].filter(Boolean).join(', ');
        const li = document.createElement('li');
        li.innerHTML = `<strong>${esc(name)}</strong><span class="place-desc">${esc(desc)}</span>`;
        li.addEventListener('click', () => {
          const lat = Number(h.latitude || h.lat || 0);
          const lon = Number(h.longitude || h.lon || 0);
          handlePlaceSelect(lat, lon, name);
          resultsEl.hidden = true;
          input.value = '';
        });
        resultsEl.appendChild(li);
      });
      resultsEl.hidden = false;
    } catch(e){
      console.warn('geocode failed', e);
      resultsEl.innerHTML = `<li class="addon-muted">Lookup error</li>`;
      resultsEl.hidden = false;
    }
  }

  // Hide suggestions when clicking outside
  document.addEventListener('click', (e) => {
    if(!wrapper.contains(e.target)) { resultsEl.hidden = true; }
  });

  // Initial no-op; do nothing else on load. The addon only reacts when user picks a place.
  // If you want to auto-detect for initial page coords you can call handlePlaceSelect with existing coords,
  // but we will not call it to avoid changing original startup behaviour.

})();
