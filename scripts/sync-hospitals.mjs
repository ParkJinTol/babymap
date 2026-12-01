// 소아과 · 산부인과 · 야간/휴일 소아진료 데이터를 받아 data/*.json 으로 저장해요.
// - 소아과, 산부인과 : 건강보험심사평가원_병원정보서비스 (진료과목 코드 11, 10)
// - 야간·휴일 소아진료 : 국립중앙의료원_전국 병·의원 찾기 서비스 (소아청소년과 중 평일 20시 이후 또는 주말·공휴일 진료)
// 인증키는 공중화장실과 같은 DATA_GO_KR_KEY 를 써요. (각 API를 공공데이터포털에서 활용신청해야 해요)
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const KEY = (process.env.DATA_GO_KR_KEY || '').trim();
const DIR = new URL('../data/', import.meta.url);
const HIRA = process.env.HIRA_BASE || 'https://apis.data.go.kr/B551182/hospInfoServicev2/getHospBasisList';
const ER = process.env.ER_BASE || 'https://apis.data.go.kr/B552657/ErmctInfoInqireService/getEgytListInfoInqire';
const PHARM = process.env.PHARM_BASE || 'https://apis.data.go.kr/B552657/ErmctInsttInfoInqireService/getParmacyListInfoInqire';
const NMC = process.env.NMC_BASE || 'https://apis.data.go.kr/B552657/HsptlAsembySearchService/getHsptlMdcncListInfoInqire';

const readJson = async (n, f) => { try { return JSON.parse(await readFile(new URL(n, DIR), 'utf8')); } catch { return f; } };
const writeJson = (n, o) => writeFile(new URL(n, DIR), JSON.stringify(o));
const kst = d => new Date(d.getTime() + 9 * 3600e3).toISOString().replace(/[-:T]/g, '').slice(0, 14);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// XML 응답을 간단히 객체 배열로 (item 단위)
function parseXml(txt) {
  const items = [...txt.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m => {
    const o = {}; for (const f of m[1].matchAll(/<([A-Za-z0-9_]+)>([\s\S]*?)<\/\1>/g)) o[f[1]] = f[2].replace(/<!\[CDATA\[|\]\]>/g, '').trim();
    return o;
  });
  const total = +(txt.match(/<totalCount>(\d+)<\/totalCount>/)?.[1] ?? -1);
  const code = txt.match(/<resultCode>([^<]*)<\/resultCode>/)?.[1];
  const err = txt.match(/<returnAuthMsg>([^<]*)<\/returnAuthMsg>/)?.[1] || txt.match(/<errMsg>([^<]*)<\/errMsg>/)?.[1];
  return { items, total, code, err, msg: txt.match(/<resultMsg>([^<]*)<\/resultMsg>/)?.[1] };
}
function findKey(o, key) { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (k === key) return v; const r = findKey(v, key); if (r !== undefined) return r; } return undefined; }
function parseJson(txt) {
  const j = JSON.parse(txt);
  let items = findKey(j, 'item'); if (items && !Array.isArray(items)) items = [items];
  return { items: items || [], total: +(findKey(j, 'totalCount') ?? -1), code: findKey(j, 'resultCode'), err: findKey(j, 'errMsg'), msg: findKey(j, 'resultMsg') };
}
async function get(url, label) {
  for (let t = 1; ; t++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
      const txt = await res.text();
      const r = txt.trimStart().startsWith('<') ? parseXml(txt) : parseJson(txt);
      if (r.err) throw new Error(`API 오류: ${r.err}`);
      if (r.code != null && !['00', '0', '000'].includes(String(r.code))) throw new Error(`API 오류 ${r.code}: ${r.msg ?? ''}`);
      return r;
    } catch (e) {
      const fatal = /SERVICE_KEY|NOT_REGISTERED|DEADLINE|ACCESS_DENIED|PERMISSION|등록되지|승인/i.test(e.message);
      if (t >= 6 || fatal) throw e;
      console.log(`  ${label} 재시도 ${t}/5: ${String(e.message).slice(0, 80)}`);
      await sleep((process.env.FAST ? 10 : 5000) * t);
    }
  }
}
async function getAll(base, params, label, rows = 500) {
  const out = []; let total = -1;
  for (let page = 1; page < 400; page++) {
    const q = new URLSearchParams({ serviceKey: KEY, pageNo: page, numOfRows: rows, _type: 'json', ...params });
    const r = await get(`${base}?${q}`, `${label} ${page}쪽`);
    if (page === 1) { total = r.total; console.log(`${label}: 전체 ${total}건, 항목: ${r.items[0] ? Object.keys(r.items[0]).join(', ') : '-'}`); }
    out.push(...r.items);
    if (!r.items.length || (total >= 0 && out.length >= total)) break;
    await sleep(150);
  }
  return out;
}
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const inKorea = (lat, lng) => lat > 32 && lat < 39.5 && lng > 124 && lng < 132.5;

// 심평원 진료과목별 목록
// 진료과목만 등록한 일반 의원은 빼고, 이름에 전문 분야가 드러나는 의원 + 병원급 이상만 남겨요
const FOCUS = { '11': /소아|아동|어린이|키즈|아이/, '10': /산부인과|여성|산과|부인과|우먼|맘|모아|레이디/ };
const BIG = /^(상급종합|종합병원|병원)$/;
async function hira(code, label) {
  const all = await getAll(HIRA, { dgsbjtCd: code }, label);
  const list = all.filter(o => (FOCUS[code] && FOCUS[code].test(o.yadmNm || '')) || BIG.test(o.clCdNm || ''));
  console.log(`${label}: 전문 의원·병원급 ${list.length}곳만 사용 (전체 ${all.length}곳)`);
  const seen = new Set(), out = [];
  for (const o of list) {
    const lat = num(o.YPos ?? o.yPos), lng = num(o.XPos ?? o.xPos);
    const k = (o.ykiho || '') + (o.yadmNm || '');
    if (seen.has(k)) continue; seen.add(k);
    out.push({ n: o.yadmNm || '', a: o.addr || '', p: o.telno || '', h: '', x: o.clCdNm || '', lat: lat && lng && inKorea(lat, lng) ? lat : null, lng: lat && lng && inKorea(lat, lng) ? lng : null });
  }
  return out.filter(o => o.n);
}

// 국립중앙의료원: 소아청소년과 중 야간(평일 20시 이후 종료) 또는 토·일·공휴일 진료
const DAY = ['', '월', '화', '수', '목', '금', '토', '일', '공휴일'];
const hm = v => (v && /^\d{3,4}$/.test(String(v))) ? String(v).padStart(4, '0') : null;
async function night() {
  const list = await getAll(NMC, { QD: 'D002' }, '야간·휴일 소아진료(소아청소년과 전체)');
  const out = [];
  for (const o of list) {
    const times = []; let late = false, weekend = false;
    for (let d = 1; d <= 8; d++) {
      const s = hm(o[`dutyTime${d}s`]), c = hm(o[`dutyTime${d}c`]);
      if (!s || !c) continue;
      times.push(`${DAY[d]} ${s.slice(0, 2)}:${s.slice(2)}~${c.slice(0, 2)}:${c.slice(2)}`);
      if (d <= 5 && +c >= 2000) late = true;
      if (d >= 7) weekend = true;                        // 일요일·공휴일 (토요일 오전 진료는 흔해서 제외)
    }
    // 이름에 소아·아동이 들어간 곳 또는 달빛어린이병원만 (일반 의원 제외)
    const kidsy = /소아|아동|어린이|키즈|아이/.test(o.dutyName || '') || /달빛/.test((o.dutyEtc || '') + (o.dutyInf || '') + (o.dutyName || ''));
    if (!kidsy) continue;
    if (!late && !weekend) continue;
    const lat = num(o.wgs84Lat), lng = num(o.wgs84Lon);
    out.push({ n: o.dutyName || '', a: o.dutyAddr || '', p: o.dutyTel1 || '', h: times.join(' · '), x: [/달빛/.test((o.dutyEtc || '') + (o.dutyInf || '') + (o.dutyName || '')) ? '달빛어린이병원' : '', late ? '평일 야간' : '', weekend ? '일요일·공휴일' : ''].filter(Boolean).join(', '),
      lat: lat && lng && inKorea(lat, lng) ? lat : null, lng: lat && lng && inKorea(lat, lng) ? lng : null });
  }
  return out.filter(o => o.n);
}


// 요일별 진료시간 글자로 (월 09:00~18:00 · …)
function timesOf(o) {
  const times = []; let late = false, sun = false, hol = false;
  for (let d = 1; d <= 8; d++) {
    const s = hm(o[`dutyTime${d}s`]), c = hm(o[`dutyTime${d}c`]);
    if (!s || !c) continue;
    times.push(`${DAY[d]} ${s.slice(0, 2)}:${s.slice(2)}~${c.slice(0, 2)}:${c.slice(2)}`);
    if (d <= 5 && (+c >= 2100 || +c < +s)) late = true;
    if (d === 7) sun = true; if (d === 8) hol = true;
  }
  return { h: times.join(' · '), late, sun, hol };
}
const pt = o => { const lat = num(o.wgs84Lat), lng = num(o.wgs84Lon); return lat && lng && inKorea(lat, lng) ? { lat, lng } : { lat: null, lng: null }; };

// 국립중앙의료원: 응급의료기관 (응급실). 소아전문응급센터·소아 진료 표시
async function er() {
  const list = await getAll(ER, {}, '응급실');
  return list.filter(o => o.dutyName).map(o => {
    const kid = /소아/.test((o.dutyEmclsName || '') + (o.dutyName || '') + (o.dutyEtc || ''));
    return { n: o.dutyName, a: o.dutyAddr || '', p: o.dutyTel3 || o.dutyTel1 || '', h: '24시간 응급실',
      x: [o.dutyEmclsName || '응급의료기관', kid ? '소아 응급진료' : '', o.dutyTel3 ? '응급실 직통 ' + o.dutyTel3 : ''].filter(Boolean).join(' · '), ...pt(o) };
  });
}

// 국립중앙의료원: 약국 중 평일 21시 이후까지 또는 일요일·공휴일에 여는 곳
async function pharm() {
  const list = await getAll(PHARM, {}, '약국 전체', 1000);
  const out = [];
  for (const o of list) {
    const t = timesOf(o);
    if (!o.dutyName || !(t.late || t.sun || t.hol)) continue;
    out.push({ n: o.dutyName, a: o.dutyAddr || '', p: o.dutyTel1 || '', h: t.h, x: [t.late ? '평일 늦게까지' : '', t.sun ? '일요일' : '', t.hol ? '공휴일' : ''].filter(Boolean).join(' · '), ...pt(o) });
  }
  return out;
}

async function main() {
  await mkdir(DIR, { recursive: true });
  if (!KEY) { console.log('DATA_GO_KR_KEY 없음, 건너뜀'); return; }
  const status = await readJson('status-hosp.json', {});
  const jobs = [['peds', () => hira('11', '소아과')], ['obgy', () => hira('10', '산부인과')], ['night', night], ['er', er], ['pharm', pharm]];
  const only = (process.env.ONLY || '').split(',').filter(Boolean);
  const run = only.length ? jobs.filter(([n]) => only.includes(n)) : jobs;
  let failed = 0;
  for (const [name, fn] of run) {
    try {
      const rows = await fn();
      if (!rows.length) throw new Error('0건이라 기존 데이터를 그대로 둬요');
      await writeJson(`${name}.json`, rows);
      status[name] = { state: 'ok', count: rows.length, lastSync: kst(new Date()) };
      console.log(`${name}: ${rows.length}곳 저장`);
    } catch (e) {
      failed++;
      status[name] = { ...(status[name] || {}), state: 'error', lastError: String(e.message).slice(0, 200), tried: kst(new Date()) };
      console.log(`${name}: 실패 - ${e.message}`);
    }
  }
  await writeJson('status-hosp.json', status);
  if (failed === run.length) process.exitCode = 1;
}
main();
