// 수유실 데이터를 모아 data/nurse.json 으로 저장해요.
// - 서울교통공사_편의시설위치정보 > 수유실 (공공데이터포털 키 DATA_GO_KR_KEY)
// - 한국도로공사 고속도로 휴게소 편의시설 (한국도로공사 데이터포털 키 EX_API_KEY, 있을 때만)
// - 수유정보 알리미(보건복지부·인구보건복지협회) 전국 수유시설 (키 SOOYUSIL_API_KEY, 있을 때만) — 좌표가 있어요
// 위치가 겹치는 수유실은 하나만 남겨요 (좌표가 있는 수유정보 알리미 쪽을 우선).
// 서울교통공사·휴게소 데이터는 좌표가 없어서 'q'(장소 검색어)를 넣어 두고, 화면에서 지금 보는 지역만 카카오 장소 검색으로 위치를 찾아요.
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const KEY = (process.env.DATA_GO_KR_KEY || '').trim();
const EX_KEY = (process.env.EX_API_KEY || '').trim();
const DIR = new URL('../data/', import.meta.url);
const METRO = process.env.METRO_BASE || 'https://apis.data.go.kr/B553766/facility/getFcNrsrm';
const SY_KEY = (process.env.SOOYUSIL_API_KEY || '').trim();
const SY = process.env.SY_BASE || 'https://sooyusil.com/api/nursingRoomJSON.do';
const EX = process.env.EX_BASE || 'https://data.ex.co.kr/openapi/business/conveniServiceArea';

const readJson = async (n, f) => { try { return JSON.parse(await readFile(new URL(n, DIR), 'utf8')); } catch { return f; } };
const writeJson = (n, o) => writeFile(new URL(n, DIR), JSON.stringify(o));
const kst = d => new Date(d.getTime() + 9 * 3600e3).toISOString().replace(/[-:T]/g, '').slice(0, 14);
const sleep = ms => new Promise(r => setTimeout(r, ms));
function findKey(o, key) { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (k === key) return v; const r = findKey(v, key); if (r !== undefined) return r; } return undefined; }
function findArray(o) {
  if (Array.isArray(o)) return o.length && typeof o[0] === 'object' ? o : null;
  if (o && typeof o === 'object') for (const v of Object.values(o)) { const r = findArray(v); if (r) return r; }
  return null;
}
const pick = (o, res) => { const ks = Object.keys(o); for (const r of res) { const k = ks.find(k => r.test(k)); if (k && o[k] != null && String(o[k]).trim() !== '') return String(o[k]).trim(); } return ''; };

async function getJson(url, label) {
  for (let t = 1; ; t++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
      const txt = await res.text();
      if (txt.trimStart().startsWith('<')) {
        const err = txt.match(/<returnAuthMsg>([^<]*)/)?.[1] || txt.match(/<errMsg>([^<]*)/)?.[1] || txt.slice(0, 200);
        throw new Error('API 오류: ' + err);
      }
      const j = JSON.parse(txt);
      const err = findKey(j, 'errMsg') || findKey(j, 'returnAuthMsg');
      if (err) throw new Error('API 오류: ' + err);
      const code = findKey(j, 'resultCode') ?? findKey(j, 'code');
      if (code != null && !['00', '0', '000', 'SUCCESS', 'INFO-000'].includes(String(code))) throw new Error(`API 오류 ${code}: ${findKey(j, 'resultMsg') ?? findKey(j, 'message') ?? ''}`);
      return j;
    } catch (e) {
      const fatal = /SERVICE_KEY|NOT_REGISTERED|DEADLINE|ACCESS_DENIED|PERMISSION|등록되지|인증/i.test(e.message);
      if (t >= 6 || fatal) throw e;
      console.log(`  ${label} 재시도 ${t}/5: ${String(e.message).slice(0, 80)}`);
      await sleep((process.env.FAST ? 10 : 5000) * t);
    }
  }
}

async function metro() {
  const out = [];
  for (let page = 1; page < 50; page++) {
    const q = new URLSearchParams({ serviceKey: KEY, dataType: 'JSON', pageNo: page, numOfRows: 1000 });
    const j = await getJson(`${METRO}?${q}`, `서울교통공사 ${page}쪽`);
    const items = findArray(findKey(j, 'items') ?? j) || [];
    const total = +(findKey(j, 'totalCount') ?? -1);
    if (page === 1) console.log(`서울교통공사 수유실: 전체 ${total}건, 항목: ${items[0] ? Object.keys(items[0]).join(', ') : '-'}`);
    for (const o of items) {
      const stn = pick(o, [/stnNm|역명/i]).replace(/역$/, ''), line = pick(o, [/lineNm|호선/i]);
      if (!stn) continue;
      const where = [pick(o, [/gateInoutSe|게이트/i]), pick(o, [/stnFlr|층/i]), pick(o, [/dtlPstn|상세위치|위치/i])].filter(Boolean).join(' · ');
      out.push({ n: `${stn}역 ${line} 수유실`.replace(/\s+/g, ' ').trim(), a: `${stn}역 (${line || '서울지하철'})`, p: pick(o, [/telno|전화/i]), h: pick(o, [/utztn.*Hr|운영시간|이용시간/i]),
        x: [where, pick(o, [/exitNo/i]) ? pick(o, [/exitNo/i]) + '번 출구 쪽' : '', +o.dprSwchbrdCnt > 0 ? `기저귀교환대 ${o.dprSwchbrdCnt}개` : '', pick(o, [/nrsrmUtztnMth|이용방법/i])].filter(Boolean).join(' / '), lat: null, lng: null, q: `${stn}역 ${line}`.trim(), area: 'seoul' });
    }
    if (!items.length || (total >= 0 && page * 1000 >= total)) break;
    await sleep(150);
  }
  return out;
}

async function highway() {
  const out = [];
  let pages = 1, total = 0, rows = 99;
  // 전체 건수는 1건만 요청해서 먼저 알아 둬요 (99건 요청은 고장 난 기록이 섞이면 1쪽부터 서버 오류가 나요)
  const head = await getJson(`${EX}?${new URLSearchParams({ key: EX_KEY, type: 'json', numOfRows: 1, pageNo: 1 })}`, '휴게소 건수');
  const headCount = +(head.count || 0);
  if (headCount) pages = Math.ceil(headCount / rows);
  for (let page = 1; page <= pages && page < 60; page++) {
    const q = new URLSearchParams({ key: EX_KEY, type: 'json', numOfRows: rows, pageNo: page });
    let j;
    try { j = await getJson(`${EX}?${q}`, `휴게소 ${page}쪽`); }
    catch (e) {
      if (/SERVICE_KEY|NOT_REGISTERED|DEADLINE|ACCESS_DENIED|PERMISSION|등록되지|인증/i.test(e.message)) throw e;
      // 이 쪽은 서버 오류가 나요. 9건씩 잘게 나눠 다시 받아서(99 = 9×11) 문제 있는 몇 건만 건너뛰어요
      const sub = [];
      for (let k = 1; k <= 11; k++) {
        const sp = (page - 1) * 11 + k;
        try {
          const r = await fetch(`${EX}?${new URLSearchParams({ key: EX_KEY, type: 'json', numOfRows: 9, pageNo: sp })}`, { signal: AbortSignal.timeout(30000) });
          const t = await r.text(); if (t.trimStart().startsWith('<')) throw new Error('html');
          sub.push(...(findArray(JSON.parse(t)) || []));
        } catch (e2) {
          // 그래도 안 되면 1건씩 받아서 문제 있는 건만 빼요
          let miss = 0;
          for (let m = 1; m <= 9; m++) {
            try {
              const r = await fetch(`${EX}?${new URLSearchParams({ key: EX_KEY, type: 'json', numOfRows: 1, pageNo: (sp - 1) * 9 + m })}`, { signal: AbortSignal.timeout(30000) });
              const t = await r.text(); if (t.trimStart().startsWith('<')) throw new Error('html');
              sub.push(...(findArray(JSON.parse(t)) || []));
            } catch (e3) { miss++; }
            await sleep(120);
          }
          console.log(`  휴게소 ${page}쪽-${k}: ${miss}건 건너뜀`);
        }
        await sleep(150);
      }
      console.log(`  휴게소 ${page}쪽: 나눠서 ${sub.length}건 받음`);
      j = { _items: sub, count: headCount, pageSize: pages };
    }
    let items = j._items || findArray(j) || [];
    if (page === 1) {
      const count = +(j.count || headCount || 0); pages = +(j.pageSize || pages || 1);
      console.log(`휴게소 편의시설: 전체 ${count}건, ${pages}쪽 / 항목: ${items[0] ? Object.keys(items[0]).join(', ') : '-'}`);
      // 2쪽부터 오류가 나는 경우가 있어서, 전체 건수를 한 번에 요청해 봐요
      if (pages > 1 && count) {
        try {
          const j2 = await getJson(`${EX}?${new URLSearchParams({ key: EX_KEY, type: 'json', numOfRows: count, pageNo: 1 })}`, '휴게소 전체');
          const all = findArray(j2) || [];
          if (all.length > items.length) { items = all; pages = 1; console.log(`  한 번에 ${all.length}건 받음`); }
        } catch (e) { console.log('  한 번에 받기 실패, 쪽별로 받아요'); }
      }
    }
    total += items.length;
    for (const o of items) {
      const conv = String(o.convenience || '');
      if (!/수유/.test(conv + JSON.stringify(o))) continue;     // 수유실이 있는 휴게소만
      const name = pick(o, [/serviceAreaName|unitName|휴게소명/i]);
      if (!name || /주유소/.test(name)) continue;
      const nm = /휴게소$/.test(name) ? name : name + '휴게소';
      const dir = pick(o, [/^direction$|방향/i]), route = pick(o, [/routeName|노선/i]);
      const extra = conv.split(/[|,\/]/).map(t => t.trim()).filter(t => /키즈|유아|아기|어린이/.test(t));
      out.push({ n: `${nm}${dir ? ' (' + dir + ')' : ''} 수유실`, a: o.svarAddr || [route, dir].filter(Boolean).join(' · '), p: pick(o, [/telNo|tel|전화/i]), h: '',
        x: ['휴게소 내 수유실', [route, dir].filter(Boolean).join(' '), ...extra].filter(Boolean).join(' · '), lat: null, lng: null, q: `${nm}${dir ? ' ' + dir : ''}`, area: 'all' });
    }
    await sleep(150);
  }
  console.log(`휴게소 편의시설 ${total}건 확인`);
  const seen = new Set();
  return out.filter(r => !seen.has(r.n) && seen.add(r.n));
}


/* ---------- 수유정보 알리미 ---------- */
const ZONES = ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주'];
// 위도·경도 항목 이름이 문서와 다를 수 있어서, 이름과 값의 범위로 찾아요
function coordsOf(o) {
  let lat = null, lng = null;
  for (const [k, v] of Object.entries(o)) {
    const n = parseFloat(v); if (!Number.isFinite(n)) continue;
    if (/lat|위도|gpsY|ypos/i.test(k) && n > 32 && n < 39.5) lat = n;
    else if (/lng|lon|경도|gpsX|xpos/i.test(k) && n > 124 && n < 132.5) lng = n;
  }
  if (lat == null || lng == null) {   // 이름으로 못 찾으면 값 범위로
    for (const [k, v] of Object.entries(o)) {
      if (/no|code|tel/i.test(k)) continue;
      const n = parseFloat(v); if (!Number.isFinite(n) || !String(v).includes('.')) continue;
      if (lat == null && n > 32 && n < 39.5) lat = n; else if (lng == null && n > 124 && n < 132.5) lng = n;
    }
  }
  return lat != null && lng != null ? { lat, lng } : null;
}
async function sooyusil(key, probeOnly) {
  const out = [], seen = new Set();
  for (const zone of probeOnly ? ['서울'] : ZONES) {
    const q = new URLSearchParams({ confirmApiKey: key, zoneName: zone });
    const j = await getJson(`${SY}?${q}`, `수유정보 알리미 ${zone}`);
    const items = findArray(j) || [];
    console.log(`수유정보 알리미 ${zone}: ${items.length}곳${items[0] ? ' / 항목: ' + Object.keys(items[0]).join(', ') : ''}`);
    if (probeOnly) return items.slice(0, 1);
    for (const o of items) {
      const id = pick(o, [/roomNo/i]) || JSON.stringify(o).slice(0, 80);
      if (seen.has(id)) continue; seen.add(id);
      const c = coordsOf(o); const name = pick(o, [/roomName|수유실/i]);
      if (!name) continue;
      out.push({ n: name.includes('수유') ? name : name + ' 수유실', a: pick(o, [/^address$|주소/i]), p: pick(o, [/managerTelNo|tel/i]), h: '',
        x: [pick(o, [/^location$|상세위치/i]), pick(o, [/roomTypeName|종류/i]), pick(o, [/fatherUseNm/i])].filter(Boolean).join(' / '),
        lat: c ? c.lat : null, lng: c ? c.lng : null, q: c ? '' : name, area: c ? '' : 'all', s: 'sy' });
    }
    await sleep(300);
  }
  return out;
}

/* ---------- 겹치는 수유실 정리 ---------- */
const norm = t => String(t || '').replace(/수유실|수유시설|휴게소|역사|[\s·\-_.,()]/g, '').toLowerCase();
const meters = (a, b) => { const R = 6371e3, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
function dedupe(sy, metroRows, exRows) {
  // 1) 수유정보 알리미 안에서: 30m 안에 이름이 같거나 비슷하면 하나만
  const keep = [];
  for (const r of sy) {
    const dup = keep.find(k => k.lat != null && r.lat != null && meters(k, r) < 30 && (norm(k.n).includes(norm(r.n)) || norm(r.n).includes(norm(k.n))));
    if (!dup) keep.push(r);
  }
  const syNames = keep.map(r => norm(r.n) + ' ' + norm(r.a));
  // 2) 지하철역 수유실: 수유정보 알리미에 같은 역(+같은 호선)이 있으면 지하철 쪽을 빼요
  const metroKeep = metroRows.filter(m => {
    const stn = norm(m.q.split(' ')[0]);          // 예: 강남역
    const line = (m.q.match(/(\d+)호선/) || [])[1];
    return !syNames.some(t => t.includes(stn) && (!line || !/\d+호선/.test(t) || t.includes(line + '호선')));
  });
  // 3) 휴게소 수유실: 같은 휴게소 이름이 있으면 휴게소 쪽을 빼요
  const exKeep = exRows.filter(e => { const nm = norm(e.q.split(' ')[0]); return !syNames.some(t => t.includes(nm)); });
  return { sy: keep, metro: metroKeep, ex: exKeep, removed: (sy.length - keep.length) + (metroRows.length - metroKeep.length) + (exRows.length - exKeep.length) };
}

async function main() {
  await mkdir(DIR, { recursive: true });
  const status = await readJson('status-nurse.json', {});
  const prev = await readJson('nurse.json', []);
  // 이전 실행에서 받은 데이터 (중복 정리 전 원본을 따로 보관해요)
  const raw = await readJson('nurse-raw.json', null);
  const parts = raw || { metro: prev.filter(r => r.area === 'seoul'), ex: prev.filter(r => r.area === 'all' && r.s !== 'sy'), sy: prev.filter(r => r.s === 'sy') };
  parts.sy = parts.sy || [];
  const jobs = [];
  if (KEY) jobs.push(['metro', metro]);
  if (EX_KEY) jobs.push(['ex', highway]); else status.ex = { state: 'nokey' };
  if (SY_KEY) jobs.push(['sy', () => sooyusil(SY_KEY)]);
  else status.sy = { state: 'nokey', note: '수유정보 알리미 키(SOOYUSIL_API_KEY)를 넣으면 자동으로 받아요' };
  for (const [name, fn] of jobs) {
    try {
      const rows = await fn();
      if (!rows.length) throw new Error('0건이라 기존 데이터를 그대로 둬요');
      parts[name] = rows;
      status[name] = { state: 'ok', count: rows.length, withCoords: rows.filter(r => r.lat != null).length, lastSync: kst(new Date()) };
      console.log(`${name}: ${rows.length}곳`);
    } catch (e) {
      status[name] = { ...(status[name] || {}), state: 'error', lastError: String(e.message).slice(0, 200), tried: kst(new Date()) };
      console.log(`${name}: 실패 - ${e.message}`);
    }
  }
  const d = dedupe(parts.sy, parts.metro || [], parts.ex || []);
  status.dedupe = { removed: d.removed, at: kst(new Date()) };
  console.log(`겹치는 수유실 ${d.removed}곳 정리`);
  const all = [...d.sy, ...d.metro, ...d.ex];
  await writeJson('nurse-raw.json', parts);
  if (all.length) await writeJson('nurse.json', all);
  await writeJson('status-nurse.json', status);
}
main();
