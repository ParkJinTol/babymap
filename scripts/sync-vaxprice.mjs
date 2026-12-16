// 독감(인플루엔자)·백일해(Tdap) 예방접종 가격 — 건강보험심사평가원 비급여진료비정보조회서비스
// 출처 표시 필수(공공누리 제1유형): 앱 화면과 데이터 파일에 "건강보험심사평가원" 출처를 함께 적어요.
// 병원 위치는 같은 심평원의 병원정보서비스(getHospBasisList)에서 요양기호(ykiho)로 맞춰요. 일주일에 한 번만 받아요.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const KEY = (process.env.DATA_GO_KR_KEY || '').trim();
const BASE = 'https://apis.data.go.kr/B551182/nonPaymentDamtInfoService';
const HOSP = 'https://apis.data.go.kr/B551182/hospInfoServicev2/getHospBasisList';
// 지금은 서울만 받아요 (SIDO=전국 이면 전체). 서울 시도코드 110000
const SIDO = process.env.SIDO || '110000', SIDO_NM = SIDO === '110000' ? '서울' : '';
const area = SIDO === '전국' ? {} : { sidoCd: SIDO };
const OUT = 'data/vaxprice.json', STATUS = 'data/status-vaxprice.json';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const status = o => writeFileSync(STATUS, JSON.stringify({ ...o, at: Date.now() }));
if (!KEY) { console.log('키 없음'); process.exit(0); }
const prevAt = existsSync(STATUS) ? (JSON.parse(readFileSync(STATUS, 'utf8') || '{}').state === 'ok' ? JSON.parse(readFileSync(STATUS, 'utf8')).at : 0) : 0;
if (existsSync(OUT) && Date.now() - prevAt < 6.5 * 86400e3 && !process.env.FORCE) { console.log('최근에 받았어요 — 건너뜀'); process.exit(0); }

function parse(txt) {
  const items = [...txt.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m => { const o = {}; for (const f of m[1].matchAll(/<([A-Za-z0-9_]+)>([\s\S]*?)<\/\1>/g)) o[f[1]] = f[2].replace(/<!\[CDATA\[|\]\]>/g, '').trim(); return o; });
  return { items, total: +(txt.match(/<totalCount>(\d+)<\/totalCount>/)?.[1] ?? -1), code: txt.match(/<resultCode>([^<]*)<\/resultCode>/)?.[1], msg: txt.match(/<(?:resultMsg|returnAuthMsg|errMsg)>([^<]*)</)?.[1] || '' };
}
async function call(url, params, tries = 4) {
  for (let t = 1; ; t++) {
    try {
      const r = await fetch(`${url}?${new URLSearchParams({ serviceKey: KEY, ...params })}`, { signal: AbortSignal.timeout(+process.env.TIMEOUT_MS || 150000) });
      const txt = await r.text(); const p = parse(txt);
      if (!r.ok || (p.code && !['00', '0'].includes(p.code))) throw Object.assign(new Error(`${r.status} ${p.code || ''} ${p.msg || txt.slice(0, 80)}`), { http: r.status, body: txt.slice(0, 200) });
      return p;
    } catch (e) { if (t >= tries || e.http === 404 || /SERVICE_KEY|ACCESS_DENIED|NOT_REGISTERED|PERMISSION/.test(e.message)) throw e; await sleep(4000 * t); }
  }
}
// 오퍼레이션 이름은 문서에 따로 안 나와서, 알려진 이름 후보를 차례로 시도해요
async function firstOk(names, params) {
  let last;
  for (const n of names) { try { const p = await call(`${BASE}/${n}`, params, 2); console.log(`  사용: ${n}`); return [n, p]; } catch (e) { last = e; console.log(`  ${n}: ${String(e.message).slice(0, 60)}`); } }
  throw last;
}
try {
  console.log('비급여 항목 코드 찾기');
  const [codeOp] = await firstOk(['getNonPaymentItemCodeList2', 'getNonPaymentItemCodeList', 'getNonPaymentItemCdList'], { pageNo: 1, numOfRows: 10 });
  const codes = [];
  for (let page = 1; page < 40; page++) {
    const p = await call(`${BASE}/${codeOp}`, { pageNo: page, numOfRows: 500 });
    codes.push(...p.items); if (!p.items.length || codes.length >= p.total) break;
  }
  const pick = re => codes.filter(c => re.test(String(c.npayKorNm || '').trim()));
  // 예방접종료 항목만 (b형헤모필루스인플루엔자·인플루엔자 검사료는 빼요)
  // 일반 코드 2개만 받아요 (제품별 코드는 빼요)
  const FLU = codes.filter(c => c.npayCd === '1991C060'), TDAP = codes.filter(c => c.npayCd === '1991C100');
  if (!FLU.length) FLU.push({ npayCd: '1991C060', npayKorNm: '예방접종료/인플루엔자(독감)' });
  if (!TDAP.length) TDAP.push({ npayCd: '1991C100', npayKorNm: '예방접종료/Tdap' });
  console.log(`항목 ${codes.length}개 중 독감 ${FLU.length}개, 백일해 ${TDAP.length}개:`, [...FLU, ...TDAP].map(c => `${c.npayCd} ${c.npayKorNm}`).join(' / '));
  if (!FLU.length && !TDAP.length) throw new Error('독감·백일해 항목 코드를 찾지 못했어요');

  console.log('병원별 가격 받기');
  // 병원별 가격 오퍼레이션 (느려서 넉넉히 기다려요)
  const sumOp = 'getNonPaymentItemHospList2';
  // 심평원 호출이 느려서 항목마다 최대 MAX_PAGES쪽(쪽당 ROWS건)만 받아요
  const ROWS = +process.env.ROWS || 500, MAX_PAGES = +process.env.MAX_PAGES || 4;
  const T0 = Date.now(), BUDGET = 15 * 60e3; let cut = false;
  // 항목 코드 매개변수 이름을 확인해요 (0건이면 다른 이름으로)
  let PARAM = 'itemCd';
  for (const name of ['itemCd', 'npayCd', 'mdivCd']) {
    try {
      const r = await fetch(`${BASE}/${sumOp}?${new URLSearchParams({ serviceKey: KEY, pageNo: 1, numOfRows: 2, [name]: FLU[0].npayCd, ...area })}`, { signal: AbortSignal.timeout(150000) });
      const x = await r.text(); const p = parse(x);
      console.log(`  매개변수 ${name}: ${p.total}건`, x.replace(/\s+/g, ' ').slice(0, 400));
      if (p.total > 0) { PARAM = name; break; }
    } catch (e) { console.log(`  매개변수 ${name}: ${e.message}`); }
  }
  const byHosp = new Map();
  let fails = 0;
  for (const [kind, list] of [['flu', FLU], ['tdap', TDAP]]) for (const c of list) {
    for (let page = 1; page <= MAX_PAGES; page++) {
      if (Date.now() - T0 > BUDGET) { cut = true; break; }
      let p;
      try { p = await call(`${BASE}/${sumOp}`, { pageNo: page, numOfRows: ROWS, [PARAM]: c.npayCd, ...area }, 3); }
      catch (e) { fails++; console.log(`  ${c.npayCd} ${page}쪽 건너뜀: ${String(e.message).slice(0, 60)}`); if (fails > 30) throw e; if (page === 1) break; continue; }
      if (page === 1) console.log(`  ${c.npayCd}: ${p.total}건`);
      for (const o of p.items) {
        if (SIDO_NM && o.sidoCdNm && !o.sidoCdNm.includes(SIDO_NM)) continue;
        const lo = +o.minPrc || +o.curAmt || 0, hi = +o.maxPrc || lo; if (!o.ykiho || !lo) continue;
        const h = byHosp.get(o.ykiho) || { n: o.yadmNm, a: `${o.sidoCdNm || ''} ${o.sgguCdNm || ''}`.trim(), cl: o.clCdNm || '', d: '' };
        const cur = h[kind]; h[kind] = cur ? [Math.min(cur[0], lo), Math.max(cur[1], hi)] : [lo, hi];
        if ((o.adtFrDd || '') > h.d) h.d = o.adtFrDd || '';
        byHosp.set(o.ykiho, h);
      }
      if (!p.items.length || page * ROWS >= p.total) break;
      await sleep(200);
    }
  }
  console.log(`가격이 있는 병원 ${byHosp.size}곳 (건너뛴 쪽 ${fails}${cut ? ', 시간이 넘어 일부만' : ''})`);

  console.log('병원 위치 맞추기');
  let matched = 0;
  for (let page = 1; page < 120 && matched < byHosp.size; page++) {
    const p = await call(HOSP, { pageNo: page, numOfRows: 1000, ...area });
    for (const o of p.items) { const h = byHosp.get(o.ykiho); if (h && !h.lat) { h.lat = +(+o.YPos).toFixed(6); h.lng = +(+o.XPos).toFixed(6); h.a = o.addr || h.a; h.p = o.telno || ''; matched++; } }
    if (!p.items.length || page * 1000 >= p.total) break;
    await sleep(150);
  }
  const out = [...byHosp.values()].filter(h => h.lat && h.lng).map(h => ({ n: h.n, a: h.a, p: h.p || '', h: '', x: h.cl, lat: h.lat, lng: h.lng, flu: h.flu || null, tdap: h.tdap || null, d: h.d }));
  if (out.length < 5) throw new Error(`위치를 맞춘 병원이 너무 적어요 (${out.length})`);
  writeFileSync(OUT, JSON.stringify({ source: '건강보험심사평가원 비급여진료비정보 (공공누리 제1유형: 출처표시)', updated: new Date().toISOString().slice(0, 10), items: out }));
  status({ state: 'ok', count: out.length, flu: out.filter(o => o.flu).length, tdap: out.filter(o => o.tdap).length });
  console.log(`저장 ${out.length}곳 (독감 ${out.filter(o => o.flu).length}, 백일해 ${out.filter(o => o.tdap).length})`);
} catch (e) {
  console.log('실패:', String(e.message).slice(0, 200));
  status({ state: 'error', lastError: String(e.message).slice(0, 200) });
}
