// 승인 대기함에 자동 게시 조건을 적용해 "올라갈 것 / 남을 것 / 지난 것"을 나눈다. 읽기 전용: 사이트 데이터와 대기함을 바꾸지 않는다.
// 사용: node scripts/auto-select.mjs [--report 파일경로]
import fs from "node:fs";

const U = (p) => new URL(p, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(U(f), "utf8")); } catch { return d; } };
const arg = (n) => { const i = process.argv.indexOf("--" + n); return i > -1 ? process.argv[i + 1] : null; };
const ymd = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const TODAY = ymd(new Date());

export const OFFICIAL = [/^https:\/\/www\.ulsanculture\.kr\//, /^https:\/\/www\.uwcf\.or\.kr\/jspculturedepot\//, /^https:\/\/www\.ulju\.ulsan\.kr\/onggi\//];
const GROUP = /단체\s*(전용|관람|체험|신청)|단체만|원아|어린이집|유치원|학급|학교\s*단위|기관\s*(단위|프로그램)|개인접수\s*금지/;
const firstOf = (x) => x.start || (x.days || [])[0] || "";
const lastOf = (x) => (x.days ? x.days[x.days.length - 1] : x.end || x.start || "");
const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").replace(/20\d\d년?/g, "");
const grams = (s) => { const a = new Map(); for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); a.set(g, (a.get(g) || 0) + 1); } return a; };
const dice = (a, b) => { const x = grams(a), y = grams(b); let hit = 0, nx = 0, ny = 0; for (const [g, c] of x) { nx += c; hit += Math.min(c, y.get(g) || 0); } for (const c of y.values()) ny += c; return nx + ny ? (2 * hit) / (nx + ny) : 0; };
const common = (a, b) => { let best = 0; const row = new Array(b.length + 1).fill(0); for (let i = 1; i <= a.length; i++) for (let j = b.length; j > 0; j--) { row[j] = a[i - 1] === b[j - 1] ? row[j - 1] + 1 : 0; if (row[j] > best) best = row[j]; } return best; };
const overlap = (a, b) => firstOf(a) <= lastOf(b) && firstOf(b) <= lastOf(a);
// 같은 행사로 볼 조건: 제목이 많이 닮았거나, 꺾쇠 안의 작품·행사명이 상대 제목에 들어 있거나, 긴 부분이 겹치면서 장소도 겹칠 때
const names = (t) => [...t.matchAll(/[<〈《「]([^<>〈〉《》「」]+)[>〉》」]/g)].map((m) => norm(m[1])).filter((n) => n.length >= 5);
const bare = (p) => norm(p || "").replace(/울산광역시|울산|울주군|남구|중구|북구|동구/g, "");
const similar = (a, b) => {
  const x = norm(a.title), y = norm(b.title);
  if (dice(x, y) >= 0.6) return true;
  if (names(a.title).some((n) => y.includes(n)) || names(b.title).some((n) => x.includes(n))) return true;
  const need = firstOf(a) === firstOf(b) && lastOf(a) === lastOf(b) ? 7 : 10; // 기간이 똑같으면 조금 덜 겹쳐도 의심한다
  return common(x, y) >= need && common(bare(a.place), bare(b.place)) >= 4;
};

// 표시 값 다듬기: 원본의 빈 시각(00:00)이나 뒤바뀐 시각은 "시간 미확인"으로, 장소 끝의 ", ." 은 지운다
export function tidy(x) {
  const y = { ...x };
  const m = (y.time || "").match(/^(\d\d:\d\d)\s*~\s*(\d\d:\d\d)$/);
  if (m && (m[2] === "00:00" || m[2] <= m[1])) y.time = m[1] === "00:00" || m[2] <= m[1] && m[2] !== "00:00" ? "시간 미확인" : m[1] + " 시작";
  if (y.place) y.place = y.place.replace(/\s*\(\s*([^()]*?)\s*\)/g, " ($1)").replace(/[,\s.]+$/, "").trim();
  return y;
}

export function select(pending, site, today = TODAY) {
  const publish = [], hold = [], ended = [];
  const live = pending.filter((x) => { if (lastOf(x) && lastOf(x) < today) { ended.push(x); return false; } return true; });
  for (const x of live) {
    const why = [];
    if (!OFFICIAL.some((r) => r.test(x.src || ""))) why.push("인스타 등 승인 대상 출처");
    else {
      if (!x.title || !x.place || !firstOf(x)) why.push("제목·장소·날짜 누락");
      const s = site.find((o) => overlap(x, o) && similar(x, o));
      if (s) why.push("사이트 " + s.id + "번과 중복 의심");
      const p = live.find((o) => o.id !== x.id && overlap(x, o) && similar(x, o));
      if (p) why.push("대기 " + p.id + "번과 중복 의심");
      if (x.kind === "experience" && !x.apply && !/현장/.test((x.applyLabel || "") + " " + (x.deadline || ""))) why.push("신청 방법 미확인");
      const who = [x.title, x.ageNote, x.deadline].join(" ");
      if (GROUP.test(who) && !/개인|가족|누구나/.test(who)) why.push("단체 대상 의심");
      if ((new Date(lastOf(x)) - new Date(firstOf(x))) / 864e5 > 366) why.push("1년 넘는 상시·장기 항목");
      const dl = (x.deadline || "").match(/^신청 ~(\d\d)\.(\d\d)/);
      if (dl && today.slice(0, 4) + "-" + dl[1] + "-" + dl[2] < today) why.push("신청 마감 지남");
    }
    if (why.length) hold.push({ item: x, why }); else publish.push(tidy(x));
  }
  return { publish, hold, ended };
}

if (process.argv[1] && U("./auto-select.mjs").toLowerCase().endsWith(process.argv[1].replace(/\\/g, "/").split("/").slice(-2).join("/").toLowerCase())) {
  const pending = rd("../pending/pending.json", []);
  const site = [...rd("../docs/data/events.json", []), ...rd("../docs/data/experiences.json", [])];
  const { publish, hold, ended } = select(pending, site);
  const KIND = (x) => (x.kind === "experience" ? "체험" : { perf: "공연", exhib: "전시", event: "행사" }[x.cat] || "행사");
  const period = (x) => (firstOf(x) === lastOf(x) ? firstOf(x).slice(5) : firstOf(x).slice(2) + "~" + lastOf(x).slice(2));
  const cell = (s) => String(s).replace(/\|/g, "/");
  const byDate = (a, b) => firstOf(a).localeCompare(firstOf(b)) || a.id - b.id;
  const official = hold.filter((h) => OFFICIAL.some((r) => r.test(h.item.src || "")));
  const count = {};
  for (const h of official) for (const w of h.why) { const k = w.replace(/(사이트|대기) \d+번과 /, "$1 항목과 "); count[k] = (count[k] || 0) + 1; }
  const kinds = {};
  for (const x of publish) kinds[KIND(x)] = (kinds[KIND(x)] || 0) + 1;
  console.log(`기준일 ${TODAY} · 대기 ${pending.length} = 자동 게시 ${publish.length} + 공식 출처 보류 ${official.length} + 인스타 등 승인 유지 ${hold.length - official.length} + 지난 일정 ${ended.length}`);
  console.log("자동 게시 종류:", JSON.stringify(kinds));
  console.log("보류 사유:", JSON.stringify(count));
  for (const h of official) console.log(" 보류", h.item.id, h.item.title.slice(0, 40), "→", h.why.join(", "));
  const out = arg("report");
  if (out) {
    const L = [`# 자동 게시 대상 점검 (${TODAY})`, "", `대기 ${pending.length}건 = 자동 게시 ${publish.length} · 공식 출처 보류 ${official.length} · 인스타 등 승인 유지 ${hold.length - official.length} · 지난 일정 ${ended.length}`, "이 목록은 점검용입니다. 사이트와 대기함은 바뀌지 않았습니다.", "",
      `## 자동 게시 대상 ${publish.length}건`, "| 번호 | 종류 | 제목 | 기간 | 시간 | 장소 | 요금 |", "|---|---|---|---|---|---|---|",
      ...publish.sort(byDate).map((x) => `| ${x.id} | ${KIND(x)} | ${cell(x.title)} | ${period(x)} | ${cell(x.time || "")} | ${cell(x.place)} | ${cell(x.fee || "")} |`), "",
      `## 공식 출처인데 남는 것 ${official.length}건`, "| 번호 | 종류 | 제목 | 기간 | 남는 이유 |", "|---|---|---|---|---|",
      ...official.sort((a, b) => byDate(a.item, b.item)).map((h) => `| ${h.item.id} | ${KIND(h.item)} | ${cell(h.item.title)} | ${period(h.item)} | ${cell(h.why.join(", "))} |`), "",
      `## 인스타 등 승인 유지 ${hold.length - official.length}건`, "| 번호 | 종류 | 제목 | 기간 |", "|---|---|---|---|",
      ...hold.filter((h) => !official.includes(h)).map((h) => h.item).sort(byDate).map((x) => `| ${x.id} | ${KIND(x)} | ${cell(x.title)} | ${period(x)} |`), "",
      `## 지난 일정 ${ended.length}건 (정리 대상)`, ended.map((x) => x.id).join(" ")];
    fs.writeFileSync(out, L.join("\n") + "\n");
    console.log("보고서:", out);
  }
}
