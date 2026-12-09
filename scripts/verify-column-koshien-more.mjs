/**
 * コラム2本の数字を、サイトの生成物と突き合わせる。
 *   - `koshien-public-runnersup` … 決勝まで進んだ公立高校（準優勝87回の顔ぶれ）
 *   - `koshien-21seiki-record`   … 21世紀枠で選ばれた70枠の記録
 *
 *   node scripts/verify-column-koshien-more.mjs
 *
 * 学校マスタは一時フォルダの控え（無ければ先に `node --env-file=.env.local scripts/check-public-index.mjs`）。
 * Supabase には触れない。数え方は `/koshien/public/champions`・`/koshien/public` と同じ関数。
 * ★本文の数字が全部「検算した事実」に入っているか、主張の文言が本文にそのまま書いてあるかも見る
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
const tf = await jiti.import("@/lib/data/twenty-first-century");
const { COLUMNS } = await jiti.import("@/lib/content/columns");
const resolve = idx.buildSchoolNameIndex(rows, "koshien").find;
const pc = kp.listPublicChampions(resolve);
const tours = nt.listKoshienTournaments();
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const decade = (y) => Math.floor(y / 10) * 10;

let totalNg = 0;

function runColumn(slug, body) {
  const column = COLUMNS.find((c) => c.slug === slug);
  if (!column) {
    console.error(`コラム ${slug} が見つかりません`);
    process.exit(2);
  }
  console.log(`\n=== ${slug} ===`);
  const text = [column.title, ...column.lead, ...column.sections.flatMap((s) => [s.heading ?? "", s.body])].join("\n");
  // ★「21世紀枠」の21は名前の一部。リンクの URL に出る数字も数えない
  const usedNumbers = new Set((text.replace(/21世紀|\]\([^)]*\)/g, "").match(/\d+/g) ?? []).map(Number));
  const covered = new Set();
  let ng = 0;
  const fact = (label, ok, nums, detail = "") => {
    console.log(`${ok ? "OK" : "NG"}  ${label}${ok || !detail ? "" : `  ← ${detail}`}`);
    if (!ok) ng += 1;
    for (const n of nums) covered.add(n);
  };
  const mustSay = (list) => {
    for (const p of list) fact("本文に「" + p + "」と書いてある", text.includes(p), []);
  };
  body({ fact, mustSay });
  const uncovered = [...usedNumbers].filter((n) => !covered.has(n));
  const dead = [...covered].filter((n) => !usedNumbers.has(n));
  if (uncovered.length) { ng += 1; console.log(`NG  本文にあるのに検算していない数字: ${uncovered.join(", ")}`); }
  else console.log("OK  本文の数字はすべて検算の対象に入っている");
  if (dead.length) { ng += 1; console.log(`NG  検算の対象なのに本文に出てこない数字: ${dead.join(", ")}`); }
  else console.log("OK  死んだ検算は無い");
  console.log(`本文 ${text.replace(/\s/g, "").length} 文字`);
  totalNg += ng;
}

// ------------------------------------------------------------------
// 準優勝
// ------------------------------------------------------------------
runColumn("koshien-public-runnersup", ({ fact, mustSay }) => {
  const ru = pc.runnersUp;
  const spring = ru.filter((e) => e.tournament.season === "spring").length;
  fact("決勝の記録を持つ大会は202大会。公立の準優勝は87（春39・夏48）",
    tours.length === 202 && ru.length === 87 && spring === 39 && ru.length - spring === 48, [202, 87, 39, 48]);

  const by = new Map();
  for (const e of ru) {
    const k = e.school.slug ?? `unlinked:${e.school.name}`;
    const c = by.get(k) ?? { name: e.school.name, n: 0 };
    c.n += 1;
    by.set(k, c);
  }
  fact("準優勝をした学校は57校", by.size === 57, [57]);
  const top = [...by.values()].filter((c) => c.n >= 3).map((c) => [c.name, c.n]).sort();
  fact("岐阜商業6・松山商業4・桐蔭4・高松商業3・熊本工業3・高知商業3（3回以上はこの6校だけ）",
    eq(top, [["岐阜商業高校", 6], ["松山商業高校", 4], ["桐蔭高校", 4], ["高松商業高校", 3], ["熊本工業高校", 3], ["高知商業高校", 3]].sort()),
    [6, 4, 3], JSON.stringify(top));
  const champKeys = new Set(pc.champions.map((e) => e.school.slug ?? `unlinked:${e.school.name}`));
  fact("優勝と準優勝の両方を経験した学校は21校", [...by.keys()].filter((k) => champKeys.has(k)).length === 21, [21]);

  const sameTournament = pc.champions.filter((c) =>
    ru.some((r) => r.tournament.year === c.tournament.year && r.tournament.season === c.tournament.season));
  fact("公立どうしの決勝は44回（75大会のうち）", sameTournament.length === 44 && pc.champions.length === 75, [44, 75]);
  const has = (y, s, a, b, score) => sameTournament.some((e) => e.tournament.year === y && e.tournament.season === s &&
    e.champion === a && e.runnerUp === b && e.score === score);
  fact("1948春 京都一商-京都二商（1-0）・1979夏 箕島-池田（4-3）・1996夏 松山商-熊本工（6-3）",
    has(1948, "spring", "京都一商", "京都二商", "1-0") && has(1979, "summer", "箕島", "池田", "4-3") &&
    has(1996, "summer", "松山商", "熊本工", "6-3"), [1948, 1979, 1996]);
  const latest = sameTournament.map((e) => e.tournament.year).sort((a, b) => b - a)[0];
  fact("公立どうしの決勝でいちばん新しいのは1996年夏", latest === 1996 && sameTournament.filter((e) => e.tournament.year === 1996).length === 1, []);

  const dec = {};
  for (const e of ru) dec[decade(e.tournament.year)] = (dec[decade(e.tournament.year)] ?? 0) + 1;
  fact("準優勝は1950年代16・1960年代13・1970年代12・1990年代6・2000年代2・2010年代3",
    dec[1950] === 16 && dec[1960] === 13 && dec[1970] === 12 && dec[1990] === 6 && dec[2000] === 2 && dec[2010] === 3,
    [1950, 16, 1960, 13, 1970, 12, 1990, 2000, 2010, 2], JSON.stringify(dec));
  fact("1950年代がもっとも多い", Math.max(...Object.values(dec)) === dec[1950], []);
  const since = ru.filter((e) => e.tournament.year >= 2010)
    .map((e) => [e.tournament.year, e.tournament.season, e.school.slug]).sort();
  fact("2010年以降の準優勝は 2016春 高松商・2018夏 金足農・2019春 習志野",
    eq(since, [[2016, "spring", "takamatsushogyo"], [2018, "summer", "kanaashinogyo"], [2019, "spring", "narashino"]].sort()),
    [2016, 2018, 2019, 3]);

  mustSay([
    "202大会のうち、公立高校が準優勝した大会は87あります。春の選抜が39大会、夏の選手権が48大会",
    "57の学校が決勝まで進んでいます", "岐阜商業の6回で、松山商業と桐蔭が4回、高松商業と熊本工業と高知商業が3回ずつ",
    "両方を経験した学校は21校", "75大会のうち、準優勝も公立高校だった決勝が44",
    "1948年春の京都一商と京都二商、1979年夏の箕島と池田、1996年夏の松山商と熊本工",
    "いちばん新しい公立どうしの決勝は、1996年夏の松山商と熊本工",
    "1950年代の16回で、1960年代が13回、1970年代が12回と続きます。1990年代は6回、2000年代は2回、2010年代は3回",
    "2016年春の高松商、2018年夏の金足農、2019年春の習志野の3回",
  ]);
});

// ------------------------------------------------------------------
// 21世紀枠
// ------------------------------------------------------------------
runColumn("koshien-21seiki-record", ({ fact, mustSay }) => {
  const bs = tf.TWENTY_FIRST_CENTURY_BERTHS;
  const byYear = {};
  for (const b of bs) byYear[b.year] = (byYear[b.year] ?? 0) + 1;
  const yrs = (a, z) => Array.from({ length: z - a + 1 }, (_, i) => a + i);
  fact("21世紀枠は2001〜2026年に70枠", bs.length === 70 && Math.min(...bs.map((b) => b.year)) === 2001 && Math.max(...bs.map((b) => b.year)) === 2026, [2001, 2026, 70]);
  fact("2001〜2007年は毎年2枠、2008〜2012年は毎年3枠、2013年と2021年は4枠、2024〜2026年は毎年2枠",
    yrs(2001, 2007).every((y) => byYear[y] === 2) && yrs(2008, 2012).every((y) => byYear[y] === 3) &&
    byYear[2013] === 4 && byYear[2021] === 4 && yrs(2024, 2026).every((y) => byYear[y] === 2),
    [2001, 2007, 2, 2008, 2012, 3, 2013, 2021, 4, 2024, 2026]);
  const pref = {};
  for (const b of bs) pref[b.prefectureText] = (pref[b.prefectureText] ?? 0) + 1;
  const ge4 = Object.entries(pref).filter(([, n]) => n >= 4).map(([p, n]) => [p, n]).sort();
  fact("北海道5枠、福島・島根・和歌山・徳島が4枠（4枠以上はこの5つだけ）",
    eq(ge4, [["北海道", 5], ["福島", 4], ["島根", 4], ["和歌山", 4], ["徳島", 4]].sort()), [5, 4], JSON.stringify(ge4));

  const res = [];
  for (const y of kp.listPublicYears(resolve)) {
    for (const s of y.tournaments) {
      for (const e of s.entrants) if (s.twentyFirst.has(e.slug)) res.push({ y: y.year, name: e.name.replace(/高校$/, ""), r: e.result, w: e.wins });
    }
  }
  fact("出場の記録がある公立の21世紀枠は66校", res.length === 66, [66]);
  const won = res.filter((e) => e.w >= 1);
  fact("1勝以上は14校（1勝が12校・3勝が2校）", won.length === 14 && won.filter((e) => e.w === 1).length === 12 && won.filter((e) => e.w === 3).length === 2, [14, 12, 1, 2, 3]);
  const three = won.filter((e) => e.w === 3).map((e) => [e.y, e.name, e.r]).sort();
  fact("3勝は2001宜野座・2009利府で、どちらも準決勝まで", eq(three, [[2001, "宜野座", "準決勝敗退"], [2009, "利府", "準決勝敗退"]].sort()), [2001, 2009]);
  const one = won.filter((e) => e.w === 1).map((e) => `${e.y}${e.name}`).sort();
  fact("1勝は 2002鵡川・2005一迫商業・2007都城泉ヶ丘・2008華陵/安房/成章・2010向陽・2011城南・2013遠軽・2015松山東・2016釜石・2021具志川商業",
    eq(one, ["2002鵡川", "2005一迫商業", "2007都城泉ヶ丘", "2008華陵", "2008安房", "2008成章", "2010向陽", "2011城南", "2013遠軽", "2015松山東", "2016釜石", "2021具志川商業"].sort()),
    [2002, 2005, 2007, 2008, 2010, 2011, 2013, 2015, 2016, 2021], JSON.stringify(one));

  mustSay([
    "2001年から2007年は毎年2枠、2008年から2012年は毎年3枠でした。2013年と2021年は4枠で、2024年から2026年は毎年2枠",
    "北海道の5枠です。福島、島根、和歌山、徳島が4枠ずつ",
    "公立の21世紀枠は66校です。そのうち、1勝以上を挙げたのは14校で、12校が1勝、2校が3勝",
    "2001年の宜野座と、2009年の利府です",
    "2002年の鵡川、2005年の一迫商業、2007年の都城泉ヶ丘、2008年の華陵と安房と成章、2010年の向陽、2011年の城南、2013年の遠軽、2015年の松山東、2016年の釜石、2021年の具志川商業",
    "2026年までに選ばれた枠は70あります",
  ]);
});

console.log(totalNg === 0 ? "\nすべて一致しました。" : `\n${totalNg} 件の不一致があります。`);
process.exit(totalNg === 0 ? 0 : 1);
