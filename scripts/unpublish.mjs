// 사이트에 올라간 항목을 번호로 내린다. 자동 게시 항목은 음수 번호다. 내린 뒤 git commit/push 해야 반영된다.
// 사용: node scripts/unpublish.mjs -3 450
import fs from "node:fs";
import { spawnSync } from "node:child_process";

const U = (p) => new URL(p, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const ids = process.argv.slice(2).map(Number);
const r = spawnSync("git", ["-C", U("../"), "pull", "--ff-only", "-q"], { encoding: "utf8", timeout: 60000 });
if (r.status !== 0) { console.error("git pull 실패: " + (r.stderr || "").trim()); process.exit(1); }
for (const f of ["events.json", "experiences.json"]) {
  const list = JSON.parse(fs.readFileSync(U("../docs/data/" + f), "utf8"));
  const left = list.filter((x) => !ids.includes(x.id));
  if (left.length === list.length) continue;
  for (const x of list) if (ids.includes(x.id)) console.log("내림:", x.id, x.title);
  fs.writeFileSync(U("../docs/data/" + f), JSON.stringify(left, null, 1));
}
// 주간 일정 페이지도 같은 데이터로 다시 만든다(docs/week.html도 함께 커밋)
spawnSync(process.execPath, [U("./build-week.mjs"), U("../docs/week.html")], { stdio: "inherit" });
