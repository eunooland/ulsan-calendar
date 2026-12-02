// 장생포문화창고(uwcf.or.kr/jspculturedepot) 진행 중 프로그램을 읽어 새 체험을 승인 대기함(pending/pending.json)에 후보로 쌓는다.
// 사이트 데이터(docs/data)는 건드리지 않는다. 승인은 사용자가 한다.
// 사용: node scripts/collect-jangsaengpo.mjs [--divs EXPERT] [--dry-run] [--no-notify]
//   divs: EXPERT 체험, PFMANC 공연, EXHBIT 전시, LECT 강좌(기본은 체험만. 공연·전시는 울산문화24에서도 들어옴)
import fs from "node:fs";
import { spawnSync } from "node:child_process";

const U = (p) => new URL(p, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i > -1 ? process.argv[i + 1] : d; };
const flag = (n) => process.argv.includes("--" + n);
const DIVS = arg("divs", "EXPERT").split(",").map((s) => s.trim()).filter(Boolean);
const DRY = flag("dry-run");
const SITE = "https://www.uwcf.or.kr";
const LIST = SITE + "/jspculturedepot/event/all_list";
const UA = "Mozilla/5.0 (compatible; UlsanCalendarCollector/1.0; personal use)";
const SRC_NAME = "장생포문화창고";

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
const dec = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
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
const today = new Date();

const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(U(f), "utf8")); } catch { return d; } };

// 1) 목록 수집 (분류별, 진행 중인 것만)
const found = new Map();
for (const div of DIVS) {
  for (let pg = 1; pg <= 5; pg++) {
    const h = await get(`${LIST}?PRG_DIV=${div}&PROCEEDING=Y&pg=${pg}`);
    let got = 0;
    for (const b of h.split(/<div class="sub_rev_item/).slice(1)) {
      const id = (b.match(/prg_id=(P\d+)/) || [])[1];
      if (!id || found.has(id)) continue;
      const title = txt((b.match(/poster_tit[^>]*>([\s\S]*?)<\/p>/) || [])[1] || "");
      const per = (b.match(/poster_date">\s*(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})?/) || []);
      if (!title || !per[1]) continue;
      const badge = txt((b.match(/<i class="ended[^"]*">([^<]*)</) || [])[1] || "");
      found.set(id, { id, div, title, start: per[1], end: per[2] || per[1], badge });
      got++;
    }
    if (!got) break;
  }
}

// 2) 새 것만 상세 수집
const events = rd("../docs/data/events.json", []);
const exps = rd("../docs/data/experiences.json", []);
let pending = rd("../pending/pending.json", []);
const seenPath = U("../pending/seen.json");
const seen = new Set(rd("../pending/seen.json", []));
const existing = [...events, ...exps, ...pending].map((x) => ({ n: norm(x.title), start: x.start || (x.days || [])[0] || "" }));
const dupOf = (title, start) => existing.some((x) => x.start === start && (x.n === norm(title) || dice(x.n, norm(title)) >= 0.6));

const stats = { listed: found.size, seen: 0, dup: 0, closed: 0, group: 0 };
const fresh = [];
for (const f of found.values()) {
  if (seen.has("uwcf:" + f.id)) { stats.seen++; continue; }
  if (f.badge) { stats.closed++; continue; } // 예매불가 등 표시가 있으면 후보로 올리지 않는다(다시 열리면 다음 실행에서 잡힌다)
  fresh.push(f);
}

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
const GROUP = /단체|원아|어린이집|유치원|학급|학교\s*단위|기관\s*단위/;
const PERSONAL = /개인|가족|누구나|일반/;
const li = (d, cls) => (d.match(new RegExp('<li class="' + cls + '">[\\s\\S]*?<p class="detail_txt">([\\s\\S]*?)</p>\\s*</li>')) || [])[1] || "";

const added = [];
const newlySeen = [];
let nextId = Math.max(299, ...events.map((x) => x.id), ...exps.map((x) => x.id), ...pending.map((x) => x.id)) + 1;
for (const f of fresh) {
  let d;
  try { d = await get(`${LIST}?prc=view&prg_id=${f.id}`); } catch { continue; }
  const src = `${LIST}?prc=view&prg_id=${f.id}`;
  const times = [...li(d, "time").matchAll(/<i class="edit2">([^<]*)</g)].map((m) => m[1].trim()).filter(Boolean);
  const time = times.length ? times.join(" · ") : txt(li(d, "time"));
  const place = txt(li(d, "place") || li(d, "location")) || SRC_NAME;
  const fee = txt(li(d, "pay") || li(d, "price") || li(d, "free")) || (d.match(/<p class="detail_tit">유\/무료<\/p>\s*<p class="detail_txt">\s*([^<]+?)\s*</) || [])[1] || "";
  const inq = (d.match(/<p class="detail_tit">문의전화<\/p>\s*<p class="detail_txt">\s*([^<]+?)\s*</) || [])[1] || "";
  const full = txt(d);
  const noteAt = full.indexOf("주의사항/비고");
  const note = noteAt > -1 ? full.slice(noteAt + 7, full.search(/프로그램\s*\d+\s*\/\s*\d+/) > noteAt ? full.search(/프로그램\s*\d+\s*\/\s*\d+/) : noteAt + 300).trim().slice(0, 200) : "";
  const btn = [...d.matchAll(/<a href="(https?:[^"]+)"[^>]*class="btn_st1"[^>]*>([^<]*)</g)].find((m) => /예매|신청|예약/.test(m[2]));
  const apply = btn ? dec(btn[1]) : null;
  const ageText = f.title + " " + note;
  let ages = [];
  for (const [re, a] of AGE) if (re.test(ageText)) ages.push(...a);
  ages = [...new Set(ages)];

  newlySeen.push("uwcf:" + f.id);
  if (dupOf(f.title, f.start)) { stats.dup++; continue; }
  // "문화예술교육상주단체"는 운영 주체 이름이라 단체 대상 표시가 아니다
  if (f.div === "EXPERT" && GROUP.test((f.title + " " + note).replace(/상주단체/g, "")) && !PERSONAL.test(note)) { stats.group++; continue; }

  const common = {
    id: nextId++, title: f.title, start: f.start, end: f.end, time: time || "시간 미확인", place: "장생포문화창고 " + place.replace(/^장생포문화창고\s*/, ""),
    fee: fee || "요금 미기재", src, chk: "자동수집 " + ymd(today).slice(5).replace("-", ".") + " (" + SRC_NAME + ")",
  };
  if (/유료/.test(fee) || /\d[\d,]*\s*원/.test(fee)) common.paid = 1;
  if (f.div === "EXPERT" || f.div === "LECT") {
    added.push({
      ...common, kind: "experience", ages, ageNote: "",
      apply, applyLabel: apply ? "예매·신청하기" : "신청 방법 확인 필요",
      deadline: note || (inq ? "문의 " + inq : "신청 마감 미확인"), isNew: true,
      reason: SRC_NAME + " 공식 사이트에서 자동 수집함. 연령·대상은 본문이 이미지라 읽지 못함" + (note ? "" : ", 신청 시작일·마감 미확인") + ". 원문 확인 필요",
    });
  } else {
    added.push({ ...common, kind: "event", cat: f.div === "PFMANC" ? "perf" : "exhib", reason: SRC_NAME + " 공식 사이트에서 자동 수집함. 시간·요금은 원문 확인 필요" });
  }
}

console.log(`${SRC_NAME} 진행 중 ${stats.listed}건(${DIVS.join(",")}) · 이미 확인 ${stats.seen} · 예매불가 표시 ${stats.closed} · 새 항목 ${fresh.length} · 기존과 중복 ${stats.dup} · 단체 제외 ${stats.group} · 후보 추가 ${added.length}건`);
for (const a of added) console.log(" -", a.title, "|", a.start + "~" + a.end, "|", a.time, "|", a.fee, "|", a.apply ? "신청링크 있음" : "신청링크 없음", "|", a.deadline);
if (DRY) { console.log("(dry-run: 파일에 저장하지 않았습니다)"); process.exit(0); }

if (newlySeen.length) {
  // 다른 수집기가 그사이에 쓴 내용을 덮지 않도록 저장 직전에 다시 읽는다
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
    const msg = `[울사이드 캘린더] ${SRC_NAME}에 새 체험 ${added.length}건: ${names}. 승인 대기함에 담았습니다.`;
    const r = spawnSync(process.execPath, [U("./kakao-send.mjs"), msg], { encoding: "utf8" });
    console.log(r.status === 0 ? "카톡 알림 전송" : "카톡 알림 실패: " + (r.stderr || "").trim());
  }
}
