// GitHub 서버 전용: 수집 스크립트를 실행하고, 실패하면 기다렸다가 다시 시도한다(최대 3번).
// 그래도 안 되면 이번에는 건너뛰고 연속 실패 횟수를 auto/fail-count.json 에 적는다.
// 같은 출처가 3회 실행 연속 실패하면 오류로 끝내 GitHub 실패 메일이 오게 한다. 성공하면 횟수를 지운다.
// 사용: node scripts/run-source.mjs <이름> <스크립트 파일명> [스크립트에 넘길 값…]
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const [name, script, ...rest] = process.argv.slice(2);
if (!name || !script) { console.error("사용: node scripts/run-source.mjs <이름> <스크립트> [값…]"); process.exit(1); }
const LIMIT = 3;
const WAITS = (process.env.RETRY_WAITS || "60,120").split(",").map(Number); // 다시 시도하기 전에 기다리는 초
const FILE = process.env.FAIL_FILE || fileURLToPath(new URL("../auto/fail-count.json", import.meta.url));
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));

let counts = {};
try { counts = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch {}
const save = () => fs.writeFileSync(FILE, JSON.stringify(counts) + "\n");

const target = fileURLToPath(new URL("./" + script, import.meta.url));
for (let t = 0; t <= WAITS.length; t++) {
  if (t) { console.log(`${name}: ${WAITS[t - 1]}초 뒤 다시 시도 (${t + 1}/${WAITS.length + 1})`); await sleep(WAITS[t - 1]); }
  if (spawnSync(process.execPath, [target, ...rest], { stdio: "inherit" }).status === 0) {
    if (counts[name]) { delete counts[name]; save(); console.log(name + ": 다시 정상입니다."); }
    process.exit(0);
  }
}

counts[name] = (counts[name] || 0) + 1;
save();
if (counts[name] >= LIMIT) {
  console.log(`::error::${name} 수집이 ${counts[name]}회 실행 연속 실패했습니다. 확인이 필요합니다.`);
  process.exit(1);
}
console.log(`::warning::${name} 수집 실패로 이번에는 건너뜁니다(연속 ${counts[name]}회, ${LIMIT}회부터 실패로 알림).`);
