// 울주 외고산옹기마을 온라인예약(ulju.ulsan.kr/onggi)에서 접수 중인 체험·교육 프로그램을 읽어 새 것만 승인 대기함(pending/pending.json)에 후보로 쌓는다.
// 사이트 데이터(docs/data)는 건드리지 않는다. 승인은 사용자가 한다.
// 대상: 울산옹기박물관, 옹기아카데미관, 발효아카데미관, 울주민속박물관 (상시·교육·특별 탭 전체)
// 사용: node scripts/collect-onggi.mjs [--dry-run] [--no-notify]
import fs from "node:fs";
import { spawnSync } from "node:child_process";

const U = (p) => new URL(p, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const flag = (n) => process.argv.includes("--" + n);
const DRY = flag("dry-run");
const BASE = "https://www.ulju.ulsan.kr";
const UA = "Mozilla/5.0 (compatible; UlsanCalendarCollector/1.0; personal use)";
const SRC_NAME = "울주 옹기마을 온라인예약";
const HALL = { onggi_museum: "울산옹기박물관", onggi_academy: "옹기아카데미관", fermenta_academy: "발효아카데미관", folklore_museum: "울주민속박물관" };
const TABS = ["permanent", "education", "special"];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url) {
  for (let t = 0; t < 3; t++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) });
      if (r.ok) { await sleep(300); return await r.text(); }
    } catch {}
    await sleep(1000);
  }
  throw new Error("불러오지 못함: " + url);
}
const dec = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&middot;/g, "·").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
const txt = (s) => dec(s.replace(/<!--[\s\S]*?-->/g, "").replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const ymd = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const grams = (s) => { const a = new Map(); for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); a.set(g, (a.get(g) || 0) + 1); } return a; };
const dice = (a, b) => {
  const x = grams(a), y = grams(b); let hit = 0, nx = 0, ny = 0;
  for (const [g, c] of x) { nx += c; hit += Math.min(c, y.get(g) || 0); }
  for (const c of y.values()) ny += c;
  return nx + ny ? (2 * hit) / (nx + ny) : 0;
};
const full = (s) => (s && /^\d{2}-\d{2}-\d{2}$/.test(s) ? "20" + s : s);
const today = new Date();
const TODAY = ymd(today);
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(U(f), "utf8")); } catch { return d; } };
const pairs = (h) => Object.fromEntries([...h.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/g)].map((m) => [txt(m[1]), txt(m[2])]));

// 1) 목록 수집 (시설 4곳 × 탭 3개)
const found = new Map();
for (const c1 of Object.keys(HALL)) {
  for (const c2 of TABS) {
    const h = await get(`${BASE}/onggi/reservation/reservation.do?searchCode1=${c1}&searchCode2=${c2}`);
    for (const blk of h.split(/<li>\s*<div class="img">/).slice(1)) {
      const id = (blk.match(/fn_egov_view\(\W*(\d+)/) || [])[1];
      if (!id || found.has(id)) continue;
      const head = txt(blk.split("<dl>")[0]);
      const status = (head.match(/^(접수중|접수마감|접수예정|예약마감|마감)/) || [])[1] || "";
      const title = head.replace(/^(접수중|접수마감|접수예정|예약마감|마감)\s*/, "").trim();
      const f = pairs(blk);
      found.set(id, { id, c1, c2, status, title, f });
    }
  }
}

const events = rd("../docs/data/events.json", []);
const exps = rd("../docs/data/experiences.json", []);
let pending = rd("../pending/pending.json", []);
const seenPath = U("../pending/seen.json");
const seen = new Set(rd("../pending/seen.json", []));
const existing = [...events, ...exps, ...pending].map((x) => ({ n: norm(x.title), start: x.start || (x.days || [])[0] || "" }));
const dupOf = (title, start) => existing.some((x) => x.start === start && (x.n === norm(title) || dice(x.n, norm(title)) >= 0.6));

const stats = { listed: found.size, seen: 0, notOpen: 0, group: 0, past: 0, dup: 0 };
const AGE = [
  [/영유아|유아|미취학|아기|베이비/, ["영유아"]],
  [/초등\s*(저학년|1|2|3)|저학년/, ["초등저학년"]],
  [/초등\s*(고학년|4|5|6)|고학년/, ["초등고학년"]],
  [/초등|어린이|아동/, ["초등저학년", "초등고학년"]],
  [/중학|청소년/, ["중학생"]],
  [/고등|청소년/, ["고등학생"]],
  [/성인|일반인|시민|청년|직장인|부모|학부모|어르신|노인|보호자/, ["성인"]],
  [/가족|누구나|전\s*연령|전체\s*관람|온\s*가족/, ["가족전체"]],
];
const GROUP = /개인접수\s*금지|기관\s*프로그램|단체\s*전용|단체만/;

const fresh = [];
for (const f of found.values()) {
  if (seen.has("onggi:" + f.id)) { stats.seen++; continue; }
  if (f.status !== "접수중") { stats.notOpen++; continue; } // 마감·예정은 후보로 올리지 않는다(접수 시작되면 다음 실행에서 잡힌다)
  const end = full((f.f["운영기간"] || "").split("~")[1]?.trim());
  if (end && end < TODAY) { stats.past++; continue; }
  fresh.push(f);
}

const added = [];
const newlySeen = [];
let nextId = Math.max(299, ...events.map((x) => x.id), ...exps.map((x) => x.id), ...pending.map((x) => x.id)) + 1;
for (const f of fresh) {
  const url = `${BASE}/onggi/reservation/reservationView.do?searchCode1=${f.c1}&searchCode2=${f.c2}&lecIdx=${f.id}&pageIndex=1`;
  let d;
  try { d = await get(url); } catch { continue; }
  const p = pairs(d);
  const [s0, e0] = (p["운영기간"] || f.f["운영기간"] || "").split("~").map((x) => x.trim());
  const start = full(s0), end = full(e0 || s0);
  const detailHtml = (d.match(/<div class="detail">([\s\S]*?)<\/div>\s*<\/div>/) || d.match(/<div class="detail">([\s\S]*)/) || [])[1] || "";
  const detail = txt(detailHtml);
  const target = (p["신청대상"] || "").trim();
  const bodyTarget = (detail.match(/\[체험대상\]\s*(.{0,80})/) || detail.match(/\[교육대상\]\s*(.{0,80})/) || [])[1] || "";

  newlySeen.push("onggi:" + f.id);
  if (dupOf(f.title, start)) { stats.dup++; continue; }
  if (GROUP.test(f.title + " " + target)) { stats.group++; continue; }

  let ages = [];
  for (const [re, a] of AGE) if (re.test(target + " " + bodyTarget + " " + f.title)) ages.push(...a);
  ages = [...new Set(ages)];
  const day = p["운영요일"] ? p["운영요일"].replace(/,/g, "·") + "요일 " : "";
  const time = (day + (p["교육시간"] || "")).trim() || "시간 미확인";
  const fee = (p["금액"] || "").trim();
  const [aStart, aEnd] = (p["신청기간"] || "").split("~").map((x) => x.trim());
  const deadline = aEnd ? "신청 ~" + full(aEnd.split(" ")[0]).slice(5).replace("-", ".") : "신청 마감 미확인";
  const hall = HALL[f.c1];
  // 시설명이 없는 제목("2026년 11월 특별프로그램" 등)은 어디서 하는지 알 수 없으므로 앞에 붙인다
  const title = /옹기|민속박물관|아카데미/.test(f.title) ? f.title : "[" + hall + "] " + f.title;
  const item = {
    id: nextId++, title, start, end, time,
    place: (p["장소"] || hall).trim(), fee: fee || "요금 미기재",
    src: url, chk: "자동수집 " + ymd(today).slice(5).replace("-", ".") + " (" + SRC_NAME + ")",
    kind: "experience", ages, ageNote: (bodyTarget || target).trim().slice(0, 60),
    apply: url, applyLabel: "온라인 예약하기", deadline, isNew: true,
    reason: SRC_NAME + "에서 자동 수집함(" + hall + "). 연령은 신청대상·체험대상 문구로 추정" + (p["정원"] ? ", 정원 " + p["정원"] : "") + ". 예약 로그인·결제 방식은 원문 확인 필요",
  };
  if (fee && !/무료/.test(fee)) item.paid = 1;
  added.push(item);
}

console.log(`${SRC_NAME} ${stats.listed}건 · 이미 확인 ${stats.seen} · 접수중 아님 ${stats.notOpen} · 지난 것 ${stats.past} · 새 항목 ${fresh.length} · 기존과 중복 ${stats.dup} · 단체·기관용 제외 ${stats.group} · 후보 추가 ${added.length}건`);
for (const a of added) console.log(" -", "[" + a.place + "]", a.title, "|", a.start + "~" + a.end, "|", a.time, "|", a.fee, "|", a.deadline, "| 연령 " + (a.ages.join("/") || "미기재"));
if (DRY) { console.log("(dry-run: 파일에 저장하지 않았습니다)"); process.exit(0); }

if (newlySeen.length) {
  const curPending = rd("../pending/pending.json", []);
  const curSeen = new Set(rd("../pending/seen.json", []));
  const used = new Set(curPending.map((x) => x.id));
  let bump = Math.max(299, ...events.map((x) => x.id), ...exps.map((x) => x.id), ...curPending.map((x) => x.id)) + 1;
  for (const a of added) if (used.has(a.id)) a.id = bump++;
  fs.mkdirSync(U("../pending/"), { recursive: true });
  fs.writeFileSync(U("../pending/pending.json"), JSON.stringify(curPending.concat(added), null, 1));
  for (const s of newlySeen) curSeen.add(s);
  fs.writeFileSync(seenPath, JSON.stringify([...curSeen]));
  if (added.length && !flag("no-notify")) {
    const names = added.slice(0, 2).map((a) => a.title.replace(/\[[^\]]*\]\s*/g, "").slice(0, 18)).join(", ") + (added.length > 2 ? " 외 " + (added.length - 2) + "건" : "");
    const msg = `[울사이드 캘린더] 옹기마을 예약 사이트에 새 체험 ${added.length}건: ${names}. 승인 대기함에 담았습니다.`;
    const r = spawnSync(process.execPath, [U("./kakao-send.mjs"), msg], { encoding: "utf8" });
    console.log(r.status === 0 ? "카톡 알림 전송" : "카톡 알림 실패: " + (r.stderr || "").trim());
  }
}
