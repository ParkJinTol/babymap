// 어린이 놀이시설을 받아 data/play.json 으로 저장해요.
// - 행정안전부_전국어린이놀이시설정보서비스 (apis.data.go.kr/1741000/pfc3/getPfctInfo3), 키 DATA_GO_KR_KEY
// 아파트 단지·어린이집·유치원·학교처럼 아무나 쓰기 어려운 곳은 빼고, 공원·휴게소·대형 매장·키즈카페 같은 곳만 남겨요.
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const KEY = (process.env.DATA_GO_KR_KEY || '').trim();
const DIR = new URL('../data/', import.meta.url);
const BASE = process.env.PLAY_BASE || 'https://apis.data.go.kr/1741000/pfc3/getPfctInfo3';
const readJson = async (n, f) => { try { return JSON.parse(await readFile(new URL(n, DIR), 'utf8')); } catch { return f; } };
const writeJson = (n, o) => writeFile(new URL(n, DIR), JSON.stringify(o));
const kst = d => new Date(d.getTime() + 9 * 3600e3).toISOString().replace(/[-:T]/g, '').slice(0, 14);
const sleep = ms => new Promise(r => setTimeout(r, ms));
function findKey(o, key) { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (k === key) return v; const r = findKey(v, key); if (r !== undefined) return r; } return undefined; }

// 누구나 갈 수 있는 곳만 (설치장소 이름 기준)
const OPEN = /도시공원|공원|휴게소|대규모점포|점포|놀이제공|식품접객|박물관|미술관|도서관|자연휴양림|휴양|공공|청사|관광|체육|아동복지|육아|키즈/;
const CLOSED = /주택|아파트|어린이집|유치원|학교|종교|의료기관|목욕/;

async function get(params, label) {
  for (let t = 1; ; t++) {
    try {
      const q = new URLSearchParams({ serviceKey: KEY, type: 'json', ...params });
      const res = await fetch(`${BASE}?${q}`, { signal: AbortSignal.timeout(60000) });
      const txt = await res.text();
      if (params.pageIndex === 1 && ['A001', 'A003'].includes(params.instlPlaceCd)) console.log(`  응답 미리보기(${params.instlPlaceCd}, HTTP ${res.status}): ${txt.slice(0, 400).replace(/\s+/g, ' ')}`);
      if (txt.trimStart().startsWith('<')) throw new Error('API 오류: ' + (txt.match(/<returnAuthMsg>([^<]*)/)?.[1] || txt.match(/<errMsg>([^<]*)/)?.[1] || txt.slice(0, 150)));
      const j = JSON.parse(txt);
      const code = findKey(j, 'resultCode');
      if (code != null && !['00', '0', '000'].includes(String(code))) throw new Error(`API 오류 ${code}: ${findKey(j, 'resultMsg') ?? ''}`);
      let items = findKey(j, 'items'); if (items && !Array.isArray(items)) items = findKey(items, 'item') ?? [items];
      if (items && !Array.isArray(items)) items = [items];
      return { items: items || [], total: +(findKey(j, 'totalCount') ?? -1) };
    } catch (e) {
      if (t >= 5 || /SERVICE_KEY|NOT_REGISTERED|DEADLINE|ACCESS_DENIED|PERMISSION|등록되지|승인/i.test(e.message)) throw e;
      console.log(`  ${label} 재시도 ${t}/4: ${String(e.message).slice(0, 80)}`);
      await sleep((process.env.FAST ? 10 : 4000) * t);
    }
  }
}
const coord = o => {
  let lat = null, lng = null;
  for (const v of [o.lotCrtsVl, o.latCrtsVl]) { const n = parseFloat(v); if (n > 32 && n < 39.5) lat = n; else if (n > 124 && n < 132.5) lng = n; }
  return lat && lng ? { lat, lng } : { lat: null, lng: null };
};

async function play() {
  const out = [], seen = new Set(), kinds = {};
  // 설치장소 코드별로 받아요 (A001~A030). 코드 이름을 보고 공개된 곳만 남겨요
  for (let i = 1; i <= 30; i++) {
    const cd = 'A' + String(i).padStart(3, '0');
    let page = 1, got = 0, name = '';
    for (; page < 300; page++) {
      const r = await get({ pageIndex: page, recordCountPerPage: 1000, instlPlaceCd: cd }, `놀이시설 ${cd} ${page}쪽`);
      if (page === 1) { name = r.items[0]?.instlPlaceCdNm || ''; kinds[cd] = `${name || '-'} ${r.total}`; if (!r.items.length) break; if (!OPEN.test(name) || CLOSED.test(name)) break; }
      for (const o of r.items) {
        if (/폐쇄|미운영|중지/.test(o.operYnCdNm || '') || o.clsgYmd) continue;
        if (o.prvtPblcYnCdNm && /민간/.test(o.prvtPblcYnCdNm) && /공원/.test(name)) { /* 공원은 민간도 공개 */ }
        const id = o.pfctSn || o.pfctNm + o.ronaAddr; if (seen.has(id)) continue; seen.add(id);
        const c = coord(o); if (!c.lat) continue;
        out.push({ n: o.pfctNm || '놀이시설', a: [o.ronaAddr || o.lotnoAddr || '', o.ronaDaddr || ''].filter(Boolean).join(' '), p: '', h: '',
          x: [name, o.idrodrCdNm, /포함|X001/.test((o.wowaStylRideCdNm || '') + (o.wowaStylRideCd || '')) && !/미포함|X002/.test((o.wowaStylRideCdNm || '') + (o.wowaStylRideCd || '')) ? '물놀이 기구 있음' : '', o.exfcYn === 'Y' ? '우수 놀이시설' : ''].filter(Boolean).join(' · '), ...c });
        got++;
      }
      if (r.items.length < 1000) break;
      await sleep(120);
    }
    await sleep(120);
  }
  console.log('설치장소 코드:', JSON.stringify(kinds));
  return out;
}

async function main() {
  await mkdir(DIR, { recursive: true });
  if (!KEY) { console.log('DATA_GO_KR_KEY 없음'); return; }
  const status = await readJson('status-play.json', {});
  try {
    const rows = await play();
    if (!rows.length) throw new Error('0건이라 기존 데이터를 그대로 둬요');
    await writeJson('play.json', rows);
    Object.assign(status, { state: 'ok', count: rows.length, lastSync: kst(new Date()), lastError: undefined });
    console.log(`놀이시설 ${rows.length}곳`);
  } catch (e) {
    Object.assign(status, { state: 'error', lastError: String(e.message).slice(0, 200), tried: kst(new Date()) });
    console.log('놀이시설 실패 - ' + e.message);
  }
  await writeJson('status-play.json', status);
}
main();
