# 대표 주소(parkjintol.github.io)의 첫 화면을 아기랑 지도와 똑같이 만들어요.
# 바로 넘어가는 빈 페이지 대신 지도 페이지 자체를 보여 줘서(애드센스 '이동 목적 화면' 문제 해결),
# <base href="/babymap/"> 덕분에 스크립트·데이터는 /babymap/ 것을 그대로 써요.
# 사용: python3 tools/make-root.py ../parkjintol.github.io   (아기랑 지도 index.html을 고친 뒤 다시 실행)
import sys, os, datetime
src = os.path.join(os.path.dirname(__file__), '..', 'index.html')
out = os.path.join(sys.argv[1] if len(sys.argv) > 1 else '../parkjintol.github.io', 'index.html')
v = datetime.datetime.now().strftime('%Y%m%d%H%M')
s = open(src, encoding='utf-8').read()
s = s.replace('<head>', '<head>\n<base href="/babymap/">', 1)
s = s.replace('<meta name="viewport"', '<link rel="canonical" href="https://parkjintol.github.io/">\n<meta name="viewport"', 1)
for f in ('config.js', 'app.js', 'site-nav.js'):
    s = s.replace(f'src="{f}"', f'src="{f}?v={v}"')
open(out, 'w', encoding='utf-8').write(s)
print('wrote', out)
