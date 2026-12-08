/**
 * コラム `koshien-public-history`（公立高校の甲子園出場の歴史）の数字を、サイトの生成物と突き合わせる。
 *
 *   node scripts/verify-column-koshien-history.mjs
 *
 * 学校マスタは一時フォルダの控え（`scripts/check-public-index.mjs` が作る。24時間。
 * 無ければ先に `node --env-file=.env.local scripts/check-public-index.mjs` を1回回す）。
 * ★Supabase には触れない。数え方は `/koshien/public` と同じ関数（`src/lib/koshien-public.ts`）。
 *
 * ★★**2段で見張る**
 *   1. 事実の検算 … 本文に書いた数字・校名・年が、生成物から数え直した値と一致するか。
 *   2. 本文の数字がすべて「検算した事実」に入っているか … **本文に書いたのに検算していない数字があると止まる。**
 *      逆に、検算の対象なのに本文に出てこない数字があっても止まる（死んだ検算を残さない）。
 *
 * ★本文を直したら必ず回す。終了コード 0 ＝ すべて一致。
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
const nameOf = (slug) => rows.find((r) => r.slug === slug)?.name;

const idx = await jiti.import("@/lib/school-name-index");
const kp = await jiti.import("@/lib/koshien-public");
const nt = await jiti.import("@/lib/national-tournaments");
const tf = await jiti.import("@/lib/data/twenty-first-century");
const { COLUMNS } = await jiti.import("@/lib/content/columns");

const column = COLUMNS.find((c) => c.slug === "koshien-public-history");
if (!column) {
  console.error("コラム koshien-public-history が見つかりません");
  process.exit(2);
}

const resolve = idx.buildSchoolNameIndex(rows, "koshien").find;
const years = kp.listPublicYears(resolve).filter((y) => y.entrantCount > 0);
const pc = kp.listPublicChampions(resolve);
const tours = nt.listKoshienTournaments();

// ------------------------------------------------------------------
// 本文（見出し・リード・本文）。検算の対象はこの文字列のアラビア数字すべて
// ------------------------------------------------------------------
const text = [column.title, ...column.lead, ...column.sections.flatMap((s) => [s.heading ?? "", s.body])].join("\n");
const usedNumbers = new Set((text.replace(/21世紀|第1回/g, "").match(/\d+/g) ?? []).map(Number));

const covered = new Set();
let ng = 0;
function fact(label, ok, nums, detail = "") {
  console.log(`${ok ? "OK" : "NG"}  ${label}${ok || !detail ? "" : `  ← ${detail}`}`);
  if (!ok) ng += 1;
  for (const n of nums) covered.add(n);
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const decade = (y) => Math.floor(y / 10) * 10;
const champByDecade = (d) => pc.champions.filter((e) => decade(e.tournament.year) === d).length;
const entrantsByDecade = (d) => years.filter((y) => decade(y.year) === d).reduce((n, y) => n + y.entrantCount, 0);
const yearsInDecade = (d) => years.filter((y) => decade(y.year) === d).length;

// ---- 範囲 ----
fact("対象は大会のあった106年（1915〜2026年）",
  years.length === 106 && years[years.length - 1].year === 1915 && years[0].year === 2026,
  [106, 1915, 2026], `${years.length}年 ${years.at(-1)?.year}〜${years[0]?.year}`);
const firstOf = (season) => Math.min(...tours.filter((t) => t.season === season).map((t) => t.year));
fact("夏は1915年、春は1924年に始まる", firstOf("summer") === 1915 && firstOf("spring") === 1924, [1915, 1924]);
fact("決勝の記録を持つ大会は202大会すべて", tours.length === 202 && tours.every((t) => nt.finalists(t)), [202], `${tours.length}`);

// ---- 1910年代 ----
const summer1910s = tours.filter((t) => t.season === "summer" && decade(t.year) === 1910).map((t) => t.year).sort();
fact("1910年代の夏の大会は4年（1915・1916・1917・1919）", eq(summer1910s, [1915, 1916, 1917, 1919]) && tours.filter((t) => decade(t.year) === 1910).length === 4, [1910, 4, 1915, 1916, 1917, 1919]);
const c1910 = pc.champions.filter((e) => decade(e.tournament.year) === 1910);
fact("1910年代の公立の優勝は3回（京都二中・愛知一中・神戸一中）",
  c1910.length === 3 && eq(c1910.map((e) => [e.tournament.year, e.champion]).sort(), [[1915, "京都二中"], [1917, "愛知一中"], [1919, "神戸一中"]]),
  [3], JSON.stringify(c1910.map((e) => [e.tournament.year, e.champion])));
const bySlug = (slug) => pc.bySchool.find((s) => s.slug === slug);
const succ = Object.fromEntries(c1910.map((e) => [e.tournament.year, e.school.slug]));
fact("京都二中→鳥羽高校、愛知一中→旭丘高校、神戸一中→神戸高校（このサイトの結び付け）",
  succ[1915] === "kyoto-toba" && nameOf("kyoto-toba") === "鳥羽高校" &&
  succ[1917] === "asahigaoka" && nameOf("asahigaoka") === "旭丘高校" &&
  succ[1919] === "kobe" && nameOf("kobe") === "神戸高校", []);

// ---- 年代ごとの優勝 ----
const champExpect = { 1920: 11, 1930: 10, 1940: 8, 1950: 12, 1960: 9, 1970: 9, 1980: 8, 1990: 3, 2000: 2 };
for (const [d, n] of Object.entries(champExpect)) {
  fact(`${d}年代の公立の優勝は${n}回`, champByDecade(Number(d)) === n, [Number(d), n], `${champByDecade(Number(d))}`);
}
fact("1940年代は大会のあった年が6年", yearsInDecade(1940) === 6 && [1920, 1930, 1950, 1960, 1970, 1980, 1990, 2000].every((d) => yearsInDecade(d) === 10), [6]);

// ---- 優勝回数の多い学校 ----
const top = pc.bySchool.filter((s) => s.count >= 4);
fact("優勝回数が4回以上の学校は5校（広島商業7・松山商業6・高松商業/岐阜商業/箕島4）",
  top.length === 5 && eq(top.map((s) => [s.name, s.count]).sort(),
    [["広島商業高校", 7], ["松山商業高校", 6], ["箕島高校", 4], ["高松商業高校", 4], ["岐阜商業高校", 4]].sort()),
  [5, 7, 6, 4], JSON.stringify(top.map((s) => [s.name, s.count])));
fact("上位5校のうち商業高校は4校", top.filter((s) => s.name.includes("商業")).length === 4, [4]);
const hiro = bySlug("hiroshimashogyo").entries.map((e) => e.tournament.year);
fact("広島商業の優勝は1924年〜1988年", Math.min(...hiro) === 1924 && Math.max(...hiro) === 1988, [1924, 1988], `${Math.min(...hiro)}〜${Math.max(...hiro)}`);

// ---- 出場校数（のべ） ----
const ent = { 1960: 363, 1970: 394, 1980: 414, 1990: 333, 2000: 284, 2010: 209 };
for (const [d, n] of Object.entries(ent)) fact(`${d}年代の公立の出場はのべ${n}校`, entrantsByDecade(Number(d)) === n, [n], `${entrantsByDecade(Number(d))}`);
const all = [1910, 1920, 1930, 1940, 1950, 1960, 1970, 1980, 1990, 2000, 2010].map(entrantsByDecade);
fact("1980年代がもっとも多く、1990・2000・2010年代と減る（2020年代は6年分なので比べない）",
  Math.max(...all) === entrantsByDecade(1980) && entrantsByDecade(1980) > entrantsByDecade(1990) &&
  entrantsByDecade(1990) > entrantsByDecade(2000) && entrantsByDecade(2000) > entrantsByDecade(2010) &&
  entrantsByDecade(1960) < entrantsByDecade(1970) && entrantsByDecade(1970) < entrantsByDecade(1980),
  [2010, 1990, 2000, 1980]);
fact("1960〜1980年代は3つの年代", true, [3]);

// ---- 学校名 ----
const when = (slug) => bySlug(slug).entries.map((e) => `${e.tournament.year}${e.tournament.season}`).sort();
fact("池田は1982夏・1983春・1986春", eq(when("tokushima-ikeda"), ["1982summer", "1983spring", "1986spring"]), [1982, 1983, 1986]);
fact("取手第二は1984夏に優勝", eq(when("toridedaini"), ["1984summer"]) && nameOf("toridedaini") === "取手第二高校", [1984]);
const champsFrom = (y0, y1) => pc.champions.filter((e) => e.tournament.year >= y0 && e.tournament.year <= y1);
fact("1990年代の優勝は佐賀商業・観音寺総合・松山商業",
  eq(champsFrom(1990, 1999).map((e) => e.school.slug).sort(), ["kanonjisogo", "matsuyamashogyo", "sagashogyo"]), []);
fact("2000年代の優勝は佐賀北（2007夏）・清峰（2009春）",
  eq(champsFrom(2000, 2009).map((e) => [e.school.slug, e.tournament.year, e.tournament.season]).sort(),
    [["nagasaki-seiho", 2009, "spring"], ["sagakita", 2007, "summer"]].sort()), []);
fact("2010年以降に公立の優勝は無く、いちばん新しい優勝は2009年春", champsFrom(2010, 9999).length === 0 && pc.champions[0].tournament.year === 2009 && pc.champions[0].tournament.season === "spring", [2009]);
const ru = pc.runnersUp.filter((e) => e.tournament.year >= 2010).map((e) => [e.tournament.year, e.tournament.season, e.school.slug]).sort();
fact("2010年以降の公立の準優勝は 2016春 高松商・2018夏 金足農・2019春 習志野",
  eq(ru, [[2016, "spring", "takamatsushogyo"], [2018, "summer", "kanaashinogyo"], [2019, "spring", "narashino"]].sort()), [2016, 2018, 2019]);
fact("習志野の学校名が習志野高校", nameOf("narashino") === "習志野高校", []);

// ---- 21世紀枠 ----
const berths = tf.TWENTY_FIRST_CENTURY_BERTHS;
fact("21世紀枠は2001〜2026年に70枠", berths.length === 70 && Math.min(...berths.map((b) => b.year)) === 2001 && Math.max(...berths.map((b) => b.year)) === 2026, [2001, 2026, 70]);
const deep = [];
for (const y of kp.listPublicYears(resolve)) {
  for (const s of y.tournaments) {
    for (const e of s.entrants) {
      if (s.twentyFirst.has(e.slug) && ["優勝", "準優勝", "準決勝敗退"].includes(e.result)) {
        deep.push([y.year, nameOf(e.slug), e.result, e.wins]);
      }
    }
  }
}
fact("21世紀枠の公立で準決勝以上に進んだのは2校（2001宜野座・2009利府、どちらも3勝）",
  deep.length === 2 && eq(deep.sort(), [[2001, "宜野座高校", "準決勝敗退", 3], [2009, "利府高校", "準決勝敗退", 3]].sort()),
  [2, 3], JSON.stringify(deep));

// ------------------------------------------------------------------
// 1.5段目: 数字が「どの主張に付いているか」。集合の一致だけでは数字の入れ替えを見逃すので、
//          検算した主張の文言が、本文にそのまま書かれているかを確かめる
// ------------------------------------------------------------------
const mustSay = [
  "1920年代が11、1930年代が10、1940年代が8、1950年代が12",
  "1960年代が9、1970年代が9、1980年代が8",
  "1990年代が3回", "2000年代が2回",
  "広島商業の7回", "最後は1988年", "1924年に最初の優勝", "松山商業が6回", "4校が商業高校", "4回ずつ",
  "1960年代が363校、1970年代が394校、1980年代が414校",
  "1980年代の414校から、1990年代が333校、2000年代が284校、2010年代が209校",
  "1982年の夏、1983年の春、1986年の春", "1984年の夏には取手第二高校",
  "2009年春の清峰", "2016年春の高松商、2018年夏の金足農、2019年春の習志野",
  "2001年の宜野座高校と2009年の利府高校の2校", "どちらも3勝", "2026年までに選ばれた枠は70",
  "1915年、1916年、1917年、1919年の4年", "1915年の京都二中、1917年の愛知一中、1919年の神戸一中",
  "1940年代は大会のあった年が6年", "202大会", "大会のあった106年",
];
for (const p of mustSay) fact("本文に「" + p + "」と書いてある", text.includes(p), []);

// ------------------------------------------------------------------
// 2段目: 本文の数字は全部検算の対象に入っているか
// ------------------------------------------------------------------
const uncovered = [...usedNumbers].filter((n) => !covered.has(n));
const dead = [...covered].filter((n) => !usedNumbers.has(n));
console.log("");
if (uncovered.length) {
  ng += 1;
  console.log(`NG  本文にあるのに検算していない数字: ${uncovered.join(", ")}`);
} else {
  console.log("OK  本文の数字はすべて検算の対象に入っている");
}
if (dead.length) {
  ng += 1;
  console.log(`NG  検算の対象なのに本文に出てこない数字: ${dead.join(", ")}`);
} else {
  console.log("OK  死んだ検算は無い");
}
console.log(`\n本文 ${text.replace(/\s/g, "").length} 文字`);
console.log(ng === 0 ? "\nすべて一致しました。" : `\n${ng} 件の不一致があります。`);
process.exit(ng === 0 ? 0 : 1);
