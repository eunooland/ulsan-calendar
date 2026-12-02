// 울산문화24(울산문화누림)에서 앞으로 N일간 공연·전시·교육체험·행사를 읽어 승인 대기함(pending/pending.json)에 후보로 쌓는다.
// 사이트 데이터(docs/data)는 건드리지 않는다. 승인은 사용자가 한다.
// 사용: node scripts/collect-culture.mjs [--days 28] [--kinds 1,3,4] [--dry-run] [--no-notify] [--limit 30]
//   kinds: 1 공연, 2 전시, 3 교육·체험, 4 행사·축제, 5 기타
import fs from "node:fs";
import { spawnSync } from "node:child_process";

const U = (p) => new URL(p, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i > -1 ? process.argv[i + 1] : d; };
const flag = (n) => process.argv.includes("--" + n);
const DAYS = +arg("days", 28);
const KINDS = arg("kinds", "1,2,3,4").split(",").map(Number);
const LIMIT = +arg("limit", 60);
const DRY = flag("dry-run");
const BASE = "https://www.ulsanculture.kr";
const UA = "Mozilla/5.0 (compatible; UlsanCalendarCollector/1.0; personal use)";
const KIND_NAME = { 1: "공연", 2: "전시", 3: "교육·체험", 4: "행사·축제", 5: "기타" };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url) {
  for (let t = 0; t < 3; t++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) });
      if (r.ok) { await sleep(1200); return await r.text(); }
    } catch {}
    await sleep(1000);
  }
  throw new Error("불러오지 못함: " + url);
}
const dec = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
const txt = (s) => dec(s.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const ymd = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

// PC에서는 먼저 GitHub 자동 게시분을 받아와 중복 수집을 막는다
if (!process.env.CI && !DRY) spawnSync(process.execPath, [U("./sync.mjs")], { stdio: "inherit" });

const today = new Date();
const end = new Date(today.getTime() + DAYS * 864e5);
const S_DATE = ymd(today), E_DATE = ymd(end);

// 기존 데이터 읽기
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(U(f), "utf8")); } catch { return d; } };
const events = rd("../docs/data/events.json", []);
const exps = rd("../docs/data/experiences.json", []);
let pending = rd("../pending/pending.json", []);
const seenPath = U("../pending/seen.json");
const seen = new Set(rd("../pending/seen.json", []));
const known = new Set([...events, ...exps, ...pending].map((x) => norm(x.title) + "|" + (x.start || (x.days || [])[0] || "")));
let nextId = Math.max(299, ...events.map((x) => x.id), ...exps.map((x) => x.id), ...pending.map((x) => x.id)) + 1;

// 1) 목록 수집
const found = new Map();
for (const k of KINDS) {
  // robots.txt 가 날짜 검색 주소(sch_date, sch_s_date, sch_e_date, sch_text)의 자동 접근을 금지하므로
  // 분류별 목록만 차례로 읽고 기간은 여기서 거른다. 안 끝난 일정이 하나도 없는 쪽이 나오면 멈춘다.
  for (let page = 1; page <= 20; page++) {
    const url = `${BASE}/webuser/exhibit/all_list.html?sch_so_show_kind=${k}&page=${page}`;
    const h = await get(url);
    let rows = 0, live = 0;
    for (const b of h.split('<div class="img-box').slice(1)) {
      const head = h.slice(Math.max(0, h.indexOf(b) - 600), h.indexOf(b));
      const href = (head.match(/href="(\/webuser\/exhibit\/[^"?]+)/g) || []).pop();
      const subj = b.match(/class="ell row2 subject">([\s\S]*?)<\/p>/);
      const per = b.match(/<dt>기간<\/dt>\s*<dd>\s*([\d-]+)(?:\s*~\s*([\d-]+))?/);
      const place = b.match(/<dt>장소<\/dt>\s*<dd>([\s\S]*?)<\/dd>/);
      if (!href || !subj || !per) continue;
      const path = href.replace(/^href="/, "");
      const id = path.match(/-(\d+)$/)?.[1];
      const endDate = per[2] || per[1];
      rows++;
      if (endDate >= S_DATE) live++;
      if (!id || found.has(id) || endDate < S_DATE || per[1] > E_DATE) continue;
      found.set(id, { id, kind: k, path, title: txt(subj[1]), start: per[1], end: endDate, place: place ? txt(place[1]) : "" });
    }
    if (!rows || !live) break;
  }
}

// 2) 새 후보만 상세 수집
const fresh = [...found.values()].filter((x) => !seen.has(x.id) && !known.has(norm(x.title) + "|" + x.start));
const stats = { listed: found.size, fresh: fresh.length };
const AGE = [
  [/영유아|유아|미취학|아기|베이비/, ["영유아"]],
  [/초등\s*(저학년|1|2|3)|저학년/, ["초등저학년"]],
  [/초등\s*(고학년|4|5|6)|고학년/, ["초등고학년"]],
  [/초등|어린이|아동/, ["초등저학년", "초등고학년"]],
  [/중학|청소년/, ["중학생"]],
  [/고등|청소년/, ["고등학생"]],
  [/성인|일반인|시민|청년|직장인|부모|학부모|어르신|노인/, ["성인"]],
  [/가족|누구나|전\s*연령|전체\s*관람|온\s*가족/, ["가족전체"]],
];
const APPLY = /ulsan\.go\.kr\/y\/yes|forms\.gle|docs\.google\.com\/forms|form\.naver|naver\.me|link24\.kr|booking|reserv|yeyak|crs\./i;

const added = [];
for (const f of fresh.slice(0, LIMIT)) {
  let d;
  try { d = await get(BASE + f.path); } catch { continue; }
  const t = txt(d);
  const field = (label) => (d.match(new RegExp("<dt>" + label + "</dt>\\s*<dd[^>]*>([\\s\\S]*?)</dd>")) || [])[1];
  const time = field("시간") ? txt(field("시간")) : "";
  const fee = field("유/무료") ? txt(field("유/무료")) : "";
  const inq = field("문의전화") ? txt(field("문의전화")) : "";
  const place = field("장소") ? txt(field("장소")).replace(/^\(\d+\)\s*/, "") : f.place;
  const body = (d.match(/<div class="cont"[\s\S]*?(?=<li class=" tab_obj map_on"|<div class="board_view"|$)/) || [""])[0];
  const bodyT = txt(body);
  const btn = d.match(/<a href="(https?:[^"]+)"[^>]*class="btn btnR"[^>]*>([^<]*)</);
  let apply = btn ? dec(btn[1]) : null;
  if (!apply) {
    for (const m of body.matchAll(/href="(https?:[^"]+)"/g)) if (APPLY.test(m[1])) { apply = dec(m[1]); break; }
  }
  const target = (bodyT.match(/대상\s*(?:\/\s*인원)?\s*[:：]?\s*([^○□\-*]{2,60})/) || [])[1] || "";
  // 단체 대상(어린이집·유치원·학교·기관 단위)은 개인이 신청할 수 없어 제외한다. 사용자 지시(2026-11-26).
  const GROUP = /단체|원아|어린이집|유치원|학급|학교\s*단위|기관\s*단위|단체\s*신청/;
  const PERSONAL = /개인|가족|누구나|일반/;
  if (f.kind === 3 && GROUP.test(f.title + " " + target) && !PERSONAL.test(target)) { stats.group = (stats.group || 0) + 1; continue; }
  const ageText = target || bodyT.slice(0, 600);
  let ages = [];
  for (const [re, a] of AGE) if (re.test(ageText)) ages.push(...a);
  ages = [...new Set(ages)];
  const note = [];
  const deadline = (bodyT.match(/(?:접수|신청)\s*기간\s*[:：]?\s*([^○□\n]{4,60})/) || [])[1];
  const common = {
    id: nextId++, title: f.title, start: f.start, end: f.end, time: time || "시간 미확인", place,
    fee: fee || "요금 미기재", src: BASE + f.path.split("?")[0],
    chk: "자동수집 " + ymd(today).slice(5).replace("-", "."),
  };
  if (/유료/.test(fee) || /\d[\d,]*\s*원/.test(fee)) common.paid = 1;
  if (f.kind === 3) {
    added.push({
      ...common, kind: "experience", ages, ageNote: target.trim().slice(0, 60),
      apply, applyLabel: apply ? "신청·예매하기" : "신청 방법 확인 필요",
      deadline: deadline ? deadline.trim().slice(0, 60) : (inq ? "문의 " + inq : "신청 마감 미확인"), isNew: true,
      reason: "울산문화24 등록 정보를 자동 수집함. 연령" + (ages.length ? "은 본문 문구로 추정" : "을 찾지 못함") + ", 신청 방법과 마감은 원문 확인 필요",
    });
  } else {
    const cat = f.kind === 1 ? "perf" : f.kind === 2 ? "exhib" : "event";
    added.push({ ...common, kind: "event", cat, reason: "울산문화24 등록 정보를 자동 수집함. 시간·요금은 원문 확인 필요" + (f.kind === 5 ? " (분류: 기타)" : "") });
  }
}

stats.added = added.length;
stats.exp = added.filter((x) => x.kind === "experience").length;
console.log(`기간 ${S_DATE} ~ ${E_DATE} · 목록 ${stats.listed}건 · 새 후보 ${stats.fresh}건 · 이번에 추가 ${stats.added}건(체험 ${stats.exp})`);
if (stats.group) console.log(`단체 대상 체험 ${stats.group}건은 제외했습니다.`);
if (fresh.length > LIMIT) console.log(`※ 한 번에 ${LIMIT}건까지만 처리했습니다. 나머지 ${fresh.length - LIMIT}건은 다음 실행에서 이어집니다.`);
for (const a of added.slice(0, 10)) console.log(" -", a.kind === "experience" ? "[체험]" : "[" + a.cat + "]", a.title, "|", a.start + "~" + a.end, "|", a.place, "|", a.apply ? "신청링크 있음" : "신청링크 없음", a.ages ? "| 연령 " + (a.ages.join("/") || "미기재") : "");
if (DRY) { console.log("(dry-run: 파일에 저장하지 않았습니다)"); process.exit(0); }

if (added.length) {
  fs.mkdirSync(U("../pending/"), { recursive: true });
  pending = pending.concat(added);
  fs.writeFileSync(U("../pending/pending.json"), JSON.stringify(pending, null, 1));
  for (const f of fresh.slice(0, LIMIT)) seen.add(f.id);
  fs.writeFileSync(seenPath, JSON.stringify([...seen]));
  if (!flag("no-notify")) {
    const msg = `[울사이드 캘린더] 울산문화24에서 새 후보 ${added.length}건(체험 ${stats.exp}건)을 승인 대기함에 담았습니다. 확인해 승인 번호를 알려 주세요.`;
    const r = spawnSync(process.execPath, [U("./kakao-send.mjs"), msg], { encoding: "utf8" });
    console.log(r.status === 0 ? "카톡 알림 전송" : "카톡 알림 실패: " + (r.stderr || "").trim());
  }
}
