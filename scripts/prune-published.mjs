// 사이트에 게시된 일정(docs/data/events.json, experiences.json) 중 이미 끝난 것을 내린다.
// 끝남 기준: 마지막 날짜(end, 없으면 days의 마지막, 없으면 start)가 오늘(한국 시간)보다 앞.
// 날짜를 못 읽는 항목은 건드리지 않는다. 내린 항목은 git 기록에 남아 있어 되살릴 수 있다.
// GitHub Actions(auto-publish)가 하루 3번 부른다. 직접 돌렸으면 build-week 후 commit/push 해야 반영된다.
// 사용: node scripts/prune-published.mjs [--dry-run]
import fs from "node:fs";
const U = (p) => new URL(p, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const dry = process.argv.includes("--dry-run");

const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const lastDay = (x) => {
  const c = [x.end, ...(Array.isArray(x.days) ? x.days : [])].filter(isDate);
  if (c.length) return c.sort().at(-1);
  return isDate(x.start) ? x.start : null;
};

let total = 0;
for (const f of ["events.json", "experiences.json"]) {
  const file = U("../docs/data/" + f);
  let list;
  try { list = JSON.parse(fs.readFileSync(file, "utf8")); } catch { console.error(f + " 을 읽지 못해 건너뜁니다."); continue; }
  if (!Array.isArray(list)) continue;
  const ended = list.filter((x) => { const d = lastDay(x); return d && d < today; });
  if (!ended.length) continue;
  for (const x of ended) console.log((dry ? " 끝남(미삭제): " : " 내림: ") + x.id + " " + x.title + " (~" + lastDay(x) + ")");
  total += ended.length;
  if (!dry) fs.writeFileSync(file, JSON.stringify(list.filter((x) => !ended.includes(x)), null, 1));
}
console.log(`끝난 게시 일정 ${total}건 ${dry ? "확인(시험 실행)" : "내림"}`);
