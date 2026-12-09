/**
 * コラム `koshien-public-finals`（決勝のスコアで読む、公立高校の甲子園優勝）の数字を、サイトの生成物と突き合わせる。
 *
 *   node scripts/verify-column-koshien-finals.mjs
 *
 * 学校マスタは一時フォルダの控え（無ければ先に `node --env-file=.env.local scripts/check-public-index.mjs`）。
 * Supabase には触れない。数え方は `/koshien/public/champions` と同じ関数（`listPublicChampions`）。
 * ★本文の数字が全部「検算した事実」に入っているか、検算した主張の文言が本文にそのまま書いてあるかも見る
 *   （`verify-column-koshien-history.mjs` と同じ作り）。終了コード 0 ＝ すべて一致。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const { createJiti } = await import("jiti");
const jiti = createJiti(import.meta.url, {
  alias: { "@": path.join(ROOT, "src").split(path.sep).join("/") },
  fsCache: false,
});

const cache = path.join(os.tmpdir(), "kouritsu-schools-cache.json");
if (!fs.existsSync(cache)) {
  console.error("学校マスタの控えがありません。先に `node --env-file=.env.local scripts/check-public-index.mjs` を回してください。");
  process.exit(2);
}
const rows = JSON.parse(fs.readFileSync(cache, "utf8"));
const idx = await jiti.import("@/lib/school-name-index");
const kp = await jiti.import("@/lib/koshien-public");
const nt = await jiti.import("@/lib/national-tournaments");
const { COLUMNS } = await jiti.import("@/lib/content/columns");
const column = COLUMNS.find((c) => c.slug === "koshien-public-finals");
if (!column) {
  console.error("コラム koshien-public-finals が見つかりません");
  process.exit(2);
}

const resolve = idx.buildSchoolNameIndex(rows, "koshien").find;
const pc = kp.listPublicChampions(resolve);
const tours = nt.listKoshienTournaments();
const es = pc.champions.map((e) => {
  const [a, b] = e.score.split("-").map(Number);
  return { y: e.tournament.year, s: e.tournament.season, champ: e.champion, a, b, m: a - b, slug: e.school.slug };
});

const text = [column.title, ...column.lead, ...column.sections.flatMap((s) => [s.heading ?? "", s.body])].join("\n");
const usedNumbers = new Set((text.match(/\d+/g) ?? []).map(Number));
const covered = new Set();
let ng = 0;
function fact(label, ok, nums, detail = "") {
  console.log(`${ok ? "OK" : "NG"}  ${label}${ok || !detail ? "" : `  ← ${detail}`}`);
  if (!ok) ng += 1;
  for (const n of nums) covered.add(n);
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const key = (e) => `${e.y}${e.s}${e.champ}${e.a}-${e.b}`;

fact("公立の優勝は75大会（春36・夏39）、決勝のスコアはすべて読めている",
  es.length === 75 && es.every((e) => Number.isFinite(e.m) && e.a >= 0) &&
  es.filter((e) => e.s === "spring").length === 36 && es.filter((e) => e.s === "summer").length === 39, [75, 36, 39]);
fact("決勝の記録を持つ大会は202大会", tours.length === 202 && tours.every((t) => nt.finalists(t)), [202]);

const m1 = es.filter((e) => e.m === 1);
fact("1点差の決勝は27回（春16・夏11）", m1.length === 27 && m1.filter((e) => e.s === "spring").length === 16 && m1.filter((e) => e.s === "summer").length === 11, [27, 16, 11, 1]);
fact("2〜4点差が32回、5点差以上が16回", es.filter((e) => e.m >= 2 && e.m <= 4).length === 32 && es.filter((e) => e.m >= 5).length === 16, [2, 4, 32, 5, 16]);
const mino = es.filter((e) => e.slug === "minoshima" && e.y === 1979);
fact("1979年の箕島は春8対7・夏4対3", eq(mino.map(key).sort(), ["1979spring箕島8-7", "1979summer箕島4-3"]), [1979, 8, 7, 4, 3]);

const oneZero = es.filter((e) => e.a === 1 && e.b === 0);
fact("1対0は8回（1917夏愛知一中・1932春松山商・1933春岐阜商・1948春京都一商・1948夏小倉・1980春高知商・1988夏広島商・2009春清峰）",
  eq(oneZero.map(key).sort(), [
    "1917summer愛知一中1-0", "1932spring松山商1-0", "1933spring岐阜商1-0", "1948spring京都一商1-0",
    "1948summer小倉1-0", "1980spring高知商1-0", "1988summer広島商1-0", "2009spring清峰1-0",
  ].sort()), [8, 0, 1917, 1932, 1933, 1948, 1980, 1988, 2009]);
fact("いちばん新しい1対0は2009年春の清峰", oneZero.map((e) => e.y).sort((x, y) => y - x)[0] === 2009, []);

const shut = es.filter((e) => e.b === 0);
const years = shut.map((e) => e.y).sort((x, y) => x - y);
fact("相手を無得点に抑えた決勝は26回。いちばん古いのは1917年夏の愛知一中1対0、いちばん新しいのは2009年春の清峰1対0",
  shut.length === 26 && years[0] === 1917 && years.at(-1) === 2009 &&
  shut.find((e) => e.y === 1917).champ === "愛知一中" && shut.find((e) => e.y === 2009).champ === "清峰", [26]);

const maxM = Math.max(...es.map((e) => e.m));
fact("最大の点差は1921年夏の和歌山中16対4（12点差）",
  maxM === 12 && eq(es.filter((e) => e.m === 12).map(key), ["1921summer和歌山中16-4"]), [1921, 16, 12]);
fact("10点差は1982夏池田12対2・1963春下関商10対0だけ（12点差のほか）",
  eq(es.filter((e) => e.m >= 10 && e.m < 12).map(key).sort(), ["1963spring下関商10-0", "1982summer池田12-2"]), [1982, 1963, 10]);
const maxT = Math.max(...es.map((e) => e.a + e.b));
fact("得点合計の最多は20点（1921夏和歌山中16対4・1950夏松山東12対8）",
  maxT === 20 && eq(es.filter((e) => e.a + e.b === 20).map(key).sort(), ["1921summer和歌山中16-4", "1950summer松山東12-8"]), [20, 1950, 8, 4]);

const mustSay = [
  "75大会", "春の選抜が36大会、夏の選手権が39大会", "27回です。春が16回、夏が11回", "2点差から4点差が32回、5点差以上が16回",
  "1979年の箕島は、春が8対7、夏が4対3",
  "1対0で決まった決勝は8回",
  "1917年夏の愛知一中、1932年春の松山商、1933年春の岐阜商、1948年春の京都一商、1948年夏の小倉、1980年春の高知商、1988年夏の広島商、2009年春の清峰",
  "いちばん新しい1対0は、2009年春の清峰", "無得点に抑えたのは26回",
  "1917年夏の愛知一中の1対0、いちばん新しいのは2009年春の清峰の1対0",
  "1921年夏の和歌山中の16対4で、12点差", "1982年夏の池田が12対2、1963年春の下関商が10対0で、どちらも10点差",
  "20点で、1921年夏の和歌山中の16対4と、1950年夏の松山東の12対8", "202大会のうち、公立高校が優勝したのは75大会",
];
for (const p of mustSay) fact("本文に「" + p + "」と書いてある", text.includes(p), []);

const uncovered = [...usedNumbers].filter((n) => !covered.has(n));
const dead = [...covered].filter((n) => !usedNumbers.has(n));
console.log("");
if (uncovered.length) { ng += 1; console.log(`NG  本文にあるのに検算していない数字: ${uncovered.join(", ")}`); }
else console.log("OK  本文の数字はすべて検算の対象に入っている");
if (dead.length) { ng += 1; console.log(`NG  検算の対象なのに本文に出てこない数字: ${dead.join(", ")}`); }
else console.log("OK  死んだ検算は無い");
console.log(`\n本文 ${text.replace(/\s/g, "").length} 文字`);
console.log(ng === 0 ? "\nすべて一致しました。" : `\n${ng} 件の不一致があります。`);
process.exit(ng === 0 ? 0 : 1);
