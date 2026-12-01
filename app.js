/* 아기랑 지도 - 화면 동작
   데이터는 data/ 폴더의 JSON 파일에서 읽어요. (GitHub Actions가 공공데이터에서 자동으로 갱신)
   - data/toilets.json : 기저귀 교환대가 있는 공중화장실
   - data/nurse.json   : 수유실 (있을 때만)
   - data/hosp.json    : 야간 소아진료 (있을 때만)
   각 항목 형식: { n:이름, a:주소, h:시간, p:전화, x:교환대 위치, lat, lng } */
{
const CFG = window.CONFIG || {};
const CATS = {
  nurse:  { label: '수유실',        color: 'var(--nurse)',  hex: '#ef6f6c', file: 'data/nurse.json' },
  diaper: { label: '기저귀 교환대', color: 'var(--diaper)', hex: '#1f9e8f', file: 'data/toilets.json' },
  hosp:   { label: '야간 소아진료', color: 'var(--hosp)',   hex: '#4257b2', file: 'data/hosp.json' }
};
const on = { nurse: true, diaper: true, hosp: true };
const rows = { nurse: [], diaper: [], hosp: [] };
let ref = null, picking = false, map = null, clusterer = null, refMarker = null, pop = null, geocoder = null, points = [];
const geoCache = new Map(); let geoBusy = false;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dist = (a, b) => { const R = 6371, r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lng - a.lng) * r; const s = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(s)); };
const fmt = k => k < 1 ? Math.round(k * 1000) + 'm' : k.toFixed(1) + 'km';

/* ---------- 광고 ----------
   광고 영역(하단)에 애드센스 광고 칸을 넣어요.
   - 애드센스 승인 전에는 광고가 비어 있고 안내 문구만 보여요.
   - 승인 후 config.js에 ADSENSE_SLOT(광고 단위 번호)을 넣으면 그 광고 단위로 표시돼요. */
if (CFG.ADSENSE_CLIENT) {
  if (!document.querySelector('script[src*="adsbygoogle.js"]')) {
    const s = document.createElement('script'); s.async = true; s.crossOrigin = 'anonymous';
    s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(CFG.ADSENSE_CLIENT);
    document.head.appendChild(s);
  }
  const ins = document.createElement('ins');
  ins.className = 'adsbygoogle'; ins.dataset.adClient = CFG.ADSENSE_CLIENT;
  if (CFG.ADSENSE_SLOT) ins.dataset.adSlot = CFG.ADSENSE_SLOT;
  ins.dataset.adFormat = 'horizontal'; ins.dataset.fullWidthResponsive = 'true';
  if (CFG.ADSENSE_TEST) ins.dataset.adtest = 'on';
  $('adbar').appendChild(ins);
  try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (e) {}
  const ph = $('adbar').querySelector('.ph');
  const watch = () => { const st = ins.getAttribute('data-ad-status'); if (st === 'filled') { if (ph) ph.remove(); } else if (ph) { ph.textContent = st === 'unfilled' ? '광고 영역 (아직 표시할 광고가 없어요 · 애드센스 승인 후 채워져요)' : '광고 영역 (애드센스 연결됨 · 승인 후 광고가 표시돼요)'; } };
  watch(); new MutationObserver(watch).observe(ins, { attributes: true, attributeFilter: ['data-ad-status'] });
}

/* ---------- 데이터 ---------- */
async function loadData() {
  for (const [k, c] of Object.entries(CATS)) {
    try {
      const r = await fetch(c.file, { cache: 'no-cache' });
      if (!r.ok) continue;
      const arr = await r.json();
      rows[k] = (Array.isArray(arr) ? arr : []).filter(o => o && o.n).map(o => ({
        n: String(o.n), a: String(o.a || ''), h: String(o.h || ''), p: String(o.p || ''), x: String(o.x || ''),
        lat: Number.isFinite(+o.lat) && o.lat !== null && o.lat !== '' ? +o.lat : null,
        lng: Number.isFinite(+o.lng) && o.lng !== null && o.lng !== '' ? +o.lng : null
      }));
    } catch (e) { /* 파일이 없으면 건너뜀 */ }
  }
  try {
    const st = await (await fetch('data/status.json', { cache: 'no-cache' })).json();
    const s = String(st.lastSync || '');
    $('syncText').textContent = s.length >= 12 ? `공공데이터 ${s.slice(0, 4)}.${s.slice(4, 6)}.${s.slice(6, 8)} ${s.slice(8, 10)}:${s.slice(10, 12)} 기준` : '';
  } catch (e) { $('syncText').textContent = ''; }
  render(); fitAll(); geoNearby();
}

/* ---------- 지도 그리기 ---------- */
const pinImg = {};
function img(cat) {
  if (pinImg[cat]) return pinImg[cat];
  const c = cat === 'me' ? '#f2a900' : CATS[cat].hex, r = cat === 'me' ? 11 : 8, s = r * 2 + 6;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}"><circle cx="${s / 2}" cy="${s / 2}" r="${r}" fill="${c}" stroke="#fff" stroke-width="3"/></svg>`;
  return pinImg[cat] = new kakao.maps.MarkerImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), new kakao.maps.Size(s, s), { offset: new kakao.maps.Point(s / 2, s / 2) });
}
function popupHtml(p) {
  const c = CATS[p.c];
  return `<div class="pop"><button class="x" aria-label="닫기">×</button><span class="tag" style="background:${c.hex}">${esc(c.label)}</span><b>${esc(p.n)}</b>` +
    (p.a ? `<div>${esc(p.a)}</div>` : '') + (p.x ? `<div>교환대 위치: ${esc(p.x)}</div>` : '') +
    (p.h ? `<div>시간: ${esc(p.h)}</div>` : '') + (p.p ? `<div>전화: ${esc(p.p)}</div>` : '') +
    (ref ? `<div>기준점에서 ${fmt(dist(ref, p))}</div>` : '') +
    `<div style="margin-top:4px"><a href="https://map.kakao.com/link/to/${encodeURIComponent(p.n)},${p.lat},${p.lng}" target="_blank" rel="noopener">카카오맵 길찾기</a>` +
    `<a href="https://map.naver.com/p/search/${encodeURIComponent(p.a || p.n)}" target="_blank" rel="noopener">네이버지도</a></div></div>`;
}
function openPop(p) {
  const el = document.createElement('div'); el.innerHTML = popupHtml(p);
  el.querySelector('.x').onclick = () => pop.setMap(null);
  pop.setContent(el.firstChild); pop.setPosition(new kakao.maps.LatLng(p.lat, p.lng)); pop.setMap(map);
}
function render() {
  const q = '';
  points = [];
  for (const k of Object.keys(CATS)) {
    if (!on[k]) continue;
    for (const r of rows[k]) {
      if (r.lat == null) continue;
      if (q && !(r.n.includes(q) || r.a.includes(q))) continue;
      points.push({ ...r, c: k });
    }
  }
  if (clusterer) {
    clusterer.clear();
    clusterer.addMarkers(points.map(p => {
      const m = new kakao.maps.Marker({ position: new kakao.maps.LatLng(p.lat, p.lng), image: img(p.c), title: p.n });
      kakao.maps.event.addListener(m, 'click', () => openPop(p)); return m;
    }));
  }
  renderChips(); renderList();
}
function center() { if (!map) return { lat: CFG.START?.lat ?? 37.5665, lng: CFG.START?.lng ?? 126.978 }; const c = map.getCenter(); return { lat: c.getLat(), lng: c.getLng() }; }
function renderChips() {
  $('chips').innerHTML = Object.entries(CATS).map(([k, c]) =>
    `<button class="chip" data-k="${k}" aria-pressed="${on[k]}"><span class="dot" style="background:${c.color}"></span>${esc(c.label)} <b>${rows[k].length.toLocaleString()}</b></button>`).join('');
}
function renderList() {
  const base = ref || center();
  $('listTitle').textContent = ref ? '기준점에서 가까운 곳' : '지도 가운데에서 가까운 곳';
  const near = points.map(p => ({ p, d: dist(base, p) })).sort((a, b) => a.d - b.d).slice(0, 30);
  if (!near.length) { $('list').innerHTML = `<li class="help" style="padding:8px">${geoBusy ? '이 동네 위치를 찾는 중이에요…' : '이 근처에 표시할 곳이 없어요. 지도를 옮기거나 확대해 보세요.'}</li>`; return; }
  $('list').innerHTML = near.map(({ p, d }, i) => `<li><button data-i="${i}" title="${esc(p.n + (p.a ? ' · ' + p.a : ''))}"><span class="dot" style="background:${CATS[p.c].color}"></span><span class="nm">${esc(p.n)}</span><span class="km">${fmt(d)}</span><span class="ad">${esc(p.a)}</span></button></li>`).join('');
  $('list').onclick = e => { const b = e.target.closest('button'); if (!b || !map) return; const p = near[+b.dataset.i].p; map.setLevel(3); map.setCenter(new kakao.maps.LatLng(p.lat, p.lng)); openPop(p); };
}
function fitAll() {
  if (!map || ref) return;
  const all = Object.values(rows).flat().filter(r => r.lat != null);
  if (!all.length || all.length > 3000) return; // 전국 데이터면 처음 위치 그대로
  const b = new kakao.maps.LatLngBounds(); for (const r of all) b.extend(new kakao.maps.LatLng(r.lat, r.lng)); map.setBounds(b);
}
function setRef(lat, lng, label) {
  ref = { lat, lng };
  if (map) {
    const ll = new kakao.maps.LatLng(lat, lng);
    if (refMarker) refMarker.setMap(null);
    refMarker = new kakao.maps.Marker({ position: ll, image: img('me'), title: label, zIndex: 10 }); refMarker.setMap(map);
    if (map.getLevel() > 5) map.setLevel(5); map.setCenter(ll);
  }
  renderList();
}

/* ---------- 좌표가 없는 곳: 지금 보는 동네만 카카오 주소 검색으로 위치를 찾음 (저장하지 않음) ---------- */
let geoT = null;
function geoNearby() {
  clearTimeout(geoT);
  geoT = setTimeout(() => {
    if (!map || !geocoder || geoBusy || map.getLevel() > 7) return;
    const missing = Object.values(rows).flat().filter(x => x.lat == null && x.a);
    if (!missing.length) return;
    const c = map.getCenter();
    geocoder.coord2RegionCode(c.getLng(), c.getLat(), (res, st) => {
      if (st !== kakao.maps.services.Status.OK || !res.length) return;
      const r = res.find(x => x.region_type === 'H') || res[0];
      const sido = r.region_1depth_name.slice(0, 2), gu = r.region_2depth_name;
      const todo = [...new Set(missing.filter(x => !geoCache.has(x.a) && x.a.includes(gu) && x.a.includes(sido)).map(x => x.a))].slice(0, 300);
      if (!todo.length) return;
      geoBusy = true; $('status').textContent = `${gu} 주변 위치를 찾는 중… (${todo.length}곳)`;
      let i = 0, done = 0;
      const next = () => {
        if (i >= todo.length) return;
        const addr = todo[i++];
        geocoder.addressSearch(addr, (out, s) => {
          const g = (s === kakao.maps.services.Status.OK && out[0]) ? { lat: +out[0].y, lng: +out[0].x } : null;
          geoCache.set(addr, g);
          if (g) for (const x of missing) if (x.a === addr) { x.lat = g.lat; x.lng = g.lng; }
          done++;
          if (done % 40 === 0) render();
          if (done === todo.length) { geoBusy = false; $('status').textContent = ''; render(); } else next();
        });
      };
      for (let k = 0; k < 4; k++) next();
    });
  }, 600);
}

/* ---------- 이벤트 ---------- */
$('chips').addEventListener('click', e => { const b = e.target.closest('.chip'); if (!b) return; on[b.dataset.k] = !on[b.dataset.k]; render(); });
/* ---------- 주소·장소 검색 + 자동완성 ----------
   입력하면 아래에 추천 목록이 나와요 (지도에 있는 시설 + 카카오 장소/주소).
   ↑↓로 고르고 Tab·Enter·클릭으로 선택하면 그 위치로 이동해요. Esc로 닫기. */
let sugg = [], active = -1, sugT = null, sugSeq = 0;
const box = $('places'), qEl = $('q');
function closeSugg() { box.hidden = true; box.innerHTML = ''; sugg = []; active = -1; qEl.setAttribute('aria-expanded', 'false'); qEl.removeAttribute('aria-activedescendant'); }
function drawSugg(hint) {
  if (!sugg.length) { if (hint) { box.innerHTML = `<li class="hint">${esc(hint)}</li>`; box.hidden = false; } else closeSugg(); return; }
  box.innerHTML = sugg.map((p, i) => {
    const tag = p.c ? `<span class="kind" style="background:${CATS[p.c].hex}">${esc(CATS[p.c].label)}</span>` : '';
    return `<li><button type="button" class="opt" id="opt${i}" role="option" aria-selected="${i === active}" data-i="${i}" title="${esc(p.name + (p.addr ? ' · ' + p.addr : ''))}"><b>${tag}${esc(p.name)}</b><small>${esc(p.addr || '')}</small></button></li>`;
  }).join('') + '<li class="hint">↑↓ 이동 · Tab/Enter 선택 · Esc 닫기</li>';
  box.hidden = false; qEl.setAttribute('aria-expanded', 'true');
  if (active >= 0) { qEl.setAttribute('aria-activedescendant', 'opt' + active); $('opt' + active)?.scrollIntoView({ block: 'nearest' }); }
}
function pickSugg(i) {
  const p = sugg[i]; if (!p) return;
  qEl.value = p.name; closeSugg();
  if (p.c) { if (map) { map.setLevel(3); map.setCenter(new kakao.maps.LatLng(p.lat, p.lng)); } setRef(p.lat, p.lng, p.name); openPop({ ...p.row, c: p.c }); }
  else goTo(p);
}
function goTo(p) { if (map && map.getLevel() > 4) map.setLevel(4); setRef(p.lat, p.lng, p.name); $('status').textContent = `'${p.name}' 주변이에요. 가까운 곳을 아래에서 확인하세요.`; }
function localMatches(q) {
  const out = [];
  for (const k of Object.keys(CATS)) for (const r of rows[k]) {
    if (r.lat == null) continue;
    if (r.n.includes(q) || r.a.includes(q)) out.push({ name: r.n, addr: r.a, lat: r.lat, lng: r.lng, c: k, row: r });
    if (out.length >= 4) return out;
  }
  return out;
}
function fetchSugg(q, done) {
  const seq = ++sugSeq;
  const local = localMatches(q);
  if (!window.kakao || !kakao.maps.services) { done(seq, local); return; }
  const S = kakao.maps.services.Status;
  new kakao.maps.services.Places().keywordSearch(q, (res, st) => {
    const places = st === S.OK ? res.slice(0, 7).map(r => ({ name: r.place_name, addr: r.road_address_name || r.address_name, lat: +r.y, lng: +r.x })) : [];
    if (places.length) { done(seq, local.concat(places)); return; }
    geocoder.addressSearch(q, (res2, st2) => {
      const addrs = st2 === S.OK ? res2.slice(0, 5).map(r => ({ name: r.road_address?.address_name || r.address_name, addr: r.address?.address_name || '', lat: +r.y, lng: +r.x })) : [];
      done(seq, local.concat(addrs));
    });
  }, map ? { location: map.getCenter() } : {});
}
qEl.addEventListener('input', () => {
  clearTimeout(sugT);
  const q = qEl.value.trim();
  if (q.length < 2) { closeSugg(); return; }
  sugT = setTimeout(() => fetchSugg(q, (seq, list) => {
    if (seq !== sugSeq || qEl.value.trim() !== q) return;   // 더 최근 입력이 있으면 무시
    sugg = list; active = -1; drawSugg(list.length ? '' : '추천할 곳이 없어요. 도로명 주소나 건물 이름으로 입력해 보세요.');
  }), 250);
});
qEl.addEventListener('keydown', e => {
  if (e.isComposing || e.keyCode === 229) return; // 한글 입력 조합 중에는 무시
  if (box.hidden || !sugg.length) { if (e.key === 'Escape') closeSugg(); return; }
  if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % sugg.length; drawSugg(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + sugg.length) % sugg.length; drawSugg(); }
  else if (e.key === 'Tab' || e.key === 'Enter') { e.preventDefault(); pickSugg(active >= 0 ? active : 0); }
  else if (e.key === 'Escape') { e.preventDefault(); closeSugg(); }
});
box.addEventListener('mousedown', e => e.preventDefault()); // 클릭할 때 입력창 포커스 유지
box.addEventListener('click', e => { const b = e.target.closest('.opt'); if (b) pickSugg(+b.dataset.i); });
qEl.addEventListener('blur', () => setTimeout(closeSugg, 150));
$('sf').addEventListener('submit', e => {
  e.preventDefault();
  const q = qEl.value.trim(); if (!q) return;
  if (sugg.length) { pickSugg(active >= 0 ? active : 0); return; }
  $('status').textContent = '찾는 중…';
  fetchSugg(q, (seq, list) => {
    if (!list.length) { $('status').textContent = `'${q}'을(를) 찾지 못했어요. 도로명 주소나 건물 이름으로 다시 검색해 보세요.`; return; }
    $('status').textContent = '';
    if (list.length === 1) { sugg = list; pickSugg(0); } else { sugg = list; active = 0; drawSugg(); qEl.focus(); }
  });
});
$('locate').onclick = () => {
  $('status').textContent = '위치를 확인하는 중…';
  if (!navigator.geolocation) { $('status').textContent = '이 브라우저는 위치를 지원하지 않아요. 지도에서 기준점을 찍어 주세요.'; return; }
  navigator.geolocation.getCurrentPosition(p => { $('status').textContent = ''; setRef(p.coords.latitude, p.coords.longitude, '내 위치'); },
    () => { $('status').textContent = '위치를 가져오지 못했어요. "지도에서 기준점 찍기"를 써 주세요.'; }, { enableHighAccuracy: true, timeout: 10000 });
};
$('pick').onclick = () => { picking = true; $('status').textContent = '지도에서 원하는 곳을 눌러 주세요.'; };

function initMap() {
  const st = CFG.START || {};
  map = new kakao.maps.Map($('map'), { center: new kakao.maps.LatLng(st.lat ?? 37.5665, st.lng ?? 126.978), level: st.level ?? 7 });
  map.addControl(new kakao.maps.ZoomControl(), kakao.maps.ControlPosition.RIGHT);
  clusterer = new kakao.maps.MarkerClusterer({ map, averageCenter: true, minLevel: 6, gridSize: 60,
    styles: [{ width: '40px', height: '40px', background: 'rgba(43,38,48,.82)', borderRadius: '20px', color: '#fff', textAlign: 'center', fontWeight: '700', lineHeight: '40px', border: '3px solid #fff' }] });
  pop = new kakao.maps.CustomOverlay({ yAnchor: 1, zIndex: 20 });
  geocoder = new kakao.maps.services.Geocoder();
  kakao.maps.event.addListener(map, 'click', e => { if (!picking) return; picking = false; $('status').textContent = ''; const ll = e.latLng; setRef(ll.getLat(), ll.getLng(), '기준점'); });
  kakao.maps.event.addListener(map, 'idle', () => { if (!ref) renderList(); geoNearby(); });
  loadData();
}
if (window.kakao && kakao.maps && kakao.maps.load) kakao.maps.load(initMap);
else {
  $('map').innerHTML = '<div class="maperr"><b>카카오 지도를 불러오지 못했어요.</b><br>카카오디벨로퍼스의 JavaScript SDK 도메인에 이 사이트 주소가 등록돼 있는지 확인해 주세요.</div>';
  loadData();
}
}
