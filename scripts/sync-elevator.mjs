// 지하철·철도역 엘리베이터 위치 (OpenStreetMap, Overpass API — 키 없이 무료)
// 역에서 200m 안에 있는 엘리베이터만 모아 data/elevator.json 으로 저장해요. 일주일에 한 번만 받아요.
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';

const OUT = 'data/elevator.json', STATUS = 'data/status-elev.json';
const prevAt = existsSync(STATUS) ? (JSON.parse(readFileSync(STATUS, 'utf8') || '{}').at || 0) : 0;
if (existsSync(OUT) && Date.now() - prevAt < 6.5 * 86400e3 && !process.env.FORCE) {
  console.log('최근에 받았어요 — 건너뜀'); process.exit(0);
}
const Q = `[out:json][timeout:180];
area["ISO3166-1"="KR"][admin_level=2]->.kr;
(
  node["highway"="elevator"](area.kr);
  node["railway"="subway_entrance"]["wheelchair"="yes"](area.kr);
  node["railway"="station"](area.kr);
  node["public_transport"="station"]["train"="yes"](area.kr);
  node["public_transport"="station"]["subway"="yes"](area.kr);
);
out body;`;
const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
let data = null, lastErr = '';
for (const url of MIRRORS) {
  try {
    const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(Q), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'babymap (github.com/ParkJinTol/babymap)' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    data = await r.json(); break;
  } catch (e) { lastErr = String(e.message || e); }
}
if (!data) { console.log('받지 못했어요:', lastErr); writeFileSync(STATUS, JSON.stringify({ state: 'error', lastError: lastErr, at: Date.now() })); process.exit(0); }
const R = 6371e3, rad = Math.PI / 180;
const dist = (a, b) => { const dLa = (b.lat - a.lat) * rad, dLo = (b.lon - a.lon) * rad; const s = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(s)); };
const stations = data.elements.filter(e => e.tags && (e.tags.railway === 'station' || e.tags.public_transport === 'station') && (e.tags.name || e.tags['name:ko']));
const lifts = data.elements.filter(e => e.tags && (e.tags.highway === 'elevator' || e.tags.railway === 'subway_entrance'));
// 격자로 나눠 가까운 역을 빨리 찾아요
const cell = (lat, lon) => `${Math.floor(lat * 100)}:${Math.floor(lon * 100)}`;
const grid = new Map(); for (const s of stations) { const k = cell(s.lat, s.lon); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(s); }
const out = [];
for (const l of lifts) {
  let best = null, bd = 201;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s of grid.get(`${Math.floor(l.lat * 100) + i}:${Math.floor(l.lon * 100) + j}`) || []) { const d = dist(l, s); if (d < bd) { bd = d; best = s; } }
  if (!best) continue;
  const sn = String(best.tags['name:ko'] || best.tags.name).replace(/역$/, '') + '역';
  const t = l.tags, where = [t.highway === 'elevator' ? '엘리베이터' : '휠체어 출입구', t.ref && `${t.ref}번 출구`, t.level && `${t.level}층`, t.description, t.note].filter(Boolean).join(' · ');
  out.push({ n: `${sn} ${t.highway === 'elevator' ? '엘리베이터' : '출입구'}`, a: sn, p: '', h: '', x: where.slice(0, 80), lat: +l.lat.toFixed(6), lng: +l.lon.toFixed(6) });
}
if (out.length < 50) { console.log('너무 적어서 저장하지 않아요:', out.length); writeFileSync(STATUS, JSON.stringify({ state: 'error', lastError: `too few ${out.length}`, at: Date.now() })); process.exit(0); }
writeFileSync(OUT, JSON.stringify(out));
writeFileSync(STATUS, JSON.stringify({ state: 'ok', count: out.length, stations: stations.length, at: Date.now() }));
console.log(`엘리베이터 ${out.length}곳 (역 ${stations.length}곳 기준)`);
