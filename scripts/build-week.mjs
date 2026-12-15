// 일정을 글로 된 페이지로 만든다. 검색엔진이 스크립트 없이 읽을 수 있게 하기 위한 것.
// - week.html(오늘부터 7일), month.html(이번 달 남은 날), next-month.html(다음 달 전체)
// - 출력이 docs/week.html 이면 같은 폴더의 index.html 안 일정 목록(스크립트가 그리기 전 원본)과 sitemap.xml 도 함께 고친다
// 사용: node scripts/build-week.mjs [출력 파일] [기준 날짜]   (기본: preview/week.html, 한국 시간 오늘)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const U = (p) => fileURLToPath(new URL(p, import.meta.url));
const out = process.argv[2] || U('../preview/week.html');
const today = process.argv[3] || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
const BASE = 'https://eunooland.github.io';

const rd = (f) => JSON.parse(fs.readFileSync(U('../docs/data/' + f), 'utf8'));
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dow = (s) => new Date(s + 'T00:00:00Z').getUTCDay();
const dir = path.dirname(path.resolve(out));
const ym = (n) => { const d = new Date(today.slice(0, 7) + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
const daysFrom = (a, b) => { const l = []; for (let d = a; d <= b; d = addDays(d, 1)) l.push(d); return l; };

// 달력(docs/index.html)과 같은 판정 규칙
const on = (x, d) => (x.days ? x.days.includes(d) : d >= x.start && d <= x.end && !(x.closed && x.closed.includes(dow(d))));
// 시간 칸이 "일·토요일 1회 …"처럼 요일로 시작하면 그 요일에만 열린다
const openOn = (x, d) => { const m = String(x.time || '').match(/^((?:[일월화수목금토]·)*[일월화수목금토])요일/); return !m || m[1].split('·').includes('일월화수목금토'[dow(d)]); };
const span = (x) =>(x.days ? x.days.length : (new Date(x.end) - new Date(x.start)) / 864e5 + 1);
const isLongEvent = (x) => !x.days && span(x) > 14;
const isAlways = (x) => !x.days && (new Date(x.end) - new Date(x.start)) / 864e5 > 31;
const isFree = (f) => { f = String(f || '').trim(); return f.startsWith('무료') && !/유료|재료비|여부|미확인|미기재/.test(f); };
function guOf(p = '') {
  const m = p.match(/울주|중구|남구|동구|북구/); if (m) return m[0];
  if (/외고산|옹기|대곡|암각화|언양|온양|범서|서생/.test(p)) return '울주';
  if (/장생포|울산박물관/.test(p)) return '남구';
  if (/현대예술관|HD아트센터/.test(p)) return '동구';
  if (/성남동|구강서원|외솔|시립미술관/.test(p)) return '중구';
  return '';
}
function venue(p = '') {
  p = p.replace(/\(지번주소\)\s*/, '');
  const m = p.match(/\(\s*([^()]*[가-힣A-Za-z][^()]*?)\s*\)/);
  if (m && m.index > 8) return m[1].trim();
  const i = p.indexOf(',');
  if (i > -1 && /^울산.*\d/.test(p.slice(0, i))) {
    const r = p.slice(i + 1).replace(/^[\s.,]+|[\s.,]+$/g, '');
    if (r && !/^(지하\s*)?[B\d]+층?$/.test(r)) return r;
  }
  return p.replace(/[\s.,]+$/, '');
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const href = (u) => { if (!/^https?:\/\//.test(u || '')) return ''; try { u = encodeURI(decodeURI(u)); } catch {} return esc(u); };
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trim() + '…' : s);
const m_ = (s) => +s.slice(5, 7);
const d_ = (s) => +s.slice(8);
const day = (s) => `${m_(s)}월 ${d_(s)}일(${'일월화수목금토'[dow(s)]})`;
const dot = (s) => `${m_(s)}.${d_(s)}`;
const range = (a, b) => `${m_(a)}월 ${d_(a)}일~${m_(a) === m_(b) ? '' : m_(b) + '월 '}${d_(b)}일`;

function when(x, hit, last, isWeek) {
  let t;
  if (isWeek && hit.length === 7) t = '이번 주 매일';
  else if (hit.length >= 3 && hit.every((d, i) => i === 0 || d === addDays(hit[i - 1], 1))) t = `${day(hit[0])}~${day(hit.at(-1))}`;
  else if (hit.length > 6) t = `${day(hit[0])}~${day(hit.at(-1))} 중 ${hit.length}일`;
  else t = hit.map(day).join('·');
  const end = x.days ? x.days.at(-1) : x.end;
  if (end > last) t += ` (${dot(end)}까지)`;
  return t;
}

const SOURCE = [
  ...rd('events.json').map((x) => ({ x, k: x.cat, long: isLongEvent(x) })),
  ...rd('experiences.json').map((x) => ({ x, k: 'exp', long: isAlways(x) })),
];
const pick = (days) => SOURCE.map((o) => ({ ...o, hit: days.filter((d) => on(o.x, d) && openOn(o.x, d)) })).filter((o) => o.hit.length);
const byDate = (a, b) => a.hit[0].localeCompare(b.hit[0]) || String(a.x.time).localeCompare(String(b.x.time));

const SECTIONS = [['event', '행사·축제'], ['exp', '체험'], ['exhib', '전시'], ['perf', '공연']];

function links(o) {
  const { x } = o;
  const list = [];
  const apply = o.k === 'exp' ? href(x.apply) : '';
  const src = href(x.src);
  if (apply) list.push(`<a href="${apply}" target="_blank" rel="noopener">신청</a>`);
  if (src && src !== apply) list.push(`<a href="${src}" target="_blank" rel="noopener">원문</a>`);
  const v = venue(x.place);
  if (v) list.push(`<a href="https://map.naver.com/p/search/${encodeURIComponent('울산 ' + v)}" target="_blank" rel="noopener">지도</a>`);
  return list.join('');
}

function item(o, last, isWeek) {
  const { x } = o;
  const gu = guOf(x.place);
  const fee = isFree(x.fee) ? '무료' : x.fee && !/미기재|미확인/.test(x.fee) ? cut(x.fee, 40) : '';
  const time = x.time && !/미확인|미기재|원문 확인/.test(x.time) ? cut(x.time, 40) : '';
  const lines = [
    `<p class="when">${esc(when(x, o.hit, last, isWeek))}${time ? ` <span>${esc(time)}</span>` : ''}</p>`,
    `<p>${esc([gu === '울주' ? '울주군' : gu, venue(x.place), fee].filter(Boolean).join(' · '))}</p>`,
  ];
  if (o.k === 'exp') {
    const info = [x.ages?.length ? '대상 ' + x.ages.join('·') : '', x.deadline ? cut(x.deadline, 60) : ''].filter(Boolean);
    if (info.length) lines.push(`<p>${esc(info.join(' / '))}</p>`);
  }
  return `  <article class="card item" id="e${x.id}">\n    <h3>${esc(x.title)}</h3>\n    ${lines.join('\n    ')}\n    <div class="links">${links(o)}</div>\n  </article>`;
}

// 검색엔진용 행사 정보(schema.org Event). 확인된 값만 넣고, 모르는 값은 뺀다
function eventData(o, url) {
  const { x } = o;
  const end = x.days ? x.days.at(-1) : x.end;
  const one = (x.days ? x.days.length : span(x)) === 1;
  const t = one && String(x.time || '').match(/^(\d\d:\d\d)(?:\s*~\s*(\d\d:\d\d))?(?=$|\s*\()/);
  const gu = guOf(x.place);
  const full = /^(?:울산|울주|[중남동북]구).*\d/.test(x.place) ? x.place.replace(/\s*\(.*$/, '').replace(/,.*$/, '').trim() : '';
  const d = {
    '@type': 'Event', name: x.title, url: url + '#e' + x.id,
    startDate: t ? `${x.days ? x.days[0] : x.start}T${t[1]}:00+09:00` : x.days ? o.hit[0] : x.start,
    endDate: t && t[2] > t[1] ? `${end}T${t[2]}:00+09:00` : end,
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: { '@type': 'Place', name: venue(x.place), address: { '@type': 'PostalAddress', ...(full ? { streetAddress: full } : {}), ...(gu ? { addressLocality: gu === '울주' ? '울주군' : gu } : {}), addressRegion: '울산광역시', addressCountry: 'KR' } },
  };
  if (isFree(x.fee)) d.isAccessibleForFree = true;
  return d;
}

function page({ file, days, heading, name, isWeek }) {
const URL_SELF = BASE + '/ulsan-calendar/' + file;
const first = days[0], last = days.at(-1);
const all = pick(days);
const near = all.filter((o) => !o.long).sort(byDate);
const long = all.filter((o) => o.long);
const sections = SECTIONS.map(([k, name]) => ({ k, name, list: near.filter((o) => o.k === k) })).filter((s) => s.list.length);
const body = sections.map((s) => `  <h2 id="${s.k}">${s.name} ${s.list.length}건</h2>\n${s.list.map((o) => item(o, last, isWeek)).join('\n')}`).join('\n\n');

const longRows = long.map((o) => {
  const { x } = o;
  const src = href(x.src);
  const name = src ? `<a href="${src}" target="_blank" rel="noopener">${esc(x.title)}</a>` : esc(x.title);
  const kind = SECTIONS.find(([k]) => k === o.k)?.[1] || '';
  return `    <li>${name}<span>${esc([kind, venue(x.place), isFree(x.fee) ? '무료' : '', x.end.slice(0, 4) > today.slice(0, 4) ? `${x.end.slice(2, 4)}.${dot(x.end)}까지` : `${dot(x.end)}까지`].filter(Boolean).join(' · '))}</span></li>`;
}).join('\n');

const period = range(first, last);
const title = `${name} 울산 행사·축제·체험 일정${isWeek ? ` (${period})` : first.slice(0, 4) === today.slice(0, 4) ? ` (${first.slice(0, 4)})` : ""} · 울사이드 캘린더`;
const data = isWeek ? "" : `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": near.filter((o) => o.k !== "exhib").map((o) => eventData(o, URL_SELF)) }).replace(/</g, "\\u003c")}</script>\n`;
const counts = sections.map((s) => `${s.name} ${s.list.length}건`).join(', ');
const desc = `${period} 울산 ${counts}. 날짜·장소·요금과 원문·신청 링크를 한 번에 확인하세요.`;

// 링크 카드(카톡·블로그)에 보이는 문구. 검색용 제목·설명(title, desc)과 따로 쓴다
const ogTitle = isWeek ? '이번 주 울산, 뭐 하지?' : `${name} 울산 행사, 여기 다 있어요`;
const ogDesc = isWeek ? '오늘부터 7일, 울산에서 열리는 행사와 체험을 모았어요.' : '축제·공연·전시·아이 체험을 날짜순으로 모았어요. 신청 링크까지 한 번에!';

const html = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${URL_SELF}">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#fbf8ea">
<meta name="apple-mobile-web-app-title" content="울사이드">
<script defer src="/pwa.js"></script>
<meta property="og:type" content="website">
<meta property="og:site_name" content="울사이드 캘린더">
<meta property="og:locale" content="ko_KR">
<meta property="og:title" content="${ogTitle}">
<meta property="og:description" content="${ogDesc}">
<meta property="og:url" content="${URL_SELF}">
<meta property="og:image" content="${BASE}/og-ulside.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<link rel="stylesheet" href="/style.css">
<style>
.jump{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 0}
.jump a{padding:6px 12px;border-radius:999px;border:1px solid var(--line);background:var(--card);font-size:14px;font-weight:700;text-decoration:none}
.item h3{margin:0 0 4px;font-size:15px;line-height:1.5}
.item p{margin:0;font-size:13px;color:var(--muted)}
.item p.when{color:var(--fg);font-weight:700}
.item p.when span{font-weight:400;color:var(--muted)}
.item .links{display:flex;gap:16px;margin-top:6px;font-size:13px;font-weight:700}
.long{margin:0;padding:0;list-style:none}
.long li{padding:8px 0;border-bottom:1px solid var(--line);font-size:14px}
.long span{display:block;font-size:12.5px;color:var(--muted)}
</style>
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-9472434336102585"
     crossorigin="anonymous"></script>
<!-- Google 애널리틱스 (공개 주소에서만 집계) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-G9MQWPMYTC"></script>
<script>
if(location.hostname!=='eunooland.github.io')window['ga-disable-G-G9MQWPMYTC']=true;
window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}
gtag('js',new Date());gtag('config','G-G9MQWPMYTC');
</script>
${data}</head>
<body class="p-week">
<header><div class="wrap"><h1>${heading}</h1><p><a href="/">울사이드 캘린더</a> · ${day(first)}~${day(last)}</p></div></header>
<main class="wrap">
  <p>${period}에 울산에서 열리는 ${counts}을 모았습니다.${long.length ? ` 장기·상시 ${long.length}건은 맨 아래에 있습니다.` : ''}</p>
  <nav class="jump" aria-label="종류로 이동">${sections.map((s) => `<a href="#${s.k}">${s.name}</a>`).join('')}${long.length ? '<a href="#long">장기·상시</a>' : ''}</nav>
  <p class="item"><span style="font-size:13px;color:var(--muted)">${day(today)} 기준입니다. 일정은 바뀔 수 있으니 방문·신청 전에 원문을 확인해 주세요.</span></p>

${body}
${long.length ? `\n  <h2 id="long">장기·상시 ${long.length}건</h2>\n  <ul class="long">\n${longRows}\n  </ul>` : ''}

  <a class="btn" href="/ulsan-calendar/">달력에서 날짜별로 보기</a>
  <footer><a href="/">첫 화면</a>${LINKS.filter(([u]) => u !== file).map(([u, n]) => `<a href="/ulsan-calendar/${u}">${n}</a>`).join("")}<a href="/weekend.html">이번 주말 추천</a><a href="/app.html">앱 설치</a><a href="/about.html">소개</a><a href="/privacy.html">개인정보처리방침</a><a href="/contact.html">문의</a><a href="https://www.instagram.com/eunoo_land/" rel="noopener">인스타그램 @eunoo_land</a></footer>
</main>
<nav class="tabs" aria-label="주요 메뉴"><div><a href="/ulsan-calendar/"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11.2c3-2.6 5.5-4.8 8-7.2 2.6 2.5 5 4.6 8 7.1M6 10v9.5c4 .6 8 .6 12 0V10M10 19.8v-5h4v5"/></svg>홈</a><a href="/ulsan-calendar/?tab=cal"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="4"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14.5h.01M12 14.5h.01M16 14.5h.01"/></svg>일정</a><a href="/ulsan-calendar/?tab=exp"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 4.5l5 5-8 8-5-5zM6.5 12.5c-3 1-1.5 4.5-3.5 7 3.5.5 7.5 0 8.5-2"/></svg>체험</a><a href="/weekend.html"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7.5-4.4-7.5-10A4.2 4.2 0 0112 7.3 4.2 4.2 0 0119.5 10c0 5.6-7.5 10-7.5 10z"/></svg>주말</a></div></nav>
</body>
</html>
`;

fs.writeFileSync(path.join(dir, file), html);
console.log(`${heading}: ${period} · ${counts} · 장기·상시 ${long.length}건`);
}

const thisMonth = m_(today) + '월', nextMonth = m_(ym(1)) + '월', nextYear = ym(1).slice(0, 4);
const weekFile = path.basename(out);
const LINKS = [[weekFile, '이번 주 일정'], ['month.html', thisMonth + ' 울산 행사'], ['next-month.html', nextMonth + ' 울산 행사']];
const read = (f) => { try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch { return ''; } };
const FILES = ['index.html', weekFile, 'month.html', 'next-month.html'];
const before = Object.fromEntries(FILES.map((f) => [f, read(f)]));

page({ file: weekFile, days: daysFrom(today, addDays(today, 6)), heading: '이번 주 울산 일정', name: '이번 주', isWeek: true });
page({ file: 'month.html', days: daysFrom(today, addDays(ym(1), -1)), heading: `${thisMonth} 울산 행사 일정`, name: thisMonth });
page({ file: 'next-month.html', days: daysFrom(ym(1), addDays(ym(2), -1)), heading: `${nextYear === today.slice(0, 4) ? '' : nextYear + '년 '}${nextMonth} 울산 행사 일정`, name: (nextYear === today.slice(0, 4) ? '' : nextYear + '년 ') + nextMonth });

// 달력(index.html): 스크립트가 일정을 그리기 전에 들어 있는 원본 목록. 화면이 열리면 스크립트가 같은 자리에 다시 그린다
if (before['index.html']) {
  let h = before['index.html'];
  const put = (name, body) => {
    const re = new RegExp(`(<!--${name}-->)[\\s\\S]*?(<!--/${name}-->)`);
    if (!re.test(h)) { console.error('index.html 에 ' + name + ' 표시가 없어 건너뜀'); return; }
    h = h.replace(re, (_, a, b) => a + body + b);
  };
  const line = (o, last, isWeek) => {
    const { x } = o, time = x.time && !/미확인|미기재|원문 확인/.test(x.time) ? ' ' + cut(x.time, 40) : '';
    return `<p><b>${esc(x.title)}</b><br>${esc([SECTIONS.find(([k]) => k === o.k)[1], when(x, o.hit, last, isWeek) + time, venue(x.place), isFree(x.fee) ? '무료' : ''].filter(Boolean).join(' · '))}</p>`;
  };
  const w = daysFrom(today, addDays(today, 6));
  put('seo-today', pick([today]).filter((o) => !o.long).sort(byDate).slice(0, 3).map((o) => line(o, today)).join(''));
  put('seo-week', `<h3>${range(today, w[6])} 울산 행사·체험·전시·공연</h3>` + pick(w).filter((o) => !o.long).sort(byDate).map((o) => line(o, w[6], true)).join(''));
  put('seo-links', LINKS.map(([u, n]) => `<a href="${u}">${n}</a>`).join(''));
  if (h !== before['index.html']) fs.writeFileSync(path.join(dir, 'index.html'), h);

  // 사이트맵: 내용이 바뀐 페이지만 수정 날짜를 오늘로
  const old = read('sitemap.xml');
  const rows = FILES.map((f) => {
    const loc = BASE + '/ulsan-calendar/' + (f === 'index.html' ? '' : f);
    const prev = (old.match(new RegExp('<loc>' + loc.replace(/[.]/g, '\\.') + '</loc><lastmod>([^<]+)')) || [])[1];
    return `  <url><loc>${loc}</loc><lastmod>${prev && before[f] === read(f) ? prev : today}</lastmod></url>`;
  });
  fs.writeFileSync(path.join(dir, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join('\n')}\n</urlset>\n`);
}
