/* 半導體情報站：所有內容都從 data/*.json 讀取，改資料不必改程式。 */
(() => {
  'use strict';

  const TYPE_COLOR = { '晶圓廠': 'var(--s1)', '先進封裝': 'var(--s3)', '公司相關': 'var(--s2)' };
  const TYPE_ORDER = ['晶圓廠', '先進封裝', '公司相關'];
  const REL_ORDER = { '直接競爭': 0, '高': 1, '中': 2, '低': 3 };
  const NEWS_CATS = ['台積電', 'CPO', '供應鏈', '公司'];

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 無痕模式等情況忽略 */ } },
  };
  // 來源若標為 private 或沒有網址，只顯示標題、不放連結
  const srcLink = (src, short) => {
    if (!src) return '';
    const t = esc(short ? src.title.split('：')[0] : src.title);
    return src.url ? `<a href="${esc(src.url)}" target="_blank" rel="noopener">${t}</a>` : `<span>${t}</span>`;
  };
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  async function getJSON(path) {
    const r = await fetch(path, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return r.json();
  }

  /* ---------- Tooltip ---------- */
  const tip = $('#tooltip');
  function showTip(html, ev) {
    tip.innerHTML = html; tip.classList.add('show');
    const pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
    let x = ev.clientX + pad, y = ev.clientY + pad;
    if (x + w > innerWidth - 8) x = ev.clientX - w - pad;
    if (y + h > innerHeight - 8) y = ev.clientY - h - pad;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  }
  const hideTip = () => tip.classList.remove('show');

  /* ---------- Theme ---------- */
  function initTheme() {
    const saved = store.get('theme', null);
    if (saved) document.documentElement.dataset.theme = saved;
    $('#theme-btn').addEventListener('click', () => {
      const dark = document.documentElement.dataset.theme
        ? document.documentElement.dataset.theme === 'dark'
        : matchMedia('(prefers-color-scheme: dark)').matches;
      const next = dark ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      store.set('theme', next);
      window.dispatchEvent(new Event('themechange'));
    });
  }

  /* ---------- Router ---------- */
  const views = ['overview', 'map', 'packaging', 'supply', 'chain', 'cpo', 'company', 'talent', 'skills', 'news', 'sources'];
  const onShow = {};
  function route() {
    const [v, arg] = (location.hash.slice(1) || 'overview').split('/');
    const view = views.includes(v) ? v : 'overview';
    $$('section.view').forEach((s) => s.classList.toggle('active', s.id === 'view-' + view));
    $$('nav.tabs a').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === '#' + view));
    onShow[view]?.(arg);
    window.scrollTo({ top: 0 });
  }

  /* ---------- Overview ---------- */
  function renderOverview(meta) {
    document.title = meta.title;
    $('#site-title').textContent = meta.title;
    $('#site-subtitle').textContent = meta.subtitle;
    $('#summary').textContent = meta.summary;
    $('#updated').textContent = '更新：' + meta.updated;
    $('#kpis').innerHTML = meta.kpis.map((k) => `
      <div class="card kpi"><div class="label">${esc(k.label)}</div><div class="value">${esc(k.value)}</div><div class="note">${esc(k.note)}</div></div>`).join('');
    $('#highlights').innerHTML = meta.highlights.map((h) => `<li><b>${esc(h.title)}</b>${esc(h.body)}</li>`).join('');
    $('#disclaimer').textContent = meta.disclaimer;
    $('#footer-text').textContent = `${meta.disclaimer} 最後更新 ${meta.updated}。`;
  }

  /* ---------- Map ---------- */
  function initMap(sites, sources) {
    const state = { types: new Set(TYPE_ORDER), region: '', status: '', q: '', sel: null };
    const regions = [...new Set(sites.map((s) => s.region))];
    const statuses = [...new Set(sites.map((s) => s.status))];
    $('#region-select').insertAdjacentHTML('beforeend', regions.map((r) => `<option>${esc(r)}</option>`).join(''));
    $('#status-select').insertAdjacentHTML('beforeend', statuses.map((r) => `<option>${esc(r)}</option>`).join(''));
    $('#type-chips').innerHTML = TYPE_ORDER.map((t) =>
      `<button class="chip" aria-pressed="true" data-type="${esc(t)}"><i class="sw" style="background:${TYPE_COLOR[t]}"></i>${esc(t)}</button>`).join(' ');

    let map = null, tiles = null;
    const markers = {};

    const tileUrl = () => {
      const dark = document.documentElement.dataset.theme
        ? document.documentElement.dataset.theme === 'dark'
        : matchMedia('(prefers-color-scheme: dark)').matches;
      return 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
    };

    function popupHtml(s) {
      const src = (s.sources || []).map((id) => srcLink(sources[id], true)).filter(Boolean).join('、');
      return `<h4>${esc(s.name)}</h4>
        <div class="muted small">${esc(s.company)} · ${esc(s.country)} · ${esc(s.type)}</div>
        <div><b>製程／技術：</b>${esc(s.nodes.join('、'))}</div>
        <div><b>狀態：</b>${esc(s.status)}${s.start ? '（' + esc(s.start) + '）' : ''}</div>
        ${s.capacity ? `<div><b>產能：</b>${esc(s.capacity)}</div>` : ''}
        ${s.notes ? `<div style="margin-top:4px">${esc(s.notes)}</div>` : ''}
        ${src ? `<div class="small muted" style="margin-top:6px">來源：${src}</div>` : ''}`;
    }

    function build() {
      if (map) { map.invalidateSize(); return; }
      if (typeof L === 'undefined') { $('#map').innerHTML = '<div class="empty">地圖元件載入失敗，請檢查網路連線。</div>'; return; }
      map = L.map('map', { worldCopyJump: true, scrollWheelZoom: false }).setView([28, 60], 2);
      tiles = L.tileLayer(tileUrl(), {
        maxZoom: 18, className: 'base-tiles',
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);
      map.on('click', () => map.scrollWheelZoom.enable());
      sites.forEach((s) => {
        const m = L.circleMarker([s.lat, s.lng], {
          radius: 8, weight: 2, color: css('--surface') || '#fff', fillOpacity: .95,
          fillColor: css(TYPE_COLOR[s.type].slice(4, -1)),
        }).bindPopup(popupHtml(s), { maxWidth: 300 });
        m.on('click', () => select(s.id, false));
        markers[s.id] = m;
      });
      window.addEventListener('themechange', () => {
        tiles.setUrl(tileUrl());
        sites.forEach((s) => markers[s.id].setStyle({ color: css('--surface'), fillColor: css(TYPE_COLOR[s.type].slice(4, -1)) }));
      });
      apply(true);
    }

    function visible() {
      const q = state.q.toLowerCase();
      return sites.filter((s) => state.types.has(s.type)
        && (!state.region || s.region === state.region)
        && (!state.status || s.status === state.status)
        && (!q || [s.name, s.company, s.country, s.notes, s.capacity, ...s.nodes].join(' ').toLowerCase().includes(q)));
    }

    function apply(fit) {
      const vis = visible();
      const ids = new Set(vis.map((s) => s.id));
      if (map) sites.forEach((s) => { const m = markers[s.id]; ids.has(s.id) ? m.addTo(map) : m.remove(); });
      $('#site-list').innerHTML = vis.length ? vis.map((s) => `
        <div class="site-item${state.sel === s.id ? ' sel' : ''}" data-id="${esc(s.id)}" tabindex="0">
          <div class="t"><i class="dot" style="background:${TYPE_COLOR[s.type]}"></i>${esc(s.name)} <span class="badge">${esc(s.status)}</span></div>
          <div class="m">${esc(s.country)} · ${esc(s.nodes.join('、'))}</div>
        </div>`).join('') : '<div class="empty">沒有符合條件的基地</div>';
      if (fit && map && vis.length) {
        if (state.region === '台灣') map.fitBounds(L.latLngBounds(vis.map((s) => [s.lat, s.lng])).pad(0.3));
        else if (!state.region && !state.q && state.types.size === 3) map.setView([28, 60], 2);
        else map.fitBounds(L.latLngBounds(vis.map((s) => [s.lat, s.lng])).pad(0.4), { maxZoom: 8 });
      }
      renderRegionChart(vis);
    }

    function select(id, fly = true) {
      state.sel = id;
      $$('.site-item').forEach((el) => el.classList.toggle('sel', el.dataset.id === id));
      const s = sites.find((x) => x.id === id);
      if (map && s && fly) { map.flyTo([s.lat, s.lng], Math.max(map.getZoom(), 7), { duration: .6 }); markers[id].openPopup(); }
    }

    $('#type-chips').addEventListener('click', (e) => {
      const b = e.target.closest('.chip'); if (!b) return;
      const t = b.dataset.type;
      state.types.has(t) ? state.types.delete(t) : state.types.add(t);
      b.setAttribute('aria-pressed', state.types.has(t));
      apply(true);
    });
    $('#region-select').addEventListener('change', (e) => { state.region = e.target.value; apply(true); });
    $('#status-select').addEventListener('change', (e) => { state.status = e.target.value; apply(true); });
    $('#site-search').addEventListener('input', (e) => { state.q = e.target.value.trim(); apply(false); });
    $('#site-list').addEventListener('click', (e) => { const it = e.target.closest('.site-item'); if (it) select(it.dataset.id); });
    $('#site-list').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const it = e.target.closest('.site-item'); if (it) select(it.dataset.id); } });

    onShow.map = () => requestAnimationFrame(build);
    apply(false);
  }

  /* 各地區基地數：水平堆疊長條，依類型上色 */
  function renderRegionChart(vis) {
    const regions = [...new Set(vis.map((s) => s.region))];
    const rows = regions.map((r) => ({ r, by: TYPE_ORDER.map((t) => ({ t, n: vis.filter((s) => s.region === r && s.type === t).length })) }))
      .sort((a, b) => b.by.reduce((x, y) => x + y.n, 0) - a.by.reduce((x, y) => x + y.n, 0));
    if (!rows.length) { $('#region-chart').innerHTML = '<div class="empty">無資料</div>'; return; }
    const max = Math.max(...rows.map((r) => r.by.reduce((x, y) => x + y.n, 0)));
    const W = 460, L0 = 110, rowH = 30, H = rows.length * rowH + 8, sc = (W - L0 - 30) / max;
    let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="各地區基地數">`;
    rows.forEach((row, i) => {
      const y = i * rowH + 6; let x = L0; const tot = row.by.reduce((a, b) => a + b.n, 0);
      svg += `<text x="${L0 - 10}" y="${y + 14}" text-anchor="end">${esc(row.r)}</text>`;
      row.by.forEach(({ t, n }) => {
        if (!n) return; const w = n * sc;
        svg += `<rect x="${x}" y="${y}" width="${Math.max(w - 2, 1)}" height="20" rx="4" fill="${TYPE_COLOR[t]}" data-tip="${esc(row.r)} · ${esc(t)}：${n} 處"></rect>`;
        x += w;
      });
      svg += `<text class="val" x="${x + 6}" y="${y + 14}">${tot}</text>`;
    });
    svg += '</svg>';
    $('#region-chart').innerHTML = svg + `<div class="legend">${TYPE_ORDER.map((t) => `<span><i class="dot" style="background:${TYPE_COLOR[t]}"></i>${t}</span>`).join('')}</div>`;
    bindTips($('#region-chart'));
  }

  function bindTips(root) {
    root.querySelectorAll('[data-tip]').forEach((el) => {
      el.addEventListener('mousemove', (e) => showTip(el.dataset.tip, e));
      el.addEventListener('mouseleave', hideTip);
    });
  }

  /* ---------- Packaging ---------- */
  function renderPackaging(p) {
    // CoWoS：直條，實色到下緣、淺色延伸到上緣
    const W = 480, H = 280, L0 = 48, B = 240, T = 24;
    const max = 300000, ticks = [0, 100000, 200000, 300000];
    const y = (v) => B - (v / max) * (B - T);
    const bw = 56, step = (W - L0 - 20) / p.cowos.length;
    let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="CoWoS 月產能">`;
    ticks.forEach((t) => {
      svg += `<line class="gridline" x1="${L0}" x2="${W - 10}" y1="${y(t)}" y2="${y(t)}"/><text x="${L0 - 8}" y="${y(t) + 4}" text-anchor="end">${t / 10000}萬</text>`;
    });
    p.cowos.forEach((d, i) => {
      const cx = L0 + step * i + step / 2, x = cx - bw / 2;
      const tipTxt = `${esc(d.period)}：${esc(d.label)} 片/月<br>${esc(d.source)}`;
      svg += `<g data-tip="${tipTxt}">`;
      svg += `<rect x="${x - 6}" y="${T}" width="${bw + 12}" height="${B - T}" fill="transparent"/>`;
      if (d.high > d.low) svg += `<rect x="${x}" y="${y(d.high)}" width="${bw}" height="${y(d.low) - y(d.high) + 4}" rx="4" fill="var(--s1-soft)"/>`;
      svg += `<path d="M${x},${B} V${y(d.low) + 4} q0,-4 4,-4 H${x + bw - 4} q4,0 4,4 V${B} Z" fill="var(--s1)"/>`;
      svg += `<text class="val" x="${cx}" y="${y(d.high) - 8}" text-anchor="middle">${esc(d.label)}</text>`;
      svg += `<text x="${cx}" y="${B + 20}" text-anchor="middle">${esc(d.period)}</text></g>`;
    });
    svg += `<line class="axis" x1="${L0}" x2="${W - 10}" y1="${B}" y2="${B}"/></svg>`;
    $('#cowos-chart').innerHTML = svg;
    bindTips($('#cowos-chart'));

    // 客戶配置：單一系列水平長條
    const CW = 460, CL = 70, rh = 34;
    let c = `<svg class="chart" viewBox="0 0 ${CW} ${p.customers.length * rh + 6}" role="img" aria-label="CoWoS 客戶配置">`;
    p.customers.forEach((d, i) => {
      const yy = i * rh + 4, w = (d.share / 100) * (CW - CL - 50);
      const other = d.name === '其他';
      c += `<g data-tip="${esc(d.name)}：約 ${d.share}%"><text x="${CL - 10}" y="${yy + 15}" text-anchor="end">${esc(d.name)}</text>
        <rect x="${CL}" y="${yy}" width="${w}" height="22" rx="4" fill="${other ? 'var(--muted)' : 'var(--s1)'}"/>
        <text class="val" x="${CL + w + 8}" y="${yy + 15}">${d.share}%</text></g>`;
    });
    $('#cust-chart').innerHTML = c + '</svg>';
    $('#cust-note').textContent = p.customersNote;
    bindTips($('#cust-chart'));

    $('#copos-list').innerHTML = p.copos.map((t) => `<li>${esc(t)}</li>`).join('');
    $('#pack-notes').innerHTML = p.notes.map((t) => `<li>${esc(t)}</li>`).join('');
  }

  /* ---------- Supply chain ---------- */
  function renderSupply(rows) {
    const rels = ['直接競爭', '高', '中', '低'];
    const state = { rels: new Set(rels), stage: '', q: '', sort: null, dir: 1 };
    $('#rel-chips').innerHTML = rels.map((r) => `<button class="chip" aria-pressed="true" data-rel="${r}">關聯：${r}</button>`).join(' ');
    $('#stage-select').insertAdjacentHTML('beforeend', [...new Set(rows.map((r) => r.stage))].map((s) => `<option>${esc(s)}</option>`).join(''));
    const tbody = $('#supply-table tbody');
    const hl = (s, q) => q ? esc(s).replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), (m) => `<mark>${m}</mark>`) : esc(s);

    function draw() {
      const q = state.q.toLowerCase();
      let list = rows.filter((r) => state.rels.has(r.relevance) && (!state.stage || r.stage === state.stage)
        && (!q || [r.segment, ...r.global, ...r.taiwan, r.reason].join(' ').toLowerCase().includes(q)));
      if (state.sort) list = [...list].sort((a, b) => state.sort === 'relevance'
        ? (REL_ORDER[a.relevance] - REL_ORDER[b.relevance]) * state.dir
        : a[state.sort].localeCompare(b[state.sort], 'zh-Hant') * state.dir);
      tbody.innerHTML = list.length ? list.map((r) => `<tr>
        <td><b>${hl(r.segment, state.q)}</b></td>
        <td><span class="badge">${esc(r.stage)}</span></td>
        <td>${r.global.length ? hl(r.global.join('、'), state.q) : '—'}</td>
        <td>${hl(r.taiwan.join('、'), state.q)}</td>
        <td><span class="rel rel-${esc(r.relevance)}">${esc(r.relevance)}</span>${r.reason ? `<div class="small muted">${hl(r.reason, state.q)}</div>` : ''}</td>
      </tr>`).join('') : '<tr><td colspan="5" class="empty">沒有符合條件的環節</td></tr>';
    }
    $('#rel-chips').addEventListener('click', (e) => {
      const b = e.target.closest('.chip'); if (!b) return;
      const r = b.dataset.rel; state.rels.has(r) ? state.rels.delete(r) : state.rels.add(r);
      b.setAttribute('aria-pressed', state.rels.has(r)); draw();
    });
    $('#stage-select').addEventListener('change', (e) => { state.stage = e.target.value; draw(); });
    $('#supply-search').addEventListener('input', (e) => { state.q = e.target.value.trim(); draw(); });
    $$('#supply-table th[data-k]').forEach((th) => th.addEventListener('click', () => {
      const k = th.dataset.k; state.dir = state.sort === k ? -state.dir : 1; state.sort = k; draw();
    }));
    draw();
  }

  /* ---------- 公司 ---------- */
  function renderCompany(a, sources) {
    const W = 640, H = 460, L0 = 56, R = 620, T = 20, B = 400;
    const mx = (L0 + R) / 2, my = (T + B) / 2;
    const px = (v) => L0 + (v / 100) * (R - L0), py = (v) => B - (v / 100) * (B - T);
    let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="公司切入點評估矩陣">
      <rect x="${mx}" y="${T}" width="${R - mx}" height="${my - T}" fill="var(--tint)"/>
      <line class="gridline" x1="${mx}" x2="${mx}" y1="${T}" y2="${B}"/><line class="gridline" x1="${L0}" x2="${R}" y1="${my}" y2="${my}"/>
      <rect x="${L0}" y="${T}" width="${R - L0}" height="${B - T}" fill="none" class="axis" stroke="var(--axis)"/>
      <text x="${R - 10}" y="${T + 20}" text-anchor="end" font-weight="600">優先投入</text>
      <text x="${L0 + 10}" y="${T + 20}" font-weight="600">需合作補足能力</text>
      <text x="${R - 10}" y="${B - 10}" text-anchor="end" font-weight="600">可快速變現</text>
      <text x="${L0 + 10}" y="${B - 10}" font-weight="600">不建議主攻</text>
      <text x="${mx}" y="${B + 30}" text-anchor="middle">與公司現有技術、廠房的契合度（低 → 高）</text>
      <text transform="translate(${L0 - 22} ${my}) rotate(-90)" text-anchor="middle">市場規模與戰略價值（低 → 高）</text>`;
    a.entryPoints.forEach((e) => {
      const x = px(e.fit), y = py(e.value), left = e.fit > 55;
      svg += `<g class="pt" data-id="${e.id}" tabindex="0" role="button" aria-label="${esc(e.name)}">
        <circle cx="${x}" cy="${y}" r="16" fill="transparent"/>
        <circle cx="${x}" cy="${y}" r="${e.priority ? 9 : 7}" fill="${e.priority ? 'var(--s2)' : 'var(--muted)'}" stroke="var(--surface)" stroke-width="2"/>
        <text x="${left ? x - 14 : x + 14}" y="${y + 4}" text-anchor="${left ? 'end' : 'start'}" class="${e.priority ? 'val' : ''}">${esc(e.name)}（${esc(e.timing)}）</text></g>`;
    });
    $('#matrix').innerHTML = svg + '</svg>';

    function show(id) {
      const e = a.entryPoints.find((x) => x.id === id) || a.entryPoints[0];
      $$('#matrix .pt').forEach((g) => g.classList.toggle('sel', g.dataset.id === e.id));
      $('#entry-detail').innerHTML = `<h3>${esc(e.name)} ${e.priority ? '<span class="badge hi">建議優先</span>' : ''}</h3>
        <dl>
          <div><dt>預估營收貢獻時間</dt><dd>${esc(e.timing)}</dd></div>
          <div><dt>公司的優勢</dt><dd>${esc(e.advantage)}</dd></div>
          <div><dt>主要障礙</dt><dd>${esc(e.barrier)}</dd></div>
          <div><dt>競爭者</dt><dd>${esc(e.competitors)}</dd></div>
          <div><dt>評分（分析判斷）</dt><dd>契合度 ${e.fit} · 價值 ${e.value}</dd></div>
        </dl>
        <p class="small muted" style="margin:12px 0 0">其他候選：${a.entryPoints.filter((x) => x.id !== e.id).map((x) => `<a href="#company/${x.id}">${esc(x.name)}</a>`).join('、')}</p>`;
    }
    $('#matrix').addEventListener('click', (ev) => { const g = ev.target.closest('.pt'); if (g) location.hash = 'company/' + g.dataset.id; });
    $('#matrix').addEventListener('keydown', (ev) => { const g = ev.target.closest('.pt'); if (g && ev.key === 'Enter') location.hash = 'company/' + g.dataset.id; });
    onShow.company = (arg) => show(arg);
    show();

    const srcLinks = (ids) => ids.map((id) => srcLink(sources[id], true)).filter(Boolean).join('、');
    $('#status-table tbody').innerHTML = a.status.map((s) => `<tr><td><b>${esc(s.item)}</b></td><td>${esc(s.detail)}</td><td class="small">${srcLinks(s.sources)}</td></tr>`).join('');
    $('#positioning').textContent = a.positioning;
    $('#vs-innolux').textContent = a.vsInnolux;
    $('#risks').innerHTML = a.risks.map((r) => `<li>${esc(r)}</li>`).join('');
    const checked = store.get('watchlist', {});
    $('#watchlist').innerHTML = a.watchlist.map((w, i) => `<li><input type="checkbox" id="w${i}" ${(checked[w.text] ?? w.done) ? 'checked' : ''}><label for="w${i}">${esc(w.text)}</label></li>`).join('');
    $('#watchlist').addEventListener('change', (e) => {
      const i = +e.target.id.slice(1); checked[a.watchlist[i].text] = e.target.checked; store.set('watchlist', checked);
    });
  }

  /* ---------- CPO ---------- */
  function renderCPO(c, sources) {
    const links = (ids) => (ids || []).map((id) => srcLink(sources[id], true)).filter(Boolean).join('、');
    $('#cpo-lede').textContent = c.lede;
    $('#cpo-kpis').innerHTML = c.kpis.map((k) => `
      <div class="card kpi"><div class="label">${esc(k.label)}</div><div class="value">${esc(k.value)}</div><div class="note">${esc(k.note)}${k.source && sources[k.source] ? ' · ' + srcLink(sources[k.source], true) : ''}</div></div>`).join('');
    $('#cpo-flow').innerHTML = c.stages.map((s) => `
      <div class="card cpo-stage fit-${esc(s.fit)}" data-fit="${esc(s.fit)}">
        <div class="cpo-step"><span class="cpo-num">${s.step}</span><i class="lvl lvl-${esc(s.fit)}" title="公司可切入程度：${esc(s.fit)}"></i></div>
        <h3>${esc(s.name)}</h3>
        <p class="small">${esc(s.what)}</p>
        <div class="small"><span class="muted">台灣：</span>${s.tw.map(esc).join('、')}</div>
        <div class="small"><span class="muted">國際：</span>${s.global.map(esc).join('、')}</div>
        <div class="cpo-co small"><b>公司可切入：${esc(s.fit)}</b>　${esc(s.company)}</div>
      </div>`).join('');
    $('#cpo-only').addEventListener('click', (e) => {
      const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
      e.currentTarget.setAttribute('aria-pressed', on);
      $$('#cpo-flow .cpo-stage').forEach((el) => { el.hidden = on && el.dataset.fit === '低'; });
    });
    $('#cpo-entries').innerHTML = c.entries.map((e) => `
      <div class="card"><h3>${esc(e.title)} <span class="badge${e.level === '高' ? ' hi' : ''}">${esc(e.when)}</span></h3><p style="margin:0">${esc(e.body)}</p></div>`).join('');
    $('#cpo-timeline').innerHTML = c.timeline.map((t) => `
      <li><span class="cpo-when">${esc(t.when)}</span><div><b>${esc(t.title)}</b><p class="small" style="margin:2px 0">${esc(t.body)}</p><span class="small muted">${links(t.sources)}</span></div></li>`).join('');
    $('#cpo-risks').innerHTML = c.risks.map((r) => `<li>${esc(r)}</li>`).join('');
    $('#cpo-watch').innerHTML = c.watch.map((r) => `<li>${esc(r)}</li>`).join('');
    $('#cpo-note').textContent = c.note;
  }

  /* ---------- Talent ---------- */
  function renderTalent(t, sources) {
    $('#talent-lede').textContent = t.lede;
    $('#talent-kpis').innerHTML = t.kpis.map((k) => `
      <div class="card kpi"><div class="label">${esc(k.label)}</div><div class="value">${esc(k.value)}</div><div class="note">${esc(k.note)}${k.source && sources[k.source] ? ' · ' + srcLink(sources[k.source], true) : ''}</div></div>`).join('');
    // 版面順序：上排 高重疊（盯緊、立刻跟進），下排 低重疊（觀察、借勢）
    const order = ['watch', 'now', 'observe', 'leverage'];
    $('#talent-quad').innerHTML = order.map((id) => {
      const q = t.quadrants.find((x) => x.id === id);
      return `<div class="q q-${id}"><div class="q-head"><b>${esc(q.name)}</b><span class="badge${id === 'now' ? ' hi' : ''}">${esc(q.when)}</span></div>
        <ul>${q.examples.map((e) => `<li>${esc(e)}</li>`).join('')}</ul><div class="q-act">行動：${esc(q.action)}</div></div>`;
    }).join('');
    $('#talent-table tbody').innerHTML = t.events.slice().sort((a, b) => b.date.localeCompare(a.date)).map((e) => `<tr>
      <td class="small">${esc(e.date)}</td><td><b>${esc(e.company)}</b></td><td>${esc(e.event)}</td>
      <td><span class="badge${e.quadrant === '立刻跟進' ? ' hi' : ''}">${esc(e.quadrant)}</span></td><td class="small">${srcLink(sources[e.source], true)}</td></tr>`).join('');
    $('#talent-waves').innerHTML = t.waves.map((w) => `<li><span class="muted small">${esc(w.when)}</span><b>${esc(w.title)}</b><span>${esc(w.body)}</span></li>`).join('');
    $('#talent-takeaways').innerHTML = t.takeaways.map((x) => `<li>${esc(x)}</li>`).join('');
    $('#talent-note').textContent = t.note;
  }

  /* ---------- Allowance skills checklist ---------- */
  // 主管勾選「願意提供津貼加碼」的技能，也可在各大類自行新增技能。
  // 資料只存在瀏覽器 localStorage：allowance-picks（勾選的 id）、allowance-custom（自訂技能）、allowance-info（主管姓名）。
  // 分享連結格式：#skills/<id,id,...>~<主管>~<自訂技能 JSON>（技能 id 請勿更改）
  function renderSkills(d) {
    const ids = new Set(d.groups.flatMap((g) => g.skills.map((s) => s.id)));
    const total = ids.size;
    let picks = new Set(store.get('allowance-picks', []));
    let custom = store.get('allowance-custom', []); // [{ id, g, name }]
    let info = store.get('allowance-info', {});
    let preview = null; // 檢視別人分享的結果時唯讀，不動自己的資料
    const cur = () => preview || { picks, custom, info };
    const save = () => { store.set('allowance-picks', [...picks]); store.set('allowance-custom', custom); };
    const job104 = (kw) => `https://www.104.com.tw/jobs/search/?keyword=${encodeURIComponent(kw)}`;
    // 主管自行新增的技能獨立成最後一區
    const OTHER = d.groups.length;
    const groups = [...d.groups, { name: '其他：清單沒有的技能', skills: [] }];
    const groupSkills = (gi, c) => gi === OTHER ? c.custom.map((x) => ({ ...x, custom: true, kw: x.name })) : d.groups[gi].skills;
    const picked = (c) => groups.flatMap((g, gi) => groupSkills(gi, c).filter((s) => c.picks.has(s.id)).map((s) => ({ ...s, group: g.name })));

    $('#skills-lede').textContent = d.lede;
    $('#skills-note').textContent = d.note;

    function fillInfo() { $('#sk-who').value = cur().info.who || ''; $('#sk-who').disabled = !!preview; }
    $('#sk-who').addEventListener('input', (e) => { info.who = e.target.value; store.set('allowance-info', info); });

    function draw() {
      const c = cur(), list = picked(c);
      $('#sk-count').innerHTML = `已勾選 <b>${list.length}</b> 項` + (list.length ? `：${list.map((s) => esc(s.name)).join('、')}` : '');
      $('#skills-list').innerHTML = groups.map((g, gi) => {
        const rows = groupSkills(gi, c), n = rows.filter((s) => c.picks.has(s.id)).length;
        if (gi === OTHER && preview && !rows.length) return '';
        return `<div class="card sk-group ${n ? '' : 'none-picked'} ${gi === OTHER ? 'sk-other' : ''}"><h3>${esc(g.name)}
          <span class="sk-group-tools small"><span class="muted">${n} / ${rows.length}</span>
          ${preview || !rows.length ? '' : `<button class="link-btn" data-all="${gi}">${n === rows.length ? '取消全選' : '全選本類'}</button>`}</span></h3>
          ${rows.map((s) => `<label class="sk-row ${c.picks.has(s.id) ? 'on' : 'off'}">
            <input type="checkbox" data-id="${esc(s.id)}" ${c.picks.has(s.id) ? 'checked' : ''} ${preview ? 'disabled' : ''}>
            <span class="sk-info"><b>${esc(s.name)}${s.custom ? ' <span class="badge">自行新增</span>' : ''}</b>${s.desc ? `<span class="small muted">${esc(s.desc)}</span>` : ''}</span>
            <span class="sk-links small"><a href="${job104(s.kw)}" target="_blank" rel="noopener" title="在 104 搜尋：${esc(s.kw)}">104 職缺 ↗</a>
            ${s.custom && !preview ? `<button class="link-btn sk-del" data-del="${esc(s.id)}" title="刪除這個自訂技能">刪除</button>` : ''}</span>
          </label>`).join('')}
          ${gi === OTHER && !rows.length ? '<p class="small muted" style="margin:4px 0 8px">上面 7 大類沒有的技能，請在下方輸入後按「新增」，會自動勾選。</p>' : ''}
          ${gi === OTHER && !preview ? `<form class="sk-add"><input type="text" maxlength="40" placeholder="輸入技能名稱，例如：玻璃基板金屬化" aria-label="新增清單沒有的技能"><button class="btn" type="submit">新增</button></form>` : ''}
          </div>`;
      }).join('');
    }

    $('#skills-list').addEventListener('change', (e) => {
      const id = e.target.dataset?.id; if (!id || preview) return;
      e.target.checked ? picks.add(id) : picks.delete(id); save(); draw();
    });
    $('#skills-list').addEventListener('click', (e) => {
      if (preview) return;
      const del = e.target.closest('[data-del]');
      if (del) { e.preventDefault(); custom = custom.filter((x) => x.id !== del.dataset.del); picks.delete(del.dataset.del); save(); draw(); return; }
      const b = e.target.closest('[data-all]'); if (!b) return;
      const rows = groupSkills(+b.dataset.all, cur()), every = rows.every((s) => picks.has(s.id));
      rows.forEach((s) => every ? picks.delete(s.id) : picks.add(s.id)); save(); draw();
    });
    $('#skills-list').addEventListener('submit', (e) => {
      e.preventDefault(); if (preview) return;
      const f = e.target, name = f.querySelector('input').value.trim(); if (!name) return;
      const id = 'c' + Date.now().toString(36);
      custom.push({ id, name }); picks.add(id); save(); draw(); // 新增的技能預設勾選
      $('.sk-add input')?.focus();
    });

    $('#sk-goto-other').addEventListener('click', () => {
      const f = $('.sk-add'); if (!f) return;
      f.scrollIntoView({ behavior: 'smooth', block: 'center' }); f.querySelector('input').focus({ preventScroll: true });
    });
    const hint = (msg) => { $('#sk-hint').textContent = msg; };
    $('#sk-csv').addEventListener('click', () => {
      const c = cur(), list = picked(c);
      if (!list.length) { hint('還沒有勾選任何技能。'); return; }
      const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const today = new Date().toISOString().slice(0, 10);
      const lines = [['主管', c.info.who], ['匯出日期', today], ['勾選數', list.length], [],
        ['大類', '技能', '說明', '來源', '104 職缺搜尋']];
      list.forEach((s) => lines.push([s.group, s.name, s.desc || '', s.custom ? '主管自行新增' : '清單', job104(s.kw)]));
      const blob = new Blob(['﻿' + lines.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `allowance-skills_${today}.csv`; // 英文檔名，避免部分瀏覽器把中文檔名存成 download
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      hint('已下載勾選的技能，可直接用 Excel 開啟。');
    });
    $('#sk-print').addEventListener('click', () => { document.body.dataset.print = 'skills'; window.print(); });
    window.addEventListener('afterprint', () => { delete document.body.dataset.print; });
    $('#sk-share').addEventListener('click', async () => {
      const c = cur();
      const builtin = [...c.picks].filter((id) => ids.has(id));
      const cust = c.custom.filter((x) => c.picks.has(x.id)).map((x) => x.name);
      const url = `${location.origin}${location.pathname}#skills/${builtin.join(',') || '-'}~${encodeURIComponent(c.info.who || '')}~${encodeURIComponent(JSON.stringify(cust))}`;
      try { await navigator.clipboard.writeText(url); hint('已複製分享連結，貼到 Email 或 LINE 傳出即可。對方打開只會看到你的勾選，不會改到他自己的。'); }
      catch { hint('無法自動複製，請手動複製這個連結：' + url); }
    });
    $('#sk-reset').addEventListener('click', (e) => {
      const b = e.currentTarget;
      if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = '再按一次確認清除'; setTimeout(() => { b.dataset.confirm = ''; b.textContent = '全部清除'; }, 4000); return; }
      b.dataset.confirm = ''; b.textContent = '全部清除';
      picks = new Set(); custom = []; save(); draw(); hint('已清除所有勾選與自行新增的技能。');
    });

    function setPreview(p) {
      preview = p;
      if (p) $('#sk-banner').innerHTML = `<b>正在檢視 ${esc(p.info.who || '別人')} 分享的勾選結果</b>（唯讀，可匯出或列印）<button class="btn" data-a="apply">套用到我的清單</button><button class="btn ghost" data-a="close">回到我的清單</button>`;
      $('#sk-banner').hidden = !p;
      fillInfo(); draw();
    }
    $('#sk-banner').addEventListener('click', (e) => {
      const a = e.target.closest('button')?.dataset.a; if (!a) return;
      if (a === 'apply') { picks = new Set(preview.picks); custom = preview.custom.slice(); info = { ...preview.info }; save(); store.set('allowance-info', info); hint('已套用到你的清單。'); }
      history.replaceState(null, '', '#skills');
      setPreview(null);
    });
    onShow.skills = (arg) => {
      if (!arg) { if (preview) setPreview(null); return; }
      const [code, who, cj] = arg.split('~');
      if (!/^(-|[a-z0-9-]+(,[a-z0-9-]+)*)$/.test(code)) return;
      const dec = (x) => { try { return decodeURIComponent(x || ''); } catch { return ''; } };
      let cust = [];
      try { cust = JSON.parse(dec(cj) || '[]'); } catch { cust = []; }
      if (!Array.isArray(cust)) cust = [];
      // 相容舊格式 [大類, 名稱]
      const pc = cust.map((x) => Array.isArray(x) ? x[1] : x).filter((x) => typeof x === 'string' && x.trim())
        .map((x, i) => ({ id: 'c-share' + i, name: x.slice(0, 40) }));
      const pk = new Set([...code.split(',').filter((id) => ids.has(id)), ...pc.map((x) => x.id)]);
      setPreview({ picks: pk, custom: pc, info: { who: dec(who) } });
    };
    fillInfo(); draw();
  }

  /* ---------- News ---------- */
  function renderNews(issues) {
    issues.sort((a, b) => b.date.localeCompare(a.date));
    const state = { cats: new Set(NEWS_CATS), q: '', cur: issues[0]?.date };
    $('#cat-chips').innerHTML = NEWS_CATS.map((c) => `<button class="chip" aria-pressed="true" data-cat="${c}">${c}</button>`).join(' ');

    const itemHtml = (it) => `<div class="news-item"><div class="d">${esc(it.date)}</div><div>
      <div>${it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener"><b>${esc(it.title)}</b></a>` : `<b>${esc(it.title)}</b>`}<span class="badge cat">${esc(it.category)}</span></div>
      <div class="small">${esc(it.summary)}</div></div></div>`;

    function nav() {
      $('#issue-nav').innerHTML = issues.map((is) => `<button data-d="${is.date}" class="${!state.q && is.date === state.cur ? 'active' : ''}">第 ${is.issue} 期<small>${is.date}</small></button>`).join('');
    }
    function body() {
      const q = state.q.toLowerCase();
      if (q) {
        const hits = issues.flatMap((is) => is.items.filter((it) => state.cats.has(it.category)
          && [it.title, it.summary].join(' ').toLowerCase().includes(q)).map((it) => ({ ...it, issue: is.issue })));
        $('#issue-body').innerHTML = `<div class="card"><h3>搜尋「${esc(state.q)}」：${hits.length} 則</h3>${hits.map(itemHtml).join('') || '<div class="empty">沒有結果</div>'}</div>`;
        return;
      }
      const is = issues.find((x) => x.date === state.cur);
      if (!is) { $('#issue-body').innerHTML = '<div class="empty">尚無期數</div>'; return; }
      const groups = NEWS_CATS.filter((c) => state.cats.has(c)).map((c) => ({ c, items: is.items.filter((it) => it.category === c) })).filter((g) => g.items.length);
      $('#issue-body').innerHTML = `
        <div class="card summary-card"><h2>第 ${is.issue} 期｜${esc(is.date)}</h2><p style="margin:6px 0 0">${esc(is.headline)}</p></div>
        ${groups.map((g) => `<div class="card" style="margin-top:14px"><h3>${esc(g.c)}</h3>${g.items.map(itemHtml).join('')}</div>`).join('')}
        ${is.unverified?.length ? `<div class="card" style="margin-top:14px"><h3>待查證</h3><ul class="plain small">${is.unverified.map((u) => `<li>${esc(u)}</li>`).join('')}</ul></div>` : ''}
        ${is.implications?.length ? `<div class="card" style="margin-top:14px"><h3>對公司切入點的意涵</h3><ol class="impl">${is.implications.map((m) => `<li><b>${esc(m.title)}</b>：${esc(m.body)}</li>`).join("")}</ol></div>` : ""}
        ${is.next?.length ? `<div class="card" style="margin-top:14px"><h3>下期追蹤</h3><ul class="plain">${is.next.map((n) => `<li>${esc(n)}</li>`).join("")}</ul></div>` : ""}`;
    }
    $('#issue-nav').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      state.cur = b.dataset.d; state.q = ''; $('#news-search').value = ''; location.hash = 'news/' + state.cur;
    });
    $('#cat-chips').addEventListener('click', (e) => {
      const b = e.target.closest('.chip'); if (!b) return;
      const c = b.dataset.cat; state.cats.has(c) ? state.cats.delete(c) : state.cats.add(c);
      b.setAttribute('aria-pressed', state.cats.has(c)); body();
    });
    $('#news-search').addEventListener('input', (e) => { state.q = e.target.value.trim(); nav(); body(); });
    onShow.news = (arg) => { if (arg && issues.some((x) => x.date === arg)) state.cur = arg; nav(); body(); };
    nav(); body();

    // 首頁的最新一期
    const latest = issues[0];
    $('#latest-news').innerHTML = latest ? `<h3>第 ${latest.issue} 期｜${esc(latest.date)}</h3><p style="margin:0 0 6px">${esc(latest.headline)}</p>
      ${latest.items.slice(0, 4).map(itemHtml).join('')}<p style="margin:10px 0 0"><a href="#news/${latest.date}">閱讀完整一期 →</a></p>` : '<div class="empty">尚無期數</div>';
  }

  /* ---------- Value chain ---------- */
  function renderChain(vc, company) {
    const eps = Object.fromEntries(company.entryPoints.map((e) => [e.id, e]));
    const segs = vc.stages.flatMap((st) => st.segments.map((sg) => ({ ...sg, stage: st.name })));
    const tag = (id) => { const l = vc.entryLevels[id]; return l ? `<span class="tag-entry ${l.level}">切入 ${l.level}</span>` : ''; };
    $('#chain').innerHTML = vc.stages.map((st) => `<div class="stage">
      <div class="stage-head"><b>${esc(st.name)}</b><span>${esc(st.desc)}</span></div>
      ${st.segments.map((sg) => `<button class="seg${sg.entry ? ' entry' : ''}" data-id="${sg.id}">
        <div class="h">${esc(sg.name)}${sg.entry ? tag(sg.entry) : ''}</div>
        <div class="its">${sg.items.map((i) => `<span>${esc(i)}</span>`).join('')}</div></button>`).join('')}
    </div>`).join('');
    $('#chain-note').textContent = vc.note;
    const coList = (arr) => arr.length
      ? `<div class="co">${arr.map((c) => `<span class="${c.startsWith('公司') ? 'self' : ''}">${esc(c)}</span>`).join('')}</div>`
      : '<p class="small muted" style="margin:4px 0 10px">—</p>';

    function show(id) {
      const sg = segs.find((x) => x.id === id) || segs.find((x) => x.id === window.chainAPI?.current) || segs.find((x) => x.entry === 'gcs');
      if (window.chainAPI) { window.chainAPI.current = sg.id; window.chainAPI.onSelect?.(sg.id); }
      $$('#chain .seg').forEach((b) => b.classList.toggle('sel', b.dataset.id === sg.id));
      const ep = sg.entry && eps[sg.entry], lv = sg.entry && vc.entryLevels[sg.entry];
      $('#chain-detail').innerHTML = `<div class="small muted">${esc(sg.stage)}</div>
        <h3>${esc(sg.name)} ${sg.entry ? tag(sg.entry) : ''}</h3>
        <p style="margin:0 0 10px">${esc(sg.desc)}</p>
        <div class="small muted">台灣代表廠商</div>${coList(sg.tw)}
        <div class="small muted">國際代表廠商</div>${coList(sg.global)}
        ${ep ? `<div class="entry-box"><b>公司切入機會：${esc(lv.label)}</b>
          <dl style="margin:8px 0 0;display:grid;gap:6px" class="small">
            <div><dt class="muted">優勢</dt><dd style="margin:0">${esc(ep.advantage)}</dd></div>
            <div><dt class="muted">障礙</dt><dd style="margin:0">${esc(ep.barrier)}</dd></div>
            <div><dt class="muted">預估營收貢獻</dt><dd style="margin:0">${esc(ep.timing)}</dd></div>
          </dl>
          <p class="small" style="margin:8px 0 0"><a href="#company/${ep.id}">在評估矩陣中查看 →</a></p></div>`
        : '<p class="small muted" style="margin:8px 0 0">非公司主要切入環節。</p>'}`;
    }
    $('#chain').addEventListener('click', (e) => {
      const b = e.target.closest('.seg'); if (!b) return;
      show(b.dataset.id);
      if (innerWidth <= 900) $('#chain-detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $('#chain-only').addEventListener('click', (e) => {
      const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
      e.currentTarget.setAttribute('aria-pressed', on);
      $('#chain').classList.toggle('only', on);
    });
    window.chainAPI = { vc, show, current: null, onSelect: null };
    // 平面圖／3D 立體圖切換；3D 元件第一次切換時才載入
    let loaded3d = false;
    function setMode(mode) {
      const is3d = mode === '3d';
      $$('#chain-mode .chip').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === mode));
      $('#chain').hidden = is3d;
      $('#chain3d-wrap').hidden = !is3d;
      store.set('chainMode', mode);
      if (is3d && !loaded3d) {
        loaded3d = true;
        import('./chain3d.js').catch((err) => {
          console.error(err);
          $('#chain3d').innerHTML = '<div class="empty">這個瀏覽器無法顯示 3D 圖，請改用平面圖。</div>';
        });
      }
    }
    $('#chain-mode').addEventListener('click', (e) => { const b = e.target.closest('.chip'); if (b) setMode(b.dataset.mode); });
    onShow.chain = (arg) => show(arg);
    show();
    setMode(store.get('chainMode', '2d') === '3d' ? '3d' : '2d');
  }

  /* ---------- Sources ---------- */
  function renderSources(sources) {
    const tiers = {};
    Object.values(sources).forEach((s) => (tiers[s.tier] ||= []).push(s));
    $('#source-list').innerHTML = Object.entries(tiers).map(([t, list]) => `<div class="card" style="margin-bottom:14px"><h3>${esc(t)}</h3><ul class="plain">
      ${list.sort((a, b) => b.date.localeCompare(a.date)).map((s) => `<li>${srcLink(s)} <span class="muted small">${esc(s.date)}</span></li>`).join('')}</ul></div>`).join('');
  }

  /* ---------- Boot ---------- */
  async function boot() {
    initTheme();
    try {
      const [meta, sites, packaging, supply, company, sources, newsIdx, valueChain, talent, skills, cpo] = await Promise.all([
        getJSON('data/meta.json'), getJSON('data/sites.json'), getJSON('data/packaging.json'),
        getJSON('data/supply-chain.json'), getJSON('data/company.json'), getJSON('data/sources.json'), getJSON('data/news/index.json'), getJSON('data/value-chain.json'), getJSON('data/talent.json'), getJSON('data/skills.json'), getJSON('data/cpo.json'),
      ]);
      const issues = await Promise.all(newsIdx.issues.map((d) => getJSON(`data/news/${d}.json`)));
      renderOverview(meta);
      initMap(sites, sources);
      renderPackaging(packaging);
      renderSupply(supply);
      renderCompany(company, sources);
      renderChain(valueChain, company);
      renderCPO(cpo, sources);
      renderTalent(talent, sources);
      renderSkills(skills);
      renderNews(issues);
      renderSources(sources);
    } catch (err) {
      console.error(err);
      $('main').innerHTML = `<div class="card"><h2>資料載入失敗</h2><p>${esc(err.message)}</p>
        <p class="muted">若是直接雙擊開啟 index.html，瀏覽器會擋下資料檔。請改用本機伺服器（在資料夾內執行 <code>python3 -m http.server</code>，再開 http://localhost:8000），或放上 GitHub Pages。</p></div>`;
      return;
    }
    window.addEventListener('hashchange', route);
    route();
  }
  boot();
})();
