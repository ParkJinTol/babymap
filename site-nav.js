/* 사이트 메뉴 (아기랑 지도 ↔ 부부대공)
   두 사이트가 함께 쓰는 파일이에요. 메뉴에 항목을 추가하려면 아래 SITES에 한 줄 넣으면 돼요.
   사용법: <script src="/babymap/site-nav.js" defer></script> */
(function () {
  if (window.__siteNav) return; window.__siteNav = true;
  /* ----- 홈 화면에 추가 ----- */
  var deferred = null;
  var standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  var ua = navigator.userAgent;
  var isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isIOSSafari = isIOS && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|KAKAOTALK|NAVER|Instagram|FBAN/.test(ua);
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; refreshInstall(); });
  window.addEventListener('appinstalled', function () { deferred = null; standalone = true; refreshInstall(); });
  var SITES = [
    { name: '아기랑 지도', desc: '수유실·기저귀 교환대·소아과 지도', href: '/babymap/', icon: '/babymap/assets/icon-128.png' },
    { name: '부부대공', badge: 'beta', desc: '부부 공유 달력', href: '/uri-calendar/', icon: '/uri-calendar/icons/icon-192.png' }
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
    '.pjn-beta{display:inline-block;margin-left:6px;padding:0 6px;border:1px solid #2445c8;border-radius:999px;color:#2445c8;font:700 10px/16px system-ui,sans-serif;letter-spacing:.04em;text-transform:uppercase;vertical-align:2px}' +
    '.pjn-item b{display:block;font-size:16px}.pjn-item small{display:block;color:#6f6876;font-size:13px}' +
    '@media (prefers-reduced-motion:reduce){.pjn-panel,.pjn-dim{transition:none}}' +
    '.pjn-inst{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 12px;border-radius:17px;border:1.5px solid currentColor;background:transparent;color:inherit;font:600 13px/1 "Pretendard","Apple SD Gothic Neo",sans-serif;cursor:pointer;white-space:nowrap;flex:none;margin-left:auto}' +
    '.pjn-inst[hidden]{display:none}.pjn-inst svg{width:16px;height:16px}@media(max-width:380px){.pjn-inst .lb{display:none}.pjn-inst{padding:0 9px}}' +
    '.pjn-add{display:flex;align-items:center;justify-content:center;gap:8px;min-height:48px;border-radius:14px;border:0;background:#2b2630;color:#fff;font:600 15px/1.2 inherit;cursor:pointer;margin-top:8px}' +
    '.pjn-add[hidden]{display:none}' +
    '.pjn-links{margin-top:auto;padding:12px 6px 0;border-top:1px solid #ece4dc;display:flex;flex-direction:column}' +
    '.pjn-links a{display:flex;align-items:center;min-height:44px;color:#6f6876;font-size:14px;text-decoration:none;padding:0 4px;border-radius:10px}.pjn-links a:hover{background:#f6f1ec}' +
    '.pjn-ios{position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:10000;background:#fff;color:#2b2630;border-radius:18px;box-shadow:0 10px 40px rgba(0,0,0,.3);padding:18px 18px 14px;font:15px/1.55 "Pretendard","Apple SD Gothic Neo",sans-serif}' +
    '.pjn-ios b{display:block;font-size:17px;margin-bottom:6px}.pjn-ios ol{margin:0 0 10px;padding-left:20px}.pjn-ios .ic{display:inline-block;vertical-align:-3px;width:18px;height:18px}' +
    '.pjn-ios button{width:100%;min-height:44px;border-radius:12px;border:0;background:#f1ece7;color:#2b2630;font:600 15px/1 inherit;cursor:pointer}';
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
      return '<a class="pjn-item" href="' + s.href + '"' + (cur ? ' aria-current="page"' : '') + '><img src="' + s.icon + '" alt=""><span><b>' + s.name + (s.badge ? '<span class="pjn-beta">' + s.badge + '</span>' : '') + '</b><small>' + s.desc + '</small></span></a>';
    }).join('') + '<button type="button" class="pjn-add" hidden>＋ 이 사이트를 홈 화면에 추가</button>' +
    '<div class="pjn-links"><a href="/babymap/guide/">육아 외출 가이드</a><a href="/babymap/about.html">아기랑 지도 소개</a><a href="/babymap/privacy.html">개인정보처리방침</a></div></nav>';
  document.body.appendChild(wrap);
  var dim = wrap.querySelector('.pjn-dim'), panel = wrap.querySelector('.pjn-panel'), addBtn = wrap.querySelector('.pjn-add');
  var inst = document.createElement('button');
  inst.type = 'button'; inst.className = 'pjn-inst'; inst.hidden = true; inst.setAttribute('aria-label', '홈 화면에 추가');
  inst.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg><span class="lb">홈 화면에 추가</span>';
  function canInstall() { return !standalone; }   // 홈 화면 앱으로 연 게 아니면 항상 보여요
  function refreshInstall() { var ok = canInstall(); inst.hidden = !ok; addBtn.hidden = !ok; }
  var inApp = /KAKAOTALK|NAVER|Instagram|FBAN|FBAV|Line\/|DaumApps|everytimeApp|; wv\)/i.test(ua);
  var isSamsung = /SamsungBrowser/i.test(ua);
  function guide() {
    var share = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="#1a73e8" stroke-width="2" stroke-linecap="round"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5v10h14V11h-1"/></svg>';
    var B = function (s) { return '<b style="display:inline;font-size:inherit">' + s + '</b>'; };
    var steps;
    if (inApp) steps = '<li>지금은 앱 안의 브라우저라서 바로 추가할 수 없어요.</li><li>오른쪽 위(또는 아래) ' + B('⋮ / 공유') + ' 메뉴에서 ' + B(isIOS ? 'Safari로 열기' : '다른 브라우저로 열기') + '를 누르세요.</li><li>열린 화면에서 이 버튼을 다시 누르세요.</li>';
    else if (isIOS && !isIOSSafari) steps = '<li>아이폰은 ' + B('Safari') + '에서만 홈 화면에 추가할 수 있어요.</li><li>이 주소를 Safari로 열고 공유 버튼 ' + share + ' → ' + B('홈 화면에 추가') + '를 누르세요.</li>';
    else if (isIOS) steps = '<li>아래쪽(또는 주소창 옆) 공유 버튼 ' + share + ' 을 누르세요.</li><li>목록을 올려 ' + B('홈 화면에 추가') + '를 누르세요.</li><li>오른쪽 위 ' + B('추가') + '를 누르면 끝!</li>';
    else if (isSamsung) steps = '<li>아래쪽 ' + B('≡ 메뉴') + '를 누르세요.</li><li>' + B('현재 페이지 추가') + ' → ' + B('홈 화면') + '을 누르세요.</li>';
    else steps = '<li>오른쪽 위 ' + B('⋮') + ' 메뉴를 누르세요.</li><li>' + B('홈 화면에 추가') + ' 또는 ' + B('앱 설치') + '를 누르세요.</li><li>' + B('설치/추가') + '를 누르면 끝!</li>';
    var box = document.createElement('div'); box.className = 'pjn-ios'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', '홈 화면에 추가하는 방법');
    box.innerHTML = '<b>홈 화면에 추가하기</b><ol>' + steps + '</ol><button type="button">알겠어요</button>';
    document.body.appendChild(box); box.querySelector('button').focus();
    box.querySelector('button').addEventListener('click', function () { box.remove(); });
  }
  function doInstall() {
    if (deferred) { deferred.prompt(); deferred.userChoice.then(function () { deferred = null; refreshInstall(); }); }
    else guide();   // 브라우저가 바로 설치를 지원하지 않으면 방법을 안내
  }
  inst.addEventListener('click', doInstall);
  addBtn.addEventListener('click', function () { close(); doInstall(); });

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
    // '홈 화면에 추가'는 세 줄 메뉴 안에서만 보여요
  }
  place(); refreshInstall();
  // 로그인 후에 머리말이 나타나는 페이지(부부대공)도 따라가요
  if (header) new MutationObserver(place).observe(document.body, { attributes: true, subtree: true, attributeFilter: ['hidden'] });
})();
