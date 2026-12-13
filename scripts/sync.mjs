// PC 전용: GitHub에서 자동 게시된 내용을 받아오고, 이미 사이트에 올라간 공식 출처 항목은 승인 대기함에서 뺀다.
// 사용: node scripts/sync.mjs
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { OFFICIAL } from "./auto-select.mjs";

const U = (p) => new URL(p, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(U(f), "utf8")); } catch { return d; } };

const autoItems = () => [...rd("../docs/data/events.json", []), ...rd("../docs/data/experiences.json", [])].filter((x) => x.id < 0);
// 끝난 일정이 자동으로 내려가면 음수 번호가 다시 쓰일 수 있어 번호+제목으로 구분한다
const key = (x) => x.id + "|" + x.title;
const had = new Set(autoItems().map(key));

const r = spawnSync("git", ["-C", U("../"), "pull", "--ff-only", "-q"], { encoding: "utf8", timeout: 60000 });
if (r.status !== 0) { console.error("동기화 실패(git pull): " + (r.stderr || "").trim().slice(0, 200)); process.exit(1); }

// GitHub에서 새로 자동 게시된 것이 있으면 카톡으로 번호와 제목을 알린다(PC가 켜져 있을 때)
const fresh = autoItems().filter((x) => !had.has(key(x)));
if (fresh.length) {
  const list = fresh.slice(0, 3).map((x) => x.id + " " + x.title.replace(/\[[^\]]*\]\s*/g, "").slice(0, 18)).join(", ") + (fresh.length > 3 ? " 외 " + (fresh.length - 3) + "건" : "");
  const k = spawnSync(process.execPath, [U("./kakao-send.mjs"), `[울사이드 캘린더] 자동 게시 ${fresh.length}건: ${list}`.slice(0, 200)], { encoding: "utf8" });
  console.log("자동 게시 " + fresh.length + "건 · 카톡 " + (k.status === 0 ? "전송" : "실패"));
}

const onSite = new Set([...rd("../docs/data/events.json", []), ...rd("../docs/data/experiences.json", [])].map((x) => x.src).filter((s) => OFFICIAL.some((o) => o.test(s || ""))));
const pending = rd("../pending/pending.json", null);
if (pending) {
  const left = pending.filter((x) => !onSite.has(x.src));
  if (left.length !== pending.length) fs.writeFileSync(U("../pending/pending.json"), JSON.stringify(left, null, 1));
  console.log(`동기화 완료 · 이미 게시돼 대기함에서 뺀 항목 ${pending.length - left.length}건`);
}
