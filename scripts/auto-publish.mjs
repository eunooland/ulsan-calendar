// GitHub 서버 전용: 방금 수집한 후보(pending/pending.json) 중 자동 게시 조건을 통과한 것만 사이트 데이터에 넣는다.
// 통과하지 못한 것은 버린다(PC의 수집기가 따로 승인 대기함에 담는다). 본 항목 기록은 auto/seen.json 에 남긴다.
// 자동 게시 항목의 번호는 음수(-1, -2, …)다. PC에서 매기는 승인 번호(양수)와 겹치지 않게 하기 위해서다.
// 사용: node scripts/auto-publish.mjs [--dry-run]
import fs from "node:fs";
import { select } from "./auto-select.mjs";

const U = (p) => new URL(p, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(U(f), "utf8")); } catch { return d; } };
const DRY = process.argv.includes("--dry-run");
const MAX = 40; // 한 번에 이보다 많으면 기록이 유실된 것으로 보고 아무것도 올리지 않는다

const events = rd("../docs/data/events.json", null);
const exps = rd("../docs/data/experiences.json", null);
if (!events || !exps) { console.error("사이트 데이터를 읽지 못했습니다."); process.exit(1); }
const pending = rd("../pending/pending.json", []);
const { publish, hold, ended } = select(pending, [...events, ...exps]);
console.log(`새 후보 ${pending.length} = 자동 게시 ${publish.length} + 보류 ${hold.length} + 지난 것 ${ended.length}`);
for (const h of hold) console.log(" 보류:", h.item.title.slice(0, 40), "→", h.why.join(", "));
if (publish.length > MAX) { console.error(`한 번에 ${publish.length}건은 비정상으로 판단해 중단합니다(한도 ${MAX}).`); process.exit(1); }

const now = new Date();
const day = String(now.getMonth() + 1).padStart(2, "0") + "." + String(now.getDate()).padStart(2, "0");
let next = Math.min(0, ...events.map((x) => x.id), ...exps.map((x) => x.id)) - 1;
for (const p of publish) {
  const { kind, reason, ...item } = p;
  item.id = next--;
  item.chk = day + " 자동 게시";
  (kind === "experience" ? exps : events).push(item);
  console.log(" 게시:", item.id, item.title);
}
if (DRY) { console.log("(dry-run: 저장하지 않았습니다)"); process.exit(0); }
if (publish.length) {
  fs.writeFileSync(U("../docs/data/events.json"), JSON.stringify(events, null, 1));
  fs.writeFileSync(U("../docs/data/experiences.json"), JSON.stringify(exps, null, 1));
}
const seen = new Set([...rd("../auto/seen.json", []), ...rd("../pending/seen.json", [])]);
fs.mkdirSync(U("../auto/"), { recursive: true });
fs.writeFileSync(U("../auto/seen.json"), JSON.stringify([...seen]));
