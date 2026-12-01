// 공공데이터포털 '행정안전부_공중화장실정보 조회서비스'에서 기저귀 교환대가 있는 화장실을 받아
// data/toilets.json 으로 저장해요. GitHub Actions가 6시간마다 실행해요.
// - 처음(또는 7일마다)에는 전체를 받고, 그 사이에는 마지막 실행 이후 바뀐 데이터만 받아요.
// - 인증키는 환경변수 DATA_GO_KR_KEY (GitHub Secrets) 에서 읽어요.
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const KEY = (process.env.DATA_GO_KR_KEY || '').trim();
const BASE = process.env.API_BASE || 'https://apis.data.go.kr/1741000/public_restroom_info_v2/info_v2';
const DIR = new URL('../data/', import.meta.url);
const FULL_EVERY_DAYS = 7;

const readJson = async (name, fallback) => { try { return JSON.parse(await readFile(new URL(name, DIR), 'utf8')); } catch { return fallback; } };
const writeJson = (name, obj) => writeFile(new URL(name, DIR), JSON.stringify(obj));
const stamp = d => d.toISOString().replace(/[-:T]/g, '').slice(0, 14); // UTC yyyyMMddHHmmss
const kstStamp = d => stamp(new Date(d.getTime() + 9 * 3600e3));

// 응답 안에서 항목 배열과 전체 건수 찾기 (응답 구조가 바뀌어도 동작하도록)
function findItems(o) {
  if (Array.isArray(o)) return o.length && typeof o[0] === 'object' ? o : null;
  if (o && typeof o === 'object') {
    for (const [k, v] of Object.entries(o)) {
      if (k === 'item' && v && typeof v === 'object' && !Array.isArray(v)) return [v];
      const r = findItems(v); if (r) return r;
    }
  }
  return null;
}
function findKey(o, key) {
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) {
    if (k === key) return v;
    const r = findKey(v, key); if (r !== undefined) return r;
  }
  return undefined;
}
function findTotal(o) {
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) {
    if (k === 'totalCount') return +v;
    const r = findTotal(v); if (r >= 0) return r;
  }
  return -1;
}
async function getPage(page, extra) {
  const url = `${BASE}?serviceKey=${encodeURIComponent(KEY)}&pageNo=${page}&numOfRows=100&returnType=json${extra}`;
  for (let t = 1; ; t++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
      const txt = await res.text();
      if (txt.trimStart().startsWith('<')) throw new Error('API 오류: ' + txt.slice(0, 300));
      const j = JSON.parse(txt);
      const code = findKey(j, 'resultCode'), msg = findKey(j, 'resultMsg');
      if (page === 1) { const it = findItems(j); console.log('응답 항목 이름:', it && it[0] ? Object.keys(it[0]).join(', ') : txt.slice(0, 400)); }
      if (code != null && !['00', '0', 'INFO-000', 'NORMAL_SERVICE'].includes(String(code))) throw new Error(`API 오류 ${code}: ${msg ?? ''}`);
      const err = findKey(j, 'errMsg'); if (err) throw new Error(`API 오류: ${err} ${findKey(j, 'returnAuthMsg') ?? ''}`);
      return j;
    } catch (e) {
      const fatal = /SERVICE_KEY|NOT_REGISTERED|DEADLINE|ACCESS_DENIED|PERMISSION|LIMITED_NUMBER/i.test(e.message);
      if (t >= 6 || fatal) throw e;
      console.log(`  ${page}쪽 재시도 ${t}/5: ${String(e.message).slice(0, 80)}`);
      await new Promise(r => setTimeout(r, (process.env.FAST ? 10 : 5000) * t));
    }
  }
}

// 항목 이름은 공식 문서에 없어서, 이름 패턴으로 찾아요
const pick = (o, res) => { const ks = Object.keys(o); for (const r of res) { const k = ks.find(k => r.test(k)); if (k && o[k] != null && String(o[k]).trim() !== '') return String(o[k]).trim(); } return ''; };
const diaperKey = o => Object.keys(o).find(k => /DIAP|기저귀/i.test(k) && !/PLC|LOC|PSTN|장소|위치/i.test(k));
const hasDiaper = v => /^\s*(Y|O|1|있|유|설치)/i.test(String(v ?? ''));
function compact(o) {
  const lat = parseFloat(pick(o, [/WGS84.*(LAT|위도)/i, /^LAT$|_LAT$|위도/i]));
  const lng = parseFloat(pick(o, [/WGS84.*(LOT|LON|경도)/i, /^(LOT|LON|LNG)$|_(LOT|LON|LNG)$|경도/i]));
  return {
    n: pick(o, [/RSTRM_NM|TOILET_NM|화장실명/i, /^(?!.*ADDR).*_NM$/i]) || '공중화장실',
    a: pick(o, [/ROAD_NM_ADDR|도로명/i, /LOTNO_ADDR|지번/i, /ADDR|주소/i]),
    h: (() => { const v = pick(o, [/OPN_HR_DTL|개방시간상세/i, /OPN.*(HR|HOUR|TM|TIME)|개방시간/i]); return /^\d+$/.test(v) ? '' : v; })(),
    p: pick(o, [/TELNO|TEL|전화/i]),
    x: pick(o, [/DIAP.*(PLC|LOC|PSTN)|기저귀.*(장소|위치)/i]),
    lat: lat > 32 && lat < 39.5 ? lat : null,
    lng: lng > 124 && lng < 132.5 ? lng : null
  };
}
const rowKey = o => {
  const id = Object.keys(o).find(k => /MNG_NO|MNGNO|_ID$|관리번호/i.test(k));
  if (id && o[id]) return String(o[id]);
  return Object.keys(o).filter(k => /NM|ADDR|명|주소/i.test(k)).map(k => String(o[k])).join('|');
};

async function main() {
  await mkdir(DIR, { recursive: true });
  if (!KEY) { console.log('DATA_GO_KR_KEY 가 없어서 건너뜀'); await writeJson('status.json', { state: 'nokey' }); return; }

  const now = new Date();
  const meta = await readJson('meta.json', {});
  const resuming = !!meta.resumePage;                     // 지난번 전체 다운로드가 중간에 끊겼으면 이어서
  const full = resuming || !meta.lastFull || (now - new Date(meta.lastFull)) > FULL_EVERY_DAYS * 86400e3;
  const store = (full && !resuming) ? {} : await readJson('toilets-store.json', {});
  // 조회 조건은 한국시간 기준 yyyyMMddHHmmss (조금 겹치게 1시간 앞에서부터)
  const extra = full ? '' : `&${encodeURIComponent('cond[DAT_UPDT_PNT::GTE]')}=${kstStamp(new Date(new Date(meta.lastSync) - 3600e3))}`;

  let page = resuming ? meta.resumePage : 1, got = resuming ? (meta.resumeGot || 0) : 0, total = -1, changed = 0, fields = null, dk = null;
  if (resuming) console.log(`지난번에 끊긴 ${page}쪽부터 이어서 받아요`);
  for (;;) {
    let j;
    try { j = await getPage(page, extra); }
    catch (e) {
      if (full && !/SERVICE_KEY|NOT_REGISTERED|DEADLINE|ACCESS_DENIED|PERMISSION/i.test(e.message)) {
        // 받은 데까지 저장해 두고 다음 실행 때 이어서 받기
        await writeJson('toilets-store.json', store);
        await writeJson('toilets.json', Object.values(store));
        await writeJson('meta.json', { ...meta, resumePage: page, resumeGot: got, resumeStarted: meta.resumeStarted || now.toISOString() });
        await writeJson('status.json', { state: 'partial', lastSync: kstStamp(now), count: Object.keys(store).length, received: got, total, lastError: String(e.message).slice(0, 200) });
        console.log(`중간 저장: ${got}건까지 받음, 다음 실행 때 ${page}쪽부터 이어서 받아요`);
        return;
      }
      throw e;
    }
    if (total < 0) total = findTotal(j);
    const items = findItems(j);
    if (!items || !items.length) break;
    for (const it of items) {
      if (!fields) fields = Object.keys(it);
      const k = rowKey(it);
      const d = diaperKey(it); if (d) dk = d;
      if (d && !hasDiaper(it[d])) { delete store[k]; continue; }
      store[k] = compact(it); changed++;
    }
    got += items.length;
    if (page % 50 === 0) console.log(`${got} / ${total}`);
    if (total >= 0 && got >= total) break;
    await new Promise(r => setTimeout(r, 150));
    if (page > 2000) break;
    page++;
  }

  if (full && got === 0) throw new Error('받은 데이터가 0건이에요. 인증키 승인·활성화 상태를 확인해 주세요. (기존 데이터는 그대로 둠)');
  const list = Object.values(store);
  await writeJson('toilets-store.json', store);
  await writeJson('toilets.json', list);
  await writeJson('meta.json', { lastSync: (meta.resumeStarted && full) ? meta.resumeStarted : now.toISOString(), lastFull: full ? now.toISOString() : meta.lastFull });
  await writeJson('status.json', {
    state: 'ok', lastSync: kstStamp(now), mode: full ? 'full' : 'update',
    count: list.length, received: got, changed, diaperField: dk || '', fields: fields || []
  });
  console.log(`완료: ${full ? '전체' : '변경분'} ${got}건 받음, 저장 ${list.length}곳, 기저귀 항목: ${dk || '없음'}`);
  if (fields) console.log('응답 항목:', fields.join(', '));
}
main().catch(async e => {
  console.error(e);
  try { await writeJson('status.json', { ...(await readJson('status.json', {})), state: 'error', lastError: String(e.message || e).slice(0, 300) }); } catch {}
  process.exit(1);
});
