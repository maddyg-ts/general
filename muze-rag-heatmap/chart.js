// ── CONFIGURATION ──────────────────────────────────────────────────────────
const COL_ROW = 'Ram Packaging Material';          // dimension (rows)
const MEASURES = [                                  // columns, in display order
  { field: 'Green - Vw Cost', label: 'Green', color: '#13731e' },
  { field: 'Amber - Vw Cost', label: 'Amber', color: '#ffa600' },
  { field: 'Red - Vw Cost',   label: 'Red',   color: '#d3341d' }
];
const SHOW_TOTAL = true;           // add a Total column
const SORT_BY_TOTAL_DESC = true;   // biggest material first
const CURRENCY_SYMBOL = '';        // e.g. '£', '$'
const HEADER_NOTE = 'Colour intensity is relative to the largest value in each column';
// ────────────────────────────────────────────────────────────────────────────

(function () {
  if (typeof viz === 'undefined') { console.error('Run inside Muze Studio.'); return; }
  const { getDataFromSearchQuery } = viz;

  let dm = null, schema = [], data = [];
  function signalRenderComplete() {
    const e = o => { try { if (o && typeof o.emitRenderCompletedEvent === 'function') { o.emitRenderCompletedEvent(); return true; } if (o && typeof o.emit === 'function') { o.emit('renderCompleted'); return true; } } catch (x) {} return false; };
    let ok = false;
    try { ok = e(viz && viz.events) || ok; } catch (x) {}
    try { ok = e(viz && viz.env && viz.env.events) || ok; } catch (x) {}
    try { ok = e(typeof events !== 'undefined' ? events : null) || ok; } catch (x) {}
    return ok;
  }
  function pull() {
    try { const _dm = getDataFromSearchQuery(); const g = _dm.getData();
          dm = _dm; schema = (g && g.schema) || []; data = (g && g.data) || []; } catch (x) {}
  }
  const _T0 = Date.now(), _MAX_WAIT = 118000, _GRACE = 6000, _POLL = 400;
  let _started = false;
  function _go() { if (!_started) { _started = true; start(); } }
  function _tick() {
    pull();
    const elapsed = Date.now() - _T0;
    if (data.length) return void _go();
    if (schema.length && elapsed > _GRACE) return void _go();
    if (elapsed > _MAX_WAIT) {
      if (!_started) { _started = true;
        const root = document.getElementById('chart-root');
        if (root) root.innerHTML = '<div class="kpi-error">Data did not load before the query timed out. Refresh the tile.</div>';
        signalRenderComplete(); }
      return;
    }
    setTimeout(_tick, _POLL);
  }
  { let _k = false; const _kick = () => { if (_k) return; _k = true; _tick(); };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(_kick));
    setTimeout(_kick, 0); }

  function start() {
    const norm = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    const findCol = t => { const x = norm(t);
      return schema.find(c => norm(c.displayName) === x || norm(c.name) === x) || null; };
    const idx = c => schema.indexOf(c);

    const rowCol = findCol(COL_ROW);
    const mCols = MEASURES.map(m => findCol(m.field));
    const rootEarly = document.getElementById('chart-root');
    const missing = [];
    if (!rowCol) missing.push(COL_ROW);
    MEASURES.forEach((m, i) => { if (!mCols[i]) missing.push(m.field); });
    if (missing.length) {
      const avail = schema.map(c => `"${c.displayName || c.name}"`).join(', ');
      if (rootEarly) rootEarly.innerHTML =
        `<div class="kpi-error">Missing field(s): ${missing.join(', ')}.<br>Available: ${avail || '(none)'}</div>`;
      signalRenderComplete();
      return;
    }

    // ── aggregate: material -> [v per measure] (sum; nulls = 0) ──
    const ri = idx(rowCol), mi = mCols.map(idx);
    const map = new Map();
    data.forEach(r => {
      const k = String(r[ri] ?? '—');
      if (!map.has(k)) map.set(k, MEASURES.map(() => 0));
      const acc = map.get(k);
      mi.forEach((j, i) => { const v = Number(r[j]); if (isFinite(v)) acc[i] += v; });
    });
    let rows = [...map.entries()].map(([name, vals]) => ({ name, vals, total: vals.reduce((a, b) => a + b, 0) }));
    rows.sort((a, b) => SORT_BY_TOTAL_DESC ? b.total - a.total : a.name.localeCompare(b.name));
    const colMax = MEASURES.map((_, i) => Math.max(0, ...rows.map(r => r.vals[i])));
    const colTotals = MEASURES.map((_, i) => rows.reduce((s, r) => s + r.vals[i], 0));

    // ── helpers ──
    const fmt = v => {
      const a = Math.abs(v);
      const s = a >= 1e9 ? (v / 1e9).toFixed(1) + 'B' : a >= 1e6 ? (v / 1e6).toFixed(1) + 'M'
              : a >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : v.toFixed(a ? 1 : 0);
      return CURRENCY_SYMBOL + s;
    };
    const fmtFull = v => CURRENCY_SYMBOL + Math.round(v).toLocaleString();
    const hex2rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    const lum = ([r, g, b]) => { const f = c => { c /= 255; return c <= .03928 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4); };
      return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    // blend colour over white by intensity; pick readable text colour
    function cellStyle(color, t) {
      const rgb = hex2rgb(color);
      const a = 0.14 + 0.86 * Math.sqrt(Math.max(0, Math.min(1, t)));   // sqrt keeps small values visible
      const mix = rgb.map(c => Math.round(255 * (1 - a) + c * a));
      const text = lum(mix) > 0.4 ? '#1e2748' : '#ffffff';
      return `background:rgb(${mix.join(',')});color:${text};`;
    }

    // heartbeat canvas (measure-only first — field names with , or & break dimension mounts)
    let heartbeat = false;
    function mountHeartbeatCanvas() {
      if (heartbeat) return;
      try {
        const m = viz && viz.muze; if (!m || typeof m.canvas !== 'function') return;
        const host = document.body || document.documentElement; if (!host) return;
        let hb = document.getElementById('ts-rc-heartbeat');
        if (!hb) { hb = document.createElement('div'); hb.id = 'ts-rc-heartbeat';
          hb.style.cssText = 'position:fixed;left:-10000px;top:0;width:320px;height:180px;opacity:0;pointer-events:none;overflow:hidden;';
          host.appendChild(hb); }
        const mes = mCols[0].displayName || mCols[0].name;
        const dim = rowCol.displayName || rowCol.name;
        const attempts = [
          () => m.canvas().rows([mes]).columns([]).data(dm).mount('#ts-rc-heartbeat'),
          () => m.canvas().rows([mes]).columns([dim]).data(dm).mount('#ts-rc-heartbeat')
        ];
        for (let i = 0; i < attempts.length; i++) {
          try { hb.innerHTML = ''; attempts[i](); heartbeat = true; break; }
          catch (x) { console.warn('heartbeat attempt ' + (i + 1) + ' failed:', x); }
        }
      } catch (x) { console.warn('heartbeat failed (non-fatal):', x); }
    }

    function applyScale() {
      const rt = document.getElementById('chart-root'); if (!rt) return;
      const W = rt.clientWidth || 560, H = rt.clientHeight || 340;
      const base = Math.min(W / 560, H / 320);
      rt.style.setProperty('--s', Math.max(0.75, Math.min(1.4, base)).toFixed(3));
    }

    // ── render ──
    let rendering = false;
    function buildView() {
      const wrap = document.createElement('div');
      wrap.setAttribute('data-built', '1');
      wrap.className = 'rag';
      const n = MEASURES.length + (SHOW_TOTAL ? 1 : 0);
      let h = `<div class="rag-grid" style="--n:${n};--rows:${rows.length}">`;
      h += `<div class="rag-h corner">${esc(COL_ROW.replace(/^Ram /, ''))}</div>`;
      MEASURES.forEach(m => { h += `<div class="rag-h"><span class="dot" style="background:${m.color}"></span>${esc(m.label)}</div>`; });
      if (SHOW_TOTAL) h += `<div class="rag-h total">Total</div>`;
      rows.forEach(r => {
        h += `<div class="rag-l" title="${esc(r.name)}">${esc(r.name)}</div>`;
        MEASURES.forEach((m, i) => {
          const v = r.vals[i];
          const tip = `${r.name} · ${m.label}: ${fmtFull(v)}`;
          if (!v) h += `<div class="rag-c zero" title="${esc(tip)}">–</div>`;
          else h += `<div class="rag-c" title="${esc(tip)}" style="${cellStyle(m.color, v / colMax[i])}">${fmt(v)}</div>`;
        });
        if (SHOW_TOTAL) h += `<div class="rag-c total" title="${esc(r.name + ' · Total: ' + fmtFull(r.total))}">${fmt(r.total)}</div>`;
      });
      h += `</div><div class="rag-note">${esc(HEADER_NOTE)}</div>`;
      wrap.innerHTML = h;
      return wrap;
    }
    function render() {
      const root = document.getElementById('chart-root'); if (!root) return;
      rendering = true;
      try {
        applyScale();
        root.innerHTML = '';
        root.appendChild(buildView());
        signalRenderComplete();
      } catch (err) {
        console.error('render failed:', err);
        root.innerHTML = `<div class="kpi-error">Render error: ${String(err && err.message || err)}</div>`;
        signalRenderComplete();
      } finally { rendering = false; }
    }

    render();
    signalRenderComplete();
    mountHeartbeatCanvas();
    [80, 400, 1500, 4000, 9000].forEach(t => setTimeout(signalRenderComplete, t));

    // reflow on tile resize
    try {
      const root = document.getElementById('chart-root');
      if (typeof ResizeObserver === 'function' && root) {
        let lw = 0, lh = 0, t;
        new ResizeObserver(es => { const r = es[0] && es[0].contentRect; if (!r) return;
          if (Math.abs(r.width - lw) < 2 && Math.abs(r.height - lh) < 2) return;
          lw = r.width; lh = r.height;
          clearTimeout(t); t = setTimeout(() => { if (!rendering) applyScale(); }, 100);
        }).observe(root);
      }
    } catch (x) {}

    // self-heal (capped)
    try {
      const r = document.getElementById('chart-root');
      if (r && r.parentNode && typeof MutationObserver === 'function') {
        let heals = 0;
        new MutationObserver(() => {
          if (rendering || heals >= 5) return;
          const c = document.getElementById('chart-root');
          if (c && c.querySelector('[data-built]') === null) { heals++; render(); }
        }).observe(r.parentNode, { childList: true, subtree: true });
      }
    } catch (x) { console.warn('self-heal unavailable:', x); }
  }
})();
