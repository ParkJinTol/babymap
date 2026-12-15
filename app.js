/* 아기랑 지도 - 화면 동작
   데이터는 data/ 폴더의 JSON 파일에서 읽어요. (GitHub Actions가 공공데이터에서 자동으로 갱신)
   - data/toilets.json : 기저귀 교환대가 있는 공중화장실
   - data/nurse.json   : 수유실 (있을 때만)
   - data/night.json   : 야간·휴일 소아진료
   - data/peds.json    : 소아과
   - data/obgy.json    : 산부인과
   각 항목 형식: { n:이름, a:주소, h:시간, p:전화, x:교환대 위치, lat, lng } */
{
const CFG = window.CONFIG || {};
const CATS = {
  nurse:  { label: '수유실',          hex: '#ef6f6c', file: 'data/nurse.json',   x: '위치' },
  diaper: { label: '기저귀 교환대',   hex: '#1f9e8f', file: 'data/toilets.json', x: '교환대 위치' },
  night:  { label: '야간·휴일 소아진료', hex: '#4257b2', file: 'data/night.json', x: '진료' },
  peds:   { label: '소아과',          hex: '#e08a1e', file: 'data/peds.json',    x: '종류' },
  obgy:   { label: '산부인과',        hex: '#9b59b6', file: 'data/obgy.json',    x: '종류' },
  er:     { label: '응급실',          hex: '#d93025', file: 'data/er.json',      x: '구분' },
  pharm:  { label: '야간·휴일 약국',  hex: '#2f9e44', file: 'data/pharm.json',   x: '여는 때' },
  play:   { label: '어린이 놀이시설', hex: '#0b8fd1', file: 'data/play.json',    x: '구분' },
  moon:   { label: '달빛어린이병원',  hex: '#f2a900', file: '',                  x: '진료' },          // 야간 소아진료 중 달빛어린이병원만
  kids:   { label: '키즈카페',        hex: '#ff7eb6', kakao: ['키즈카페'],         x: '분류' },          // 카카오 장소 검색
  lib:    { label: '어린이도서관·문화센터', hex: '#6c8e2f', kakao: ['어린이도서관', '문화센터'], x: '분류' },
  elev:   { label: '역 엘리베이터',   hex: '#5b6170', file: 'data/elevator.json', x: '위치' },         // OpenStreetMap
  price:  { label: '💉 독감·백일해 가격', hex: '#0f9d8a', file: 'data/vaxprice.json', x: '종별' },   // 심평원 비급여진료비 (출처 표시)
  place:  { label: '검색한 장소',     hex: '#555b66', hidden: true,              x: '분류' }
};
for (const c of Object.values(CATS)) c.color = c.hex;
const on = { nurse: true, diaper: true, night: false, peds: false, obgy: false, er: false, pharm: false, play: false, moon: false, kids: false, lib: false, elev: false, price: false, place: false }; // 처음엔 수유실·기저귀 교환대만 켜요
const rows = { nurse: [], diaper: [], night: [], peds: [], obgy: [], er: [], pharm: [], play: [], moon: [], kids: [], lib: [], elev: [], price: [], place: [] };

/* ---------- 지금 문 연 곳 ----------
   시간 글자를 읽어서 지금 열려 있는지 판단해요. 알 수 없으면 null */
const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
function openNow(h, now = new Date()) {
  if (!h) return null;
  if (/24\s*시간|상시|연중무휴\s*24/.test(h)) return true;
  const mins = now.getHours() * 60 + now.getMinutes();
  const inRange = (a, b) => { const s = a[0] * 60 + a[1], e = b[0] * 60 + b[1]; return e > s ? mins >= s && mins < e : (mins >= s || mins < e); };
  const tm = t => t.split(':').map(Number);
  // 요일별 형식: "월 09:00~18:00 · 화 …"
  const parts = [...h.matchAll(/(월|화|수|목|금|토|일|공휴일)\s*(\d{1,2}:\d{2})\s*[~\-]\s*(\d{1,2}:\d{2})/g)];
  if (parts.length) {
    const today = DAYS[now.getDay()];
    const p = parts.find(m => m[1] === today);
    if (!p) return false;                                   // 그 요일 시간이 없으면 쉬는 날
    return inRange(tm(p[2]), tm(p[3]));
  }
  const r = h.match(/(\d{1,2}:\d{2})\s*[~\-]\s*(\d{1,2}:\d{2})/);
  if (r) return inRange(tm(r[1]), tm(r[2]));
  return null;
}
let onlyOpen = false, onlyFav = false;

/* ---------- 즐겨찾기 (이 휴대폰에만 저장) ---------- */
const favKey = p => `${p.c}|${p.n}|${p.a}`;
let favs = new Set();
try { favs = new Set(JSON.parse(localStorage.getItem('babymap.fav') || '[]')); } catch (e) {}
const saveFavs = () => { try { localStorage.setItem('babymap.fav', JSON.stringify([...favs])); } catch (e) {} };
const PAGE = 10; let listPage = 1, lastBaseKey = '';
let geoMsg = '', ref = null, picking = false, map = null, clusterer = null, refMarker = null, pop = null, geocoder = null, points = [];
const geoCache = new Map(); let geoBusy = false;
const $ = id => document.getElementById(id);
const say = t => { const el = $('status'); if (el) el.textContent = t; };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dist = (a, b) => { const R = 6371, r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lng - a.lng) * r; const s = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(s)); };
const fmt = k => k < 1 ? Math.round(k * 1000) + 'm' : k.toFixed(1) + 'km';

/* ---------- 광고 ----------
   - 모바일: "가까운 곳" 목록과 페이지 번호 바로 아래에 광고 한 칸 (지도·검색·버튼과 떨어진 자리)
   - 컴퓨터: 화면 아래 광고 영역
   - 광고가 실제로 채워졌을 때만 보이고, 비어 있으면 자리도 차지하지 않아요.
   - 페이지를 넘겨도 광고를 새로 부르지 않아요 (애드센스 정책: 자동 새로고침 금지)
   - 승인 후 config.js에 ADSENSE_SLOT(광고 단위 번호)을 넣으면 그 광고 단위로 표시돼요. */
const AD_IN_LIST = matchMedia('(max-width: 700px)').matches;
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
  let box;
  if (AD_IN_LIST) {
    $('adbar').remove();
    box = document.createElement('div'); box.className = 'list-ad empty'; box.setAttribute('aria-label', '광고');
    box.innerHTML = '<span class="list-ad-tag">광고</span>'; box.appendChild(ins);
    $('pager').after(box);
  } else { box = $('adbar'); box.appendChild(ins); }
  try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (e) {}
  const ph = box.querySelector('.ph');
  const watch = () => { const st = ins.getAttribute('data-ad-status'); box.classList.toggle('empty', st !== 'filled'); if (st === 'filled') { if (ph) ph.remove(); } else if (ph) { ph.textContent = st === 'unfilled' ? '광고 영역 (아직 표시할 광고가 없어요 · 애드센스 승인 후 채워져요)' : '광고 영역 (애드센스 연결됨 · 승인 후 광고가 표시돼요)'; } };
  watch(); new MutationObserver(watch).observe(ins, { attributes: true, attributeFilter: ['data-ad-status'] });
}

/* ---------- 데이터 ---------- */
async function loadData() {
  for (const [k, c] of Object.entries(CATS)) {
    if (!c.file) continue;
    try {
      const r = await fetch(c.file, { cache: 'no-cache' });
      if (!r.ok) continue;
      const arr = await r.json();
      rows[k] = (Array.isArray(arr) ? arr : Array.isArray(arr?.items) ? arr.items : []).filter(o => o && o.n).map(o => ({
        ...(o.flu || o.tdap ? { flu: o.flu || null, tdap: o.tdap || null, d: String(o.d || '') } : {}),
        n: String(o.n), a: String(o.a || ''), h: String(o.h || ''), p: String(o.p || ''), x: String(o.x || ''), q: String(o.q || ''), area: String(o.area || ''),
        lat: Number.isFinite(+o.lat) && o.lat !== null && o.lat !== '' ? +o.lat : null,
        lng: Number.isFinite(+o.lng) && o.lng !== null && o.lng !== '' ? +o.lng : null, s: String(o.s || '')
      }));
    } catch (e) { /* 파일이 없으면 건너뜀 */ }
  }
  if (rows.nurse.some(r => r.s === 'sy')) { const cr = document.querySelector('.credit'); if (cr && !cr.textContent.includes('수유정보')) cr.textContent = cr.textContent.replace('공공데이터포털(', '공공데이터포털·수유정보 알리미(보건복지부·인구보건복지협회), ').replace('(행정안전부', '(행정안전부'); }
  try {
    const st = await (await fetch('data/status.json', { cache: 'no-cache' })).json();
    const s = String(st.lastSync || '');
    $('syncText').textContent = s.length >= 12 ? `공공데이터 ${s.slice(0, 4)}.${s.slice(4, 6)}.${s.slice(6, 8)} ${s.slice(8, 10)}:${s.slice(10, 12)} 기준` : '';
  } catch (e) { $('syncText').textContent = ''; }
  // 데이터가 아직 없는 분류는 버튼에 '준비 중' 표시
  rows.moon = rows.night.filter(r => /달빛/.test(r.x)).map(r => ({ ...r }));
  for (const k of Object.keys(CATS)) CATS[k].empty = !CATS[k].kakao && !rows[k].length;
  render(); fitAll(); geoNearby(); geoKeywords();
}

/* ---------- 지도 그리기 ---------- */
const pinImg = {};
function img(cat) {
  if (pinImg[cat]) return pinImg[cat];
  const c = cat === 'me' ? '#f2a900' : CATS[cat].hex, r = cat === 'me' ? 11 : 8, s = r * 2 + 6;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}"><circle cx="${s / 2}" cy="${s / 2}" r="${r}" fill="${c}" stroke="#fff" stroke-width="3"/></svg>`;
  return pinImg[cat] = new kakao.maps.MarkerImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), new kakao.maps.Size(s, s), { offset: new kakao.maps.Point(s / 2, s / 2) });
}
/* ----- 접종 가격: 동네 최저가 (지금 지도 기준점 5km 안, 가격 있는 병원 중 가장 싼 곳) ----- */
const wonRange = r => r[0] === r[1] ? `${r[0].toLocaleString()}원` : `${r[0].toLocaleString()}~${r[1].toLocaleString()}원`;
let lowCache = { key: '', flu: Infinity, tdap: Infinity };
function lowest() {
  const b = ref || (map ? center() : null); if (!b) return lowCache;
  const key = b.lat.toFixed(3) + ',' + b.lng.toFixed(3) + ':' + rows.price.length;
  if (key === lowCache.key) return lowCache;
  const near = rows.price.filter(r => r.lat && dist(b, r) <= 5);
  lowCache = { key, flu: Math.min(...near.filter(r => r.flu).map(r => r.flu[0]), Infinity), tdap: Math.min(...near.filter(r => r.tdap).map(r => r.tdap[0]), Infinity) };
  return lowCache;
}
const isLow = (p, k) => p[k] && Number.isFinite(lowest()[k]) && p[k][0] === lowest()[k];
function popupHtml(p) {
  const c = CATS[p.c], st = openNow(p.h), fav = favs.has(favKey(p));
  return `<div class="pop"><button class="x" aria-label="닫기">×</button><span class="tag" style="background:${c.hex}">${esc(c.label)}</span>` +
    (st === true ? '<span class="tag open">지금 열려 있어요</span>' : st === false ? '<span class="tag closed">지금은 닫혀 있어요</span>' : '') +
    `<b>${esc(p.n)}</b>` +
    (p.a ? `<div>${esc(p.a)}</div>` : '') + (p.x ? `<div>${esc(c.x)}: ${esc(p.x)}</div>` : '') +
    (p.h ? `<div>시간: ${esc(p.h)}</div>` : '') + (p.p ? `<div>전화: <a class="tel" href="tel:${esc(p.p.replace(/[^0-9+]/g, ''))}">${esc(p.p)}</a></div>` : '') +
    (ref ? `<div>기준점에서 ${fmt(dist(ref, p))}</div>` : '') +
    (p.flu || p.tdap ? `<div class="price">${p.flu ? `<div>독감(인플루엔자) <b>${wonRange(p.flu)}</b>${isLow(p, 'flu') ? ' <i class="low">동네 최저가</i>' : ''}</div>` : ''}${p.tdap ? `<div>백일해(Tdap) <b>${wonRange(p.tdap)}</b>${isLow(p, 'tdap') ? ' <i class="low">동네 최저가</i>' : ''}</div>` : ''}` +
      `<small>${p.d ? `${p.d.slice(0, 4)}.${p.d.slice(4, 6)}.${p.d.slice(6, 8)} 병원이 신고한 가격이라 지금과 다를 수 있어요. 방문 전 전화로 확인해 주세요. ` : ''}아기 백일해(DTaP)·어린이 독감은 국가예방접종이라 무료예요.<br>출처: 건강보험심사평가원 비급여진료비정보</small></div>` : '') +
    `<div class="links"><a class="go" href="https://map.kakao.com/link/to/${encodeURIComponent(p.n)},${p.lat},${p.lng}" target="_blank" rel="noopener">🧭 길찾기</a>` +
    `<a href="https://map.naver.com/p/search/${encodeURIComponent(p.a || p.n)}" target="_blank" rel="noopener">네이버지도</a>` +
    (['peds', 'night', 'moon'].includes(p.c) ? `<a href="https://nip.kdca.go.kr/irhp/index.jsp" target="_blank" rel="noopener">💉 예방접종 병원 확인</a>` : '') + `</div>` +
    `<div class="fb" data-fb="${esc(fbId(p))}" aria-label="다녀온 분들의 한마디">${fbKinds(p).map(([k, l]) => `<button type="button" class="fbb" data-k="${k}">${l} <b>·</b></button>`).join('')}</div>` +
    `<div class="acts"><button type="button" class="act fav" aria-pressed="${fav}">${fav ? '★ 저장됨' : '☆ 저장'}</button>` +
    `<button type="button" class="act share">공유</button>` +
    (CFG.REPORT_EMAIL ? `<button type="button" class="act report">정보가 달라요</button>` : '') + `</div></div>`;
}
function bindPop(root, p) {
  bindFb(root, p);
  root.querySelector('.fav').onclick = e => {
    const k = favKey(p); favs.has(k) ? favs.delete(k) : favs.add(k); saveFavs();
    const on2 = favs.has(k); e.currentTarget.setAttribute('aria-pressed', on2); e.currentTarget.textContent = on2 ? '★ 저장됨' : '☆ 저장';
    renderChips(); renderList();
  };
  root.querySelector('.share').onclick = async () => {
    const url = `https://map.kakao.com/link/map/${encodeURIComponent(p.n)},${p.lat},${p.lng}`;
    const text = `[아기랑 지도] ${CATS[p.c].label} · ${p.n}\n${p.a || ''}${p.p ? '\n전화 ' + p.p : ''}`;
    try { if (navigator.share) { await navigator.share({ title: p.n, text, url }); return; } } catch (e) { if (e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text + '\n' + url); $('status').textContent = '장소 정보를 복사했어요. 카톡에 붙여넣기 하세요.'; } catch (e) { prompt('아래 내용을 복사하세요', text + '\n' + url); }
  };
  const rp = root.querySelector('.report');
  if (rp) rp.onclick = () => {
    const body = `장소: ${p.n}\n분류: ${CATS[p.c].label}\n주소: ${p.a}\n\n무엇이 다른가요? (예: 없어졌어요, 시간이 달라요, 위치가 달라요)\n\n`;
    location.href = `mailto:${CFG.REPORT_EMAIL}?subject=${encodeURIComponent('[아기랑 지도] 정보 수정 요청 - ' + p.n)}&body=${encodeURIComponent(body)}`;
  };
}
const mq = matchMedia('(max-width:700px)');
function closePop(fromBack) {
  pop && pop.setMap(null); const sh = $('sheet'); const was = !sh.hidden; sh.hidden = true; sh.innerHTML = '';
  if (was && !fromBack && history.state && history.state.sheet) history.back(); // 열 때 넣은 기록을 정리
}
// 휴대폰 뒤로가기: 정보 창·기준점 찍기를 먼저 닫아요
addEventListener('popstate', () => {
  if (!$('sheet').hidden) closePop(true);
  if (picking) { picking = false; stopPickUI(); $('status').textContent = ''; }
});
function openPop(p) {
  const el = document.createElement('div'); el.innerHTML = popupHtml(p);
  el.querySelector('.x').onclick = () => closePop(); bindPop(el, p);
  const ll = new kakao.maps.LatLng(p.lat, p.lng);
  if (mq.matches) {
    // 휴대폰: 지도 위 말풍선 대신 아래에서 올라오는 정보 창으로 보여 줘요
    pop.setMap(null);
    const sh = $('sheet'); if (sh.hidden && !(history.state && history.state.sheet)) history.pushState({ sheet: 1 }, '');
    sh.innerHTML = ''; sh.appendChild(el.firstChild); sh.hidden = false; sh.scrollTop = 0;
    requestAnimationFrame(() => {
      // 정보 창에 가리지 않도록, 지도에서 보이는 부분의 가운데로 옮겨요
      const mapH = $('map').clientHeight, cover = Math.max(0, sh.getBoundingClientRect().top < $('map').getBoundingClientRect().bottom ? $('map').getBoundingClientRect().bottom - sh.getBoundingClientRect().top : 0);
      map.setCenter(ll); if (cover > 0) map.panBy(0, Math.min(cover, mapH * .6) / 2);
    });
    return;
  }
  pop.setContent(el.firstChild); pop.setPosition(ll); pop.setMap(map);
  requestAnimationFrame(() => {
    // 말풍선이 지도 밖으로 잘리면 보이는 곳까지 지도를 옮겨요
    const c = pop.getContent(); if (!c || !c.getBoundingClientRect) return;
    const r = c.getBoundingClientRect(), m = $('map').getBoundingClientRect(), pad = 12;
    let dx = 0, dy = 0;
    if (r.top < m.top + pad) dy = r.top - m.top - pad;
    if (r.left < m.left + pad) dx = r.left - m.left - pad; else if (r.right > m.right - 60) dx = r.right - m.right + 60;
    if (dx || dy) map.panBy(dx, dy);
  });
}
function render() {
  const q = '';
  points = [];
  for (const k of Object.keys(CATS)) {
    if (!on[k]) continue;
    for (const r of rows[k]) {
      if (r.lat == null || r.dup) continue;
      if (onlyOpen && openNow(r.h) !== true) continue;
      if (onlyFav && !favs.has(favKey({ ...r, c: k }))) continue;
      if (k === 'nurse' && nurseF.size && ![...nurseF].every(f => NURSE_F[f].re.test(r.x + ' ' + r.n))) continue;
      if (q && !(r.n.includes(q) || r.a.includes(q))) continue;
      points.push({ ...r, c: k });
    }
  }
  if (clusterer) {
    clusterer.clear();
    clusterer.addMarkers(points.map(p => {
      const m = new kakao.maps.Marker({ position: new kakao.maps.LatLng(p.lat, p.lng), image: img(p.c), title: p.n });
      kakao.maps.event.addListener(m, 'click', () => { if (picking) finishPick(p.lat, p.lng); else openPop(p); }); return m;
    }));
  }
  renderChips(); renderList();
}
function center() { if (!map) return { lat: CFG.START?.lat ?? 37.5665, lng: CFG.START?.lng ?? 126.978 }; const c = map.getCenter(); return { lat: c.getLat(), lng: c.getLng() }; }
function renderChips() {
  $('chips').innerHTML =
    `<button class="chip tog" data-t="open" aria-pressed="${onlyOpen}">🕐 지금 문 연 곳</button>` +
    `<button class="chip tog" data-t="fav" aria-pressed="${onlyFav}">★ 즐겨찾기 <b>${favs.size}</b></button>` +
    Object.entries(CATS).filter(([k, c]) => !c.empty && !c.hidden).map(([k, c]) => // 데이터가 아직 없는 분류(준비 중)는 숨겨요
    `<button class="chip" data-k="${k}" aria-pressed="${on[k]}"><span class="dot" style="background:${c.color}"></span>${esc(c.label)} <b>${c.kakao ? (on[k] ? rows[k].length.toLocaleString() : '주변') : rows[k].length.toLocaleString()}</b></button>`).join('') +
    // 수유실 세부 조건 (수유실을 켰을 때만)
    (on.nurse ? `<span class="subchips" role="group" aria-label="수유실 조건">` + Object.entries(NURSE_F).map(([k, f]) => `<button class="chip sub" data-nf="${k}" aria-pressed="${nurseF.has(k)}">${f.l}</button>`).join('') + `</span>` : '');
}
function renderList() {
  const base = ref || center();
  $('listTitle').textContent = ref ? (ref.kind === 'me' ? '내 위치에서 가까운 곳' : '기준점에서 가까운 곳') : '지도 가운데에서 가까운 곳';
  const near = points.map(p => ({ p, d: dist(base, p) })).sort((a, b) => a.d - b.d).slice(0, 100);
  const baseKey = base.lat.toFixed(4) + ',' + base.lng.toFixed(4) + ':' + near.length;
  if (baseKey !== lastBaseKey) { listPage = 1; lastBaseKey = baseKey; }
  const pages = Math.max(1, Math.ceil(near.length / PAGE));
  listPage = Math.min(listPage, pages);
  const shown = near.slice((listPage - 1) * PAGE, listPage * PAGE);
  if (!near.length) { $('list').innerHTML = `<li class="help" style="padding:8px">${geoBusy ? '이 동네 위치를 찾는 중이에요…' : '이 근처에 표시할 곳이 없어요. 지도를 옮기거나 확대해 보세요.'}</li>`; $('pager').innerHTML = ''; return; }
  $('list').innerHTML = shown.map(({ p, d }, i) => `<li><button data-i="${i}" title="${esc(p.n + (p.a ? ' · ' + p.a : ''))}"><span class="dot" style="background:${CATS[p.c].color}"></span><span class="nm">${favs.has(favKey(p)) ? '★ ' : ''}${esc(p.n)}${openNow(p.h) === true ? ' <i class="open">영업 중</i>' : ''}</span><span class="km">${fmt(d)}</span><span class="ad">${p.flu || p.tdap ? `<b class="pr">${[p.flu && `독감 ${p.flu[0].toLocaleString()}원`, p.tdap && `백일해 ${p.tdap[0].toLocaleString()}원`].filter(Boolean).join(' · ')}</b>${isLow(p, 'flu') || isLow(p, 'tdap') ? ' <i class="low">동네 최저가</i>' : ''} · ` : ''}${esc(CATS[p.c].label)} · ${esc(p.a)}</span></button></li>`).join('') + (on.price ? `<li class="help src">접종 가격 출처: 건강보험심사평가원 비급여진료비정보 (공공누리 제1유형)</li>` : '');
  $('list').onclick = e => { const b = e.target.closest('button'); if (!b || !map) return; const p = shown[+b.dataset.i].p; map.setLevel(3); map.setCenter(new kakao.maps.LatLng(p.lat, p.lng)); openPop(p); };
  // 페이지 버튼 (10개씩)
  if (pages <= 1) { $('pager').innerHTML = ''; return; }
  const from = Math.max(1, Math.min(listPage - 2, pages - 4)), to = Math.min(pages, from + 4);
  let html = `<button data-p="${listPage - 1}" ${listPage === 1 ? 'disabled' : ''} aria-label="이전 페이지">‹</button>`;
  for (let n = from; n <= to; n++) html += `<button data-p="${n}" ${n === listPage ? 'aria-current="page"' : ''}>${n}</button>`;
  html += `<button data-p="${listPage + 1}" ${listPage === pages ? 'disabled' : ''} aria-label="다음 페이지">›</button><span class="pcount">${near.length}곳</span>`;
  $('pager').innerHTML = html;
}
function fitAll() {
  if (!map || ref) return;
  const all = Object.values(rows).flat().filter(r => r.lat != null);
  if (!all.length || all.length > 3000) return; // 전국 데이터면 처음 위치 그대로
  const b = new kakao.maps.LatLngBounds(); for (const r of all) b.extend(new kakao.maps.LatLng(r.lat, r.lng)); map.setBounds(b);
}
let meOverlay = null;
function setRef(lat, lng, label, kind) {
  ref = { lat, lng, kind: kind || 'pick' };
  if (map) {
    const ll = new kakao.maps.LatLng(lat, lng);
    if (refMarker) refMarker.setMap(null);
    if (meOverlay) meOverlay.setMap(null);
    const el = document.createElement('div');
    el.className = ref.kind === 'me' ? 'me-dot' : 'ref-pin';
    el.innerHTML = ref.kind === 'me' ? '<span class="pulse"></span><span class="core"></span><span class="lbl">내 위치</span>' : `<span class="lbl">${esc(label || '기준점')}</span>`;
    meOverlay = new kakao.maps.CustomOverlay({ position: ll, content: el, yAnchor: ref.kind === 'me' ? 0.5 : 1, zIndex: 15 });
    meOverlay.setMap(map);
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
      geoBusy = true; if (!picking) $('status').textContent = geoMsg = `${gu} 주변 위치를 찾는 중… (${todo.length}곳)`;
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
          if (done === todo.length) { geoBusy = false; if ($('status').textContent === geoMsg) $('status').textContent = ''; render(); } else next();
        });
      };
      for (let k = 0; k < 4; k++) next();
    });
  }, 600);
}

/* 주소 대신 장소 이름만 있는 곳(지하철역·휴게소 수유실): 카카오 장소 검색으로 위치를 찾음 (저장하지 않음)
   - 서울 지하철역은 지도가 서울 근처를 보고 있을 때만, 휴게소는 지도를 볼 때 한 번 */
let kwBusy = false;
function inSeoul(c) { return c.lat > 37.40 && c.lat < 37.72 && c.lng > 126.76 && c.lng < 127.20; }
function geoKeywords() {
  if (!map || kwBusy || !window.kakao || !kakao.maps.services) return;
  const c = center(), lv = map.getLevel();
  const todo = [...new Set(Object.values(rows).flat()
    .filter(x => x.lat == null && x.q && !geoCache.has('kw:' + x.q) && ((x.area === 'seoul' && inSeoul(c) && lv <= 8) || (x.area === 'all' && lv <= 9)))
    .map(x => x.q))];
  if (!todo.length) return;
  kwBusy = true;
  const places = new kakao.maps.services.Places(), S = kakao.maps.services.Status;
  let i = 0, done = 0;
  const next = () => {
    if (i >= todo.length) return;
    const q = todo[i++];
    places.keywordSearch(q, (res, st) => {
      let g = null;
      if (st === S.OK && res.length) { const best = res.find(r => r.category_group_code === 'SW8') || res[0]; g = { lat: +best.y, lng: +best.x }; }
      geoCache.set('kw:' + q, g);
      if (g) for (const x of Object.values(rows).flat()) if (x.q === q && x.lat == null) {
        x.lat = g.lat; x.lng = g.lng;
        // 좌표가 있는 수유실(수유정보 알리미)과 60m 안에서 겹치면 하나만 보여요
        if (rows.nurse.includes(x) && rows.nurse.some(o => o !== x && o.s === 'sy' && o.lat != null && dist(o, x) < 0.06)) x.dup = true;
      }
      done++;
      if (done % 30 === 0) render();
      if (done === todo.length) { kwBusy = false; render(); } else next();
    });
  };
  for (let k = 0; k < 4; k++) next();
}

/* ---------- 이벤트 ---------- */
$('pager').addEventListener('click', e => { const b = e.target.closest('button[data-p]'); if (!b || b.disabled) return; listPage = +b.dataset.p; renderList(); $('list').scrollIntoView({ block: 'nearest' }); });
$('chips').addEventListener('click', e => {
  const b = e.target.closest('.chip'); if (!b) return;
  if (b.dataset.t === 'open') { onlyOpen = !onlyOpen; $('status').textContent = onlyOpen ? '운영시간 정보가 있고 지금 열려 있는 곳만 보여요. (병원·소아과 등 시간 정보가 없는 곳은 빠져요)' : ''; }
  else if (b.dataset.t === 'fav') { onlyFav = !onlyFav; if (onlyFav && !favs.size) $('status').textContent = '아직 즐겨찾기가 없어요. 장소 정보 창에서 ☆ 저장을 눌러 주세요.'; }
  else if (b.dataset.nf) { nurseF.has(b.dataset.nf) ? nurseF.delete(b.dataset.nf) : nurseF.add(b.dataset.nf); if (nurseF.size) say('수유실 설명에 그 조건이 적혀 있는 곳만 보여요. (정보가 없는 곳은 빠질 수 있어요)'); }
  else { on[b.dataset.k] = !on[b.dataset.k]; if (CATS[b.dataset.k]?.kakao && on[b.dataset.k]) kakaoCats(true); }
  render();
});

/* ---------- 수유실 세부 조건 (설명 글에 적힌 내용으로 걸러요) ---------- */
const NURSE_F = {
  dad:    { l: '👨 아빠도 이용', re: /남성|아빠|부모\s*공용|가족\s*(모두|공용)|남녀/ },
  diaper: { l: '🧷 기저귀교환대', re: /기저귀/ },
  solo:   { l: '🚪 단독 사용', re: /단독|1인|독립/ },
  water:  { l: '💧 온수·정수기', re: /온수|정수기|분유\s*물/ },
  micro:  { l: '🔥 전자레인지', re: /전자레인지|젖병\s*소독/ }
};
const nurseF = new Set();

/* ---------- 카카오 장소 검색으로 채우는 분류 (키즈카페, 어린이도서관·문화센터) ----------
   지도를 옮길 때마다 보이는 범위 안을 다시 찾아요 (같은 범위는 다시 찾지 않아요). */
let kcKey = '', kcBusy = false;
function kakaoCats(force) {
  if (!map || !kakao.maps.services) return;
  const want = Object.entries(CATS).filter(([k, c]) => c.kakao && on[k]); if (!want.length) return;
  if (map.getLevel() > 7) { say('키즈카페·도서관은 지도를 조금 더 확대하면 찾아요.'); return; }
  const b = map.getBounds(), key = want.map(w => w[0]).join(',') + '@' + b.toString();
  if (!force && key === kcKey) return; kcKey = key;
  if (kcBusy) return; kcBusy = true;
  const ps = new kakao.maps.services.Places(), jobs = [];
  for (const [k, c] of want) for (const kw of c.kakao) jobs.push(new Promise(res => {
    const got = []; let page = 1;
    const run = () => ps.keywordSearch(kw, (data, st, pg) => {
      if (st === kakao.maps.services.Status.OK) got.push(...data);
      if (st === kakao.maps.services.Status.OK && pg.hasNextPage && page < 3) { page++; pg.nextPage(); } else res([k, got]);
    }, { bounds: b, size: 15 });
    run();
  }));
  Promise.all(jobs).then(list => {
    for (const [k, got] of list) {
      const seen = new Map(rows[k].map(r => [r.kid, r]));
      for (const d of got) if (!seen.has(d.id)) seen.set(d.id, { n: d.place_name, a: d.road_address_name || d.address_name, p: d.phone || '', h: '', x: (d.category_name || '').split(' > ').slice(-1)[0], q: '', area: '', lat: +d.y, lng: +d.x, s: 'kakao', kid: d.id });
      rows[k] = [...seen.values()].slice(-400);   // 너무 많아지지 않게 최근 것만
    }
    kcBusy = false; render();
  }).catch(() => { kcBusy = false; });
}

/* ---------- 다녀온 분들의 한마디 (버튼 한 번, 글 없이 숫자만) ----------
   Firestore placefb/{장소} 문서의 숫자를 1씩만 올려요. 같은 폰에서는 장소마다 한 번만 눌러요. */
const FB_FS = 'https://firestore.googleapis.com/v1/projects/woodybori/databases/(default)/documents';
const FB_KEY = 'AIzaSyAI4HX1D63hQSQMol5-CIG455UMY-YUn_0';
function hashStr(t) { let h = 2166136261 >>> 0; for (const ch of t) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h.toString(36); }
function fbId(p) { return p.kid ? `k-${String(p.kid).replace(/[^0-9a-z]/gi, '').toLowerCase()}` : `${p.c}-${hashStr(p.n + '|' + p.a)}`; }
function fbKinds(p) {
  if (p.c === 'place') return [['chair', '🪑 아기 의자 있어요'], ['nokids', '🚫 노키즈존'], ['good', '👍 아기랑 가기 좋아요']];
  if (['nurse', 'diaper'].includes(p.c)) return [['clean', '✨ 깨끗해요'], ['busy', '👥 붐벼요'], ['wrong', '⚠️ 없어졌어요·달라요']];
  return [['good', '👍 좋아요'], ['busy', '👥 붐벼요'], ['wrong', '⚠️ 정보가 달라요']];
}
const fbVoted = () => { try { return JSON.parse(localStorage.getItem('babymap.fb') || '{}'); } catch (e) { return {}; } };
async function bindFb(root, p) {
  const box = root.querySelector('.fb'); if (!box) return;
  const id = box.dataset.fb, voted = fbVoted();
  const paint = f => box.querySelectorAll('.fbb').forEach(b => {
    const k = b.dataset.k, n = +(f?.[k]?.integerValue || 0);
    b.querySelector('b').textContent = n ? n.toLocaleString() : '';
    b.setAttribute('aria-pressed', String(!!voted[id + ':' + k]));
  });
  paint(null);
  try { const r = await fetch(`${FB_FS}/placefb/${id}?key=${FB_KEY}`); if (r.ok) paint((await r.json()).fields); } catch (e) {}
  box.onclick = async e => {
    const b = e.target.closest('.fbb'); if (!b) return; const k = b.dataset.k;
    if (voted[id + ':' + k]) { say('이미 눌렀어요. 고마워요!'); return; }
    try {
      const r = await fetch(`${FB_FS}:commit?key=${FB_KEY}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ writes: [{ transform: { document: `projects/woodybori/databases/(default)/documents/placefb/${id}`,
          fieldTransforms: [{ fieldPath: k, increment: { integerValue: '1' } }, { fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }] } }] }) });
      if (!r.ok) throw new Error(r.status);
      const n = +((await r.json()).writeResults?.[0]?.transformResults?.[0]?.integerValue || 0);
      voted[id + ':' + k] = 1; try { localStorage.setItem('babymap.fb', JSON.stringify(voted)); } catch (e2) {}
      b.querySelector('b').textContent = n.toLocaleString(); b.setAttribute('aria-pressed', 'true');
      say('알려 주셔서 고마워요! 다른 부모님께 큰 도움이 돼요.');
    } catch (e2) { say('지금은 저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.'); }
  };
}

$('wx').addEventListener('click', () => {
  const el = $('wx'); say(el.title);
  if (el.dataset.indoor && !on.kids) { on.kids = true; if (on.play) on.play = false; kakaoCats(true); render(); say(el.title + ' · 실내에서 놀 수 있는 키즈카페를 켰어요.'); }
});
/* ---------- 오늘 날씨·미세먼지 (Open-Meteo, 키 없이 무료) ----------
   지도 가운데(또는 내 위치) 기준. 30분마다, 3km 이상 옮겼을 때만 다시 받아요.
   미세먼지 등급은 우리나라 기준: PM10 30/80/150, PM2.5 15/35/75 */
let wxAt = 0, wxPos = null;
const WX = { 0: '☀️', 1: '🌤️', 2: '⛅', 3: '☁️', 45: '🌫️', 48: '🌫️', 51: '🌦️', 53: '🌦️', 55: '🌦️', 61: '🌧️', 63: '🌧️', 65: '🌧️', 71: '🌨️', 73: '🌨️', 75: '🌨️', 80: '🌦️', 81: '🌧️', 82: '⛈️', 95: '⛈️' };
const pmGrade = (v, lim) => v == null ? -1 : v <= lim[0] ? 0 : v <= lim[1] ? 1 : v <= lim[2] ? 2 : 3;
const GRADE = ['좋음', '보통', '나쁨', '매우 나쁨'];
async function weather() {
  const c = ref || center();
  if (wxPos && Date.now() - wxAt < 30 * 60e3 && dist(wxPos, c) < 3) return;
  wxAt = Date.now(); wxPos = c;
  try {
    const q = `latitude=${c.lat.toFixed(3)}&longitude=${c.lng.toFixed(3)}&timezone=Asia%2FSeoul`;
    const [w, a] = await Promise.all([
      fetch(`https://api.open-meteo.com/v1/forecast?${q}&current=temperature_2m,precipitation,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=1`).then(r => r.json()),
      fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${q}&current=pm10,pm2_5`).then(r => r.json())
    ]);
    const t = Math.round(w.current?.temperature_2m), code = w.current?.weather_code, rain = w.daily?.precipitation_probability_max?.[0];
    const g = Math.max(pmGrade(a.current?.pm10, [30, 80, 150]), pmGrade(a.current?.pm2_5, [15, 35, 75]));
    const indoor = g >= 2 || (w.current?.precipitation > 0) || rain >= 60 || t <= -5 || t >= 33;
    const el = $('wx'); if (!el) return;
    el.innerHTML = `${WX[code] || '🌡️'} ${Number.isFinite(t) ? t + '°' : ''} · 미세먼지 <b class="g${g}">${GRADE[g] || '-'}</b>${indoor ? ' · <u>실내 놀이 추천</u>' : ''}`;
    el.title = `최고 ${Math.round(w.daily?.temperature_2m_max?.[0])}° / 최저 ${Math.round(w.daily?.temperature_2m_min?.[0])}° · 비 올 확률 ${rain ?? '-'}% · PM10 ${Math.round(a.current?.pm10)} · PM2.5 ${Math.round(a.current?.pm2_5)}㎍/㎥ (Open-Meteo, 참고용)`;
    el.dataset.indoor = indoor ? '1' : ''; el.hidden = false;
  } catch (e) { /* 날씨를 못 받아도 지도는 그대로 */ }
}
/* ---------- 주소·장소 검색 + 자동완성 ----------
   입력하면 아래에 추천 목록이 나와요 (지도에 있는 시설 + 카카오 장소/주소).
   ↑↓로 고르고 Tab·Enter·클릭으로 선택하면 그 위치로 이동해요. Esc로 닫기. */
let sugg = [], active = -1, sugT = null, sugSeq = 0;
const box = $('places'), qEl = $('q');
function closeSugg() { box.hidden = true; box.innerHTML = ''; sugg = []; active = -1; qEl.setAttribute('aria-expanded', 'false'); qEl.removeAttribute('aria-activedescendant'); }
function drawSugg(hint) {
  if (tap) return;
  if (!sugg.length) { if (hint) { box.innerHTML = `<li class="hint">${esc(hint)}</li>`; box.hidden = false; } else closeSugg(); return; }
  box.innerHTML = sugg.map((p, i) => {
    const tag = p.c ? `<span class="kind" style="background:${CATS[p.c].hex}">${esc(CATS[p.c].label)}</span>` : '';
    return `<li><button type="button" class="opt" id="opt${i}" role="option" aria-selected="${i === active}" data-i="${i}" title="${esc(p.name + (p.addr ? ' · ' + p.addr : ''))}"><b>${tag}${esc(p.name)}</b><small>${esc(p.addr || '')}</small></button></li>`;
  }).join('') + (mq.matches ? '' : '<li class="hint">↑↓ 이동 · Tab/Enter 선택 · Esc 닫기</li>');
  box.hidden = false; qEl.setAttribute('aria-expanded', 'true');
  if (active >= 0) { qEl.setAttribute('aria-activedescendant', 'opt' + active); $('opt' + active)?.scrollIntoView({ block: 'nearest' }); }
}
function pickSugg(i) {
  const p = sugg[i]; if (!p) return;
  clearTimeout(sugT); sugSeq++; // 늦게 도착한 추천 결과가 덮어쓰지 않게
  // 한글 입력 조합을 먼저 끝내고(키보드 내리기) 값을 바꿔요. 조합 중이면 고른 값이 덮어써질 수 있어요.
  if (mq.matches || document.activeElement === qEl && qEl.matches(':focus') && navigator.maxTouchPoints) qEl.blur();
  qEl.value = p.name; closeSugg();
  setTimeout(() => { if (qEl.value !== p.name) qEl.value = p.name; }, 60);
  if (p.c) { if (map) { map.setLevel(3); map.setCenter(new kakao.maps.LatLng(p.lat, p.lng)); } setRef(p.lat, p.lng, p.name); openPop({ ...p.row, c: p.c }); }
  else goTo(p);
}
function goTo(p) {
  if (map && map.getLevel() > 4) map.setLevel(4); setRef(p.lat, p.lng, p.name); $('status').textContent = `'${p.name}' 주변이에요. 가까운 곳을 아래에서 확인하세요.`;
  // 식당·카페 같은 장소면 정보 창을 열어서 '아기 의자 있어요 / 노키즈존' 제보를 받을 수 있게 해요
  if (p.id && map) openPop({ c: 'place', n: p.name, a: p.addr || '', p: p.tel || '', x: p.cat || '', h: '', lat: p.lat, lng: p.lng, kid: String(p.id) });
}
function localMatches(q) {
  const out = [];
  for (const k of Object.keys(CATS)) for (const r of rows[k]) {
    if (r.lat == null || r.dup) continue;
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
    const places = st === S.OK ? res.slice(0, 7).map(r => ({ name: r.place_name, addr: r.road_address_name || r.address_name, lat: +r.y, lng: +r.x, id: r.id, cat: (r.category_name || '').split(' > ').slice(-1)[0], tel: r.phone || '' })) : [];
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
// 추천어 선택: 손가락을 떼는 순간 처리해요.
// (한글 입력이 확정되면서 목록이 다시 그려져도 고른 항목을 놓치지 않도록, 누른 시점의 목록을 기억해요)
let tap = null;
box.addEventListener('pointerdown', e => {
  const b = e.target.closest('.opt'); if (!b) return;
  e.preventDefault(); // 입력창 포커스 유지
  tap = { item: sugg[+b.dataset.i], x: e.clientX, y: e.clientY, id: e.pointerId };
});
box.addEventListener('pointermove', e => { if (tap && e.pointerId === tap.id && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 10) tap = null; });
box.addEventListener('pointercancel', () => { tap = null; });
box.addEventListener('pointerup', e => {
  if (!tap || e.pointerId !== tap.id) return;
  const item = tap.item; tap = null; e.preventDefault();
  if (item) { sugg = [item]; pickSugg(0); }
});
box.addEventListener('click', e => { if (e.detail === 0) { const b = e.target.closest('.opt'); if (b) pickSugg(+b.dataset.i); } }); // 키보드·보조기기용
qEl.addEventListener('blur', () => setTimeout(() => { if (!tap) closeSugg(); }, 250));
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
// 휴대폰에서는 검색창을 맨 위에 두고, 입력 중에는 광고를 숨겨 추천어가 보이게 해요
const sbox = document.querySelector('.sbox'), sboxHome = $('status');
function placeSearch() { if (mq.matches) $('mtop').appendChild(sbox); else sboxHome.after(sbox); fitSugg(); }
function fitSugg() {
  if (!mq.matches) { document.documentElement.style.removeProperty('--sugg-max'); return; }
  const vv = window.visualViewport, h = vv ? vv.height + vv.offsetTop : innerHeight;
  const top = qEl.getBoundingClientRect().bottom + 6;
  document.documentElement.style.setProperty('--sugg-max', Math.max(120, h - top - 8) + 'px');
}
mq.addEventListener('change', () => { placeSearch(); closePop(); });
placeSearch();
qEl.addEventListener('focus', () => { document.body.classList.add('typing'); fitSugg(); });
qEl.addEventListener('blur', () => setTimeout(() => { document.body.classList.remove('typing'); if (scrollY) scrollTo(0, 0); }, 250));
window.visualViewport && visualViewport.addEventListener('resize', fitSugg);
addEventListener('resize', fitSugg);
$('locate').onclick = () => {
  $('status').textContent = '위치를 확인하는 중…';
  if (!navigator.geolocation) { $('status').textContent = '이 브라우저는 위치를 지원하지 않아요. 지도에서 기준점을 찍어 주세요.'; return; }
  navigator.geolocation.getCurrentPosition(p => { $('status').textContent = ''; setRef(p.coords.latitude, p.coords.longitude, '내 위치', 'me'); },
    () => { $('status').textContent = '위치를 가져오지 못했어요. "지도에서 기준점 찍기"를 써 주세요.'; }, { enableHighAccuracy: true, timeout: 10000 });
};
// 기준점 찍기: 지도 위에 안내와 가운데 + 표시를 띄워요.
// 지도를 움직여 + 를 맞추고 '여기로 정하기'를 누르거나, 원하는 곳(핀 위도 괜찮아요)을 바로 눌러도 돼요.
function startPick() {
  if (!map) return;
  picking = true; closePop(); stopPickUI(); if (mq.matches) history.pushState({ pick: 1 }, '');
  const bar = document.createElement('div'); bar.className = 'pickbar'; bar.id = 'pickbar';
  bar.innerHTML = '<p><b>+</b> 를 원하는 곳에 맞추거나 그곳을 눌러 주세요</p><div><button type="button" class="btn" id="pickOk">여기로</button><button type="button" class="btn ghost" id="pickNo">취소</button></div>';
  const cross = document.createElement('div'); cross.className = 'pickcross'; cross.id = 'pickcross'; cross.setAttribute('aria-hidden', 'true');
  for (const ev of ['pointerdown', 'mousedown', 'touchstart', 'click', 'dblclick', 'wheel']) bar.addEventListener(ev, e => e.stopPropagation());
  $('map').append(bar, cross);
  bar.querySelector('#pickOk').onclick = () => { const c = map.getCenter(); finishPick(c.getLat(), c.getLng()); };
  bar.querySelector('#pickNo').onclick = () => { picking = false; stopPickUI(); $('status').textContent = ''; if (history.state && history.state.pick) history.back(); };
  $('status').textContent = '지도에서 기준점을 정해 주세요.';
  $('map').scrollIntoView({ block: 'nearest' });
}
function stopPickUI() { $('pickbar')?.remove(); $('pickcross')?.remove(); }
function finishPick(lat, lng) { picking = false; stopPickUI(); if (history.state && history.state.pick) history.back(); $('status').textContent = ''; setRef(lat, lng, '기준점'); }
$('pick').onclick = startPick;


/* ---------- 휴대폰 화면 배치 ----------
   - '내 위치'·'기준점' 버튼과 안내 문구를 지도 위에 띄워 목록 자리를 넓혀요
   - 지도/목록 크기를 손잡이로 바꿀 수 있어요 */
const btnRow = $('locate').parentElement, btnHome = btnRow.previousElementSibling, statusEl = $('status');
const mapTools = document.createElement('div'); mapTools.className = 'maptools';
const sizer = document.createElement('button'); sizer.type = 'button'; sizer.className = 'sizer'; sizer.id = 'sizer';
const SIZES = [['48%', '목록 크게'], ['26%', '지도 크게'], ['70%', '기본 크기']];
let sizeIdx = 0;
function applySize() {
  document.documentElement.style.setProperty('--map-h', SIZES[sizeIdx][0]);
  sizer.innerHTML = `<span class="grip"></span><span class="sr">${SIZES[sizeIdx][1]}</span>`;
  sizer.setAttribute('aria-label', '지도·목록 크기 바꾸기: ' + SIZES[sizeIdx][1]);
  if (map) setTimeout(() => map.relayout(), 60);
}
sizer.onclick = () => { sizeIdx = (sizeIdx + 1) % SIZES.length; applySize(); };
function placeMobile() {
  if (mq.matches) {
    $('map').appendChild(mapTools); mapTools.append(btnRow); $('map').appendChild(statusEl); statusEl.classList.add('toast');
    document.querySelector('aside').prepend(sizer); qEl.placeholder = '주소·장소 검색';
    $('locate').textContent = '내 위치'; $('pick').textContent = '기준점 찍기';
  } else {
    btnHome.after(btnRow); btnRow.after(statusEl); statusEl.classList.remove('toast'); sizer.remove();
    qEl.placeholder = '주소나 장소 검색 (예: 우리집 주소, 강남역)';
    $('locate').textContent = '내 위치에서 찾기'; $('pick').textContent = '지도에서 기준점 찍기';
    document.documentElement.style.removeProperty('--map-h');
  }
}
for (const ev of ['pointerdown', 'mousedown', 'touchstart', 'click', 'dblclick']) mapTools.addEventListener(ev, e => e.stopPropagation());
applySize(); placeMobile(); mq.addEventListener('change', () => { placeMobile(); if (mq.matches) applySize(); });

// 처음 열 때 내 위치 주변을 보여 줘요 (위치 허용을 거절했으면 다시 묻지 않아요)
async function autoLocate() {
  if (!navigator.geolocation || ref) return;
  try { if (navigator.permissions) { const st = await navigator.permissions.query({ name: 'geolocation' }); if (st.state === 'denied') return; } } catch (e) {}
  navigator.geolocation.getCurrentPosition(p => { if (!ref) setRef(p.coords.latitude, p.coords.longitude, '내 위치', 'me'); }, () => {}, { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
}
function initMap() {
  const st = CFG.START || {};
  map = new kakao.maps.Map($('map'), { center: new kakao.maps.LatLng(st.lat ?? 37.5665, st.lng ?? 126.978), level: st.level ?? 7 });
  const zc = new kakao.maps.ZoomControl();
  const syncZoom = () => mq.matches ? map.removeControl(zc) : map.addControl(zc, kakao.maps.ControlPosition.RIGHT);
  syncZoom(); mq.addEventListener('change', syncZoom);
  clusterer = new kakao.maps.MarkerClusterer({ map, averageCenter: true, minLevel: 6, gridSize: 60,
    styles: [{ width: '40px', height: '40px', background: 'rgba(43,38,48,.82)', borderRadius: '20px', color: '#fff', textAlign: 'center', fontWeight: '700', lineHeight: '40px', border: '3px solid #fff' }] });
  pop = new kakao.maps.CustomOverlay({ yAnchor: 1, zIndex: 20 });
  geocoder = new kakao.maps.services.Geocoder();
  kakao.maps.event.addListener(map, 'click', e => { if (!picking) { if (mq.matches) closePop(); return; } const ll = e.latLng; finishPick(ll.getLat(), ll.getLng()); });
  kakao.maps.event.addListener(map, 'idle', () => { if (!ref) renderList(); geoNearby(); geoKeywords(); kakaoCats(); weather(); });
  loadData().then(autoLocate);
}
if (window.kakao && kakao.maps && kakao.maps.load) kakao.maps.load(initMap);
else {
  $('map').innerHTML = '<div class="maperr"><b>카카오 지도를 불러오지 못했어요.</b><br>카카오디벨로퍼스의 JavaScript SDK 도메인에 이 사이트 주소가 등록돼 있는지 확인해 주세요.</div>';
  loadData();
}

/* ---------- 오늘 방문자 수 ----------
   Firebase(woodybori) Firestore에 날짜별 숫자 하나만 저장해요. 같은 휴대폰·브라우저는 하루 한 번만 세요.
   개인정보는 보내지 않아요. */
(async function todayVisitors() {
  const el = $('today'); if (!el) return;
  const FS = 'https://firestore.googleapis.com/v1/projects/woodybori/databases/(default)/documents';
  const KEY = 'AIzaSyAI4HX1D63hQSQMol5-CIG455UMY-YUn_0';
  const kst = new Date(Date.now() + 9 * 3600e3), day = kst.toISOString().slice(0, 10).replace(/-/g, '');
  const doc = `visits/babymap-${day}`;
  let n = null, seen = false;
  try { seen = localStorage.getItem('babymap.visit') === day; } catch (e) {}
  try {
    if (!seen) {
      const r = await fetch(`${FS}:commit?key=${KEY}`.replace('/documents:commit', '/documents:commit'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ writes: [{ transform: { document: `projects/woodybori/databases/(default)/documents/${doc}`, fieldTransforms: [{ fieldPath: 'n', increment: { integerValue: '1' } }] } }] })
      });
      if (r.ok) { const j = await r.json(); n = +(j.writeResults?.[0]?.transformResults?.[0]?.integerValue || 0); try { localStorage.setItem('babymap.visit', day); } catch (e) {} }
    }
    if (n == null) { const r = await fetch(`${FS}/${doc}?key=${KEY}`); n = r.ok ? +((await r.json()).fields?.n?.integerValue || 0) : (r.status === 404 ? 0 : null); }
  } catch (e) {}
  if (n != null) { el.innerHTML = `<b>TODAY</b> ${n.toLocaleString()}`; el.hidden = false; }
})();
}
