// 수유실 데이터를 모아 data/nurse.json 으로 저장해요.
// - 서울교통공사_편의시설위치정보 > 수유실 (공공데이터포털 키 DATA_GO_KR_KEY)
// - 한국도로공사 고속도로 휴게소 편의시설 (한국도로공사 데이터포털 키 EX_API_KEY, 있을 때만)
// 두 데이터 모두 좌표가 없어서 'q'(장소 검색어)를 넣어 두고, 화면에서 지금 보는 지역만 카카오 장소 검색으로 위치를 찾아요.
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const KEY = (process.env.DATA_GO_KR_KEY || '').trim();
const EX_KEY = (process.env.EX_API_KEY || '').trim();
const DIR = new URL('../data/', import.meta.url);
const METRO = process.env.METRO_BASE || 'https://apis.data.go.kr/B553766/facility/getFcNrsrm';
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
  for (let page = 1; page < 30; page++) {
    const q = new URLSearchParams({ key: EX_KEY, type: 'json', numOfRows: 100, pageNo: page });
    const j = await getJson(`${EX}?${q}`, `휴게소 ${page}쪽`);
    const items = findArray(j) || [];
    if (page === 1) console.log(`휴게소 편의시설: 항목: ${items[0] ? Object.keys(items[0]).join(', ') : '-'}`);
    for (const o of items) {
      if (!/수유/.test(JSON.stringify(o))) continue;              // 수유실 정보가 있는 휴게소만
      const name = pick(o, [/serviceAreaName|unitName|휴게소명/i]);
      if (!name) continue;
      const nm = /휴게소$/.test(name) ? name : name + '휴게소';
      const dir = pick(o, [/direction|방향/i]), route = pick(o, [/routeName|노선/i]);
      out.push({ n: `${nm}${dir ? ' (' + dir + ')' : ''} 수유실`, a: [route, dir].filter(Boolean).join(' · '), p: pick(o, [/telNo|tel|전화/i]), h: '', x: '휴게소 내 수유실', lat: null, lng: null, q: `${nm}${dir ? ' ' + dir : ''}`, area: 'all' });
    }
    if (items.length < 100) break;
    await sleep(150);
  }
  const seen = new Set();
  return out.filter(r => !seen.has(r.n) && seen.add(r.n));
}

async function main() {
  await mkdir(DIR, { recursive: true });
  const status = await readJson('status-nurse.json', {});
  const prev = await readJson('nurse.json', []);
  const parts = { metro: prev.filter(r => r.area === 'seoul'), ex: prev.filter(r => r.area === 'all') };
  const jobs = [];
  if (KEY) jobs.push(['metro', metro]);
  if (EX_KEY) jobs.push(['ex', highway]); else status.ex = { state: 'nokey' };
  for (const [name, fn] of jobs) {
    try {
      const rows = await fn();
      if (!rows.length) throw new Error('0건이라 기존 데이터를 그대로 둬요');
      parts[name] = rows;
      status[name] = { state: 'ok', count: rows.length, lastSync: kst(new Date()) };
      console.log(`${name}: ${rows.length}곳`);
    } catch (e) {
      status[name] = { ...(status[name] || {}), state: 'error', lastError: String(e.message).slice(0, 200), tried: kst(new Date()) };
      console.log(`${name}: 실패 - ${e.message}`);
    }
  }
  const all = [...parts.metro, ...parts.ex];
  if (all.length) await writeJson('nurse.json', all);
  await writeJson('status-nurse.json', status);
}
main();
