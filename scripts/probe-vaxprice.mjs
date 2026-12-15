// 심평원 비급여 API 매개변수 확인용 (한 번만 씀)
const KEY = (process.env.DATA_GO_KR_KEY || '').trim();
const U = 'https://apis.data.go.kr/B551182/nonPaymentDamtInfoService/getNonPaymentItemHospList2';
for (const extra of [{}, { sidoCd: '110000' }, { sidoCd: '11' }, { sidoCdNm: '서울' }, { yadmNm: '' }]) {
  const q = new URLSearchParams({ serviceKey: KEY, pageNo: 1, numOfRows: 2, itemCd: '1991C060', ...extra });
  const t = Date.now();
  try { const r = await fetch(`${U}?${q}`, { signal: AbortSignal.timeout(150000) }); const x = await r.text();
    console.log(JSON.stringify(extra), r.status, ((Date.now() - t) / 1000).toFixed(1) + 's', x.replace(/\s+/g, ' ').slice(0, 700));
  } catch (e) { console.log(JSON.stringify(extra), 'ERR', e.message); }
}
