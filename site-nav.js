/* 사이트 메뉴 (아기랑 지도 ↔ 우리 달력)
   두 사이트가 함께 쓰는 파일이에요. 메뉴에 항목을 추가하려면 아래 SITES에 한 줄 넣으면 돼요.
   사용법: <script src="/babymap/site-nav.js" defer></script> */
(function () {
  if (window.__siteNav) return; window.__siteNav = true;
  var SITES = [
    { name: '아기랑 지도', desc: '수유실·기저귀 교환대·소아과 지도', href: '/babymap/', icon: '/babymap/assets/icon-128.png' },
    { name: '우리 달력', desc: '부부 공유 달력', href: '/uri-calendar/', icon: '/uri-calendar/icons/icon-192.png' }
  ];
  var here = location.pathname;
  var css = '' +
    '.pjn-btn{display:inline-grid;place-items:center;width:40px;height:40px;flex:none;border:0;border-radius:10px;background:transparent;color:inherit;cursor:pointer;padding:0}' +
    '.pjn-btn:hover{background:rgba(127,127,127,.15)}.pjn-btn:focus-visible{outline:3px solid #f2a900;outline-offset:2px}' +
    '.pjn-btn span{display:block;width:20px;height:2px;border-radius:2px;background:currentColor;box-shadow:0 -6px 0 currentColor,0 6px 0 currentColor}' +
    '.pjn-float{position:fixed;top:calc(10px + env(safe-area-inset-top));left:10px;z-index:9998;background:#fff;color:#2b2630;box-shadow:0 2px 8px rgba(0,0,0,.2)}' +
    '.pjn-dim{position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:9998;opacity:0;transition:opacity .2s}' +
    '.pjn-panel{position:fixed;top:0;left:0;bottom:0;width:min(300px,85vw);background:#fff;color:#2b2630;z-index:9999;box-shadow:4px 0 24px rgba(0,0,0,.2);transform:translateX(-102%);transition:transform .22s ease;padding:calc(16px + env(safe-area-inset-top)) 14px 16px;display:flex;flex-direction:column;gap:6px;font:16px/1.4 "Pretendard","Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",sans-serif}' +
    '.pjn-open .pjn-panel{transform:none}.pjn-open .pjn-dim{opacity:1}' +
    '.pjn-head{display:flex;align-items:center;justify-content:space-between;margin:0 4px 8px;font-weight:700;color:#6f6876;font-size:14px}' +
    '.pjn-x{width:40px;height:40px;border:0;background:none;font-size:22px;color:#6f6876;cursor:pointer;border-radius:10px}' +
    '.pjn-item{display:flex;align-items:center;gap:12px;padding:10px;border-radius:14px;text-decoration:none;color:inherit;min-height:56px}' +
    '.pjn-item:hover{background:#f6f1ec}.pjn-item[aria-current=page]{background:#fdeceb}' +
    '.pjn-item img{width:40px;height:40px;border-radius:10px;flex:none}' +
    '.pjn-item b{display:block;font-size:16px}.pjn-item small{display:block;color:#6f6876;font-size:13px}' +
    '@media (prefers-reduced-motion:reduce){.pjn-panel,.pjn-dim{transition:none}}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  var btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'pjn-btn'; btn.setAttribute('aria-label', '메뉴 열기');
  btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'pjn-panel');
  btn.innerHTML = '<span></span>';

  var wrap = document.createElement('div');
  wrap.innerHTML = '<div class="pjn-dim" hidden></div><nav class="pjn-panel" id="pjn-panel" aria-label="사이트 메뉴" hidden>' +
    '<div class="pjn-head">바로가기<button type="button" class="pjn-x" aria-label="메뉴 닫기">×</button></div>' +
    SITES.map(function (s) {
      var cur = here.indexOf(s.href) === 0;
      return '<a class="pjn-item" href="' + s.href + '"' + (cur ? ' aria-current="page"' : '') + '><img src="' + s.icon + '" alt=""><span><b>' + s.name + '</b><small>' + s.desc + '</small></span></a>';
    }).join('') + '</nav>';
  document.body.appendChild(wrap);
  var dim = wrap.querySelector('.pjn-dim'), panel = wrap.querySelector('.pjn-panel');

  function open() { dim.hidden = panel.hidden = false; requestAnimationFrame(function () { document.documentElement.classList.add('pjn-open'); }); btn.setAttribute('aria-expanded', 'true'); panel.querySelector('a').focus(); }
  function close() { document.documentElement.classList.remove('pjn-open'); btn.setAttribute('aria-expanded', 'false'); setTimeout(function () { dim.hidden = panel.hidden = true; }, 220); btn.focus(); }
  btn.addEventListener('click', open);
  dim.addEventListener('click', close);
  wrap.querySelector('.pjn-x').addEventListener('click', close);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') close(); });

  // 머리말(헤더) 맨 앞에 버튼을 넣고, 머리말이 없으면 화면 왼쪽 위에 띄워요
  var header = document.querySelector('header.top') || document.querySelector('body > header') || document.querySelector('header');
  function place() {
    var hiddenHeader = !header || header.closest('[hidden]');
    if (hiddenHeader) { btn.classList.add('pjn-float'); if (btn.parentNode !== document.body) document.body.appendChild(btn); }
    else { btn.classList.remove('pjn-float'); if (btn.parentNode !== header) header.insertBefore(btn, header.firstChild); }
  }
  place();
  // 로그인 후에 머리말이 나타나는 페이지(우리 달력)도 따라가요
  if (header) new MutationObserver(place).observe(document.body, { attributes: true, subtree: true, attributeFilter: ['hidden'] });
})();
