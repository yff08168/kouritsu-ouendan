/**
 * SEO を前提にした2本のコラムの数字を、サイトの生成物と突き合わせる。
 *   - `koshien-21seiki-recommended-2027` … 21世紀枠の推薦校（2027年選抜）
 *   - `jingu-2026-results`               … 明治神宮大会（高校の部）の結果
 *
 *   node scripts/verify-column-seo2.mjs
 *
 * 学校マスタは一時フォルダの控え（無ければ先に `node --env-file=.env.local scripts/check-public-index.mjs`）。
 * Supabase には触れない。作りは `verify-column-two.mjs` と同じ。終了コード 0 ＝ すべて一致。
 * ★推薦校の一覧は `senbatsu-21seiki-recommended.json`（日本高野連の一覧の控え）。**控えを取り直したら回し直すこと。**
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
const sb = await jiti.import("@/lib/senbatsu-21seiki");
const ct = await jiti.import("@/lib/content/senbatsu-21seiki");
const tf = await jiti.import("@/lib/data/twenty-first-century");
const jc = await jiti.import("@/lib/jingu-champions");
const { COLUMNS } = await jiti.import("@/lib/content/columns");
const index = idx.buildSchoolNameIndex(rows, "koshien");
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const snap = JSON.parse(fs.readFileSync(path.join(ROOT, "src/lib/data/senbatsu-21seiki-recommended.json"), "utf8"));

let totalNg = 0;
function runColumn(slug, body) {
  const column = COLUMNS.find((c) => c.slug === slug);
  if (!column) { console.error(`コラム ${slug} が見つかりません`); process.exit(2); }
  console.log(`\n=== ${slug} ===`);
  const text = [column.title, ...column.lead, ...column.sections.flatMap((s) => [s.heading ?? "", s.body])].join("\n");
  // 21世紀枠の「21」は名前の一部。リンクの URL に出る数字も数えない
  const usedNumbers = new Set((text.replace(/21世紀|\]\([^)]*\)/g, "").match(/\d+/g) ?? []).map(Number));
  const covered = new Set();
  let ng = 0;
  const fact = (label, ok, nums, detail = "") => {
    console.log(`${ok ? "OK" : "NG"}  ${label}${ok || !detail ? "" : `  ← ${detail}`}`);
    if (!ok) ng += 1;
    for (const n of nums) covered.add(n);
  };
  const mustSay = (list) => { for (const p of list) fact("本文に「" + p + "」と書いてある", text.includes(p), []); };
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
// 21世紀枠の推薦校
// ------------------------------------------------------------------
runColumn("koshien-21seiki-recommended-2027", ({ fact, mustSay }) => {
  const isPub = (r) => {
    const short = sb.shortRecommendedName(r.school);
    return !!index.find(short, r.prefecture) || !!ct.RECOMMENDED_SCHOOL_OVERRIDES[short];
  };
  const cur = snap["2027"];
  const ann = cur.rows.filter((r) => r.school);
  const key = (r) => r.announced.month * 100 + r.announced.day;
  fact("2027年の一覧の更新は2026年11月17日17時。47都道府県のうち46が発表（北海道が未発表）",
    cur.updatedAt === "2026年11月17日 17:00" && cur.rows.length === 47 && ann.length === 46 &&
    eq(cur.rows.filter((r) => !r.school).map((r) => r.prefecture), ["北海道"]), [2026, 11, 17, 47, 46]);
  fact("発表日は10月15日から11月17日", Math.min(...ann.map(key)) === 1015 && Math.max(...ann.map(key)) === 1117, [10, 15]);
  const pub = ann.filter(isPub);
  fact("推薦校46校のうち公立・国立・高専は38校、私立は8校（江戸川学園取手・足利大附・山村学園・東京学館・日大二・高岡第一・麗澤瑞浪・洛星）",
    pub.length === 38 && eq(ann.filter((r) => !isPub(r)).map((r) => sb.shortRecommendedName(r.school)).sort(),
      ["江戸川学園取手", "足利大附", "山村学園", "東京学館", "日大二", "高岡第一", "麗澤瑞浪", "洛星"].sort()), [38, 8]);
  const rec = {};
  for (const r of ann) rec[r.record] = (rec[r.record] ?? 0) + 1;
  fact("秋季大会の成績は優勝1・準優勝5・第3位3・ベスト4 17・ベスト8 15・ベスト16 5",
    eq(Object.entries(rec).sort(), Object.entries({ 優勝: 1, 準優勝: 5, 第3位: 3, ベスト4: 17, ベスト8: 15, ベスト16: 5 }).sort()), [1, 5, 3, 17, 15, 16, 4, 8], JSON.stringify(rec));
  const top = ann.filter((r) => ["優勝", "準優勝"].includes(r.record)).map((r) => `${r.prefecture}${sb.shortRecommendedName(r.school)}:${r.record}:${isPub(r)}`).sort();
  fact("優勝は沖縄コザ（公立）、準優勝は秋田新屋・宮城仙台第一・徳島海部が公立、埼玉山村学園・富山高岡第一が私立",
    eq(top, ["沖縄コザ:優勝:true", "秋田新屋:準優勝:true", "宮城仙台第一:準優勝:true", "徳島海部:準優勝:true", "埼玉山村学園:準優勝:false", "富山高岡第一:準優勝:false"].sort()), [], JSON.stringify(top));
  const slugOf = (n, p) => index.find(n, p)?.slug;
  fact("リンク先の学校ページ: コザ=koza・海部=kaifu・高知農=kochinogyo・長崎西=nagasakinishi",
    slugOf("コザ", "沖縄") === "koza" && slugOf("海部", "徳島") === "kaifu" && slugOf("高知農", "高知") === "kochinogyo" && slugOf("長崎西", "長崎") === "nagasakinishi", []);
  const prev = ct.SENBATSU_21SEIKI_PREVIOUS[2027];
  const old = snap["2026"];
  fact("第98回は9地区の候補校（12月12日発表）から高知農・長崎西の2校が選ばれた（選出校は大会の出場校の2026年と一致）",
    prev.edition === 98 && prev.candidatesDate === "2025年12月12日" && prev.candidates.length === 9 &&
    eq(prev.candidates.filter((c) => c.selected).map((c) => c.school).sort(), ["長崎西", "高知農"].sort()) &&
    eq(tf.TWENTY_FIRST_CENTURY_BERTHS.filter((b) => b.year === 2026).map((b) => b.displayName).sort(), ["高知農", "長崎西"].sort()),
    [98, 9, 12, 2], JSON.stringify(tf.TWENTY_FIRST_CENTURY_BERTHS.filter((b) => b.year === 2026).map((b) => b.displayName)));
  const rc = (s, p) => old.rows.find((r) => r.prefecture === p)?.record;
  fact("選出の2校の秋季成績は高知農ベスト8・長崎西準優勝", rc("高知農", "高知") === "ベスト8" && rc("長崎西", "長崎") === "準優勝", []);
  const cr = prev.candidates.map((c) => ({ s: c.school, r: old.rows.find((r) => r.prefecture === c.prefecture)?.record ?? null }));
  const known = cr.filter((c) => c.r);
  const cnt = {};
  for (const c of known) cnt[c.r] = (cnt[c.r] ?? 0) + 1;
  fact("候補校9校のうち成績が一覧にあるのは8校（ベスト4が5・準優勝が2〔若狭・長崎西〕・ベスト8が1〔高知農〕）。高知農が最も下",
    known.length === 8 && eq(cnt, { ベスト4: 5, 準優勝: 2, ベスト8: 1 }) &&
    eq(known.filter((c) => c.r === "準優勝").map((c) => c.s).sort(), ["若狭", "長崎西"].sort()) && known.filter((c) => c.r === "ベスト8")[0].s === "高知農" &&
    cr.filter((c) => !c.r).length === 1, [8, 5, 2, 1]);
  fact("21世紀枠は2001〜2026年に70枠", tf.TWENTY_FIRST_CENTURY_BERTHS.length === 70 && Math.min(...tf.TWENTY_FIRST_CENTURY_BERTHS.map((b) => b.year)) === 2001 && Math.max(...tf.TWENTY_FIRST_CENTURY_BERTHS.map((b) => b.year)) === 2026, [2001, 2026, 70]);
  const s27 = ct.SENBATSU_21SEIKI[2027];
  fact("2027年は第99回。選考委員会1月29日・抽選会3月5日・大会3月19日から",
    s27.edition === 99 && s27.schedule.committee.includes("1月29日") && s27.schedule.draw.includes("3月5日") && s27.schedule.period.includes("3月19日"), [2027, 99, 1, 29, 3, 5, 19]);
  mustSay([
    "一覧は2026年11月17日17時の更新時点のものです", "47都道府県のうち46が発表されています。北海道は、この時点では未発表です", "10月15日から11月17日にかけて",
    "推薦校46校のうち、公立・国立・高専は38校です。私立は8校",
    "優勝が1校、準優勝が5校、第3位が3校、ベスト4が17校、ベスト8が15校、ベスト16が5校",
    "高知の[高知農](/schools/kochinogyo)と長崎の[長崎西](/schools/nagasakinishi)の2校",
    "9地区の候補校が選ばれ、12月12日に発表されました", "成績が一覧にあるのは8校で、ベスト4が5校、準優勝が2校（福井の若狭と長崎西）、ベスト8が1校（高知農）",
    "高知農がベスト8、長崎西が準優勝", "2001年から2026年までに70枠が選ばれています",
    "選考委員会が1月29日、組み合わせ抽選会が3月5日、大会は3月19日から", "第99回",
  ]);
});

// ------------------------------------------------------------------
// 神宮 2026
// ------------------------------------------------------------------
runColumn("jingu-2026-results", ({ fact, mustSay }) => {
  const d = jc.listJinguChampions(index.find);
  const r0 = d.rows[0];
  fact("2026年は第57回。横浜（関東・神奈川）が常葉大菊川（東海・静岡）に4対1、出場10校。決勝の2校はどちらも公立等ではない",
    r0.entry.year === 2026 && r0.entry.no === 57 && r0.champion.name === "横浜" && r0.champion.region === "関東" && r0.champion.prefecture === "神奈川" &&
    r0.runnerUp.name === "常葉大菊川" && r0.runnerUp.region === "東海" && r0.entry.score === "4-1" && r0.entry.schoolCount === 10 &&
    !r0.champion.school && !r0.runnerUp.school, [2026, 57, 4, 1, 10]);
  const at = (y) => d.rows.find((r) => r.entry.year === y);
  fact("2024年は第55回で横浜が優勝、2025年は第56回で九州国際大付（福岡）が神戸国際大付（兵庫）に11対1",
    at(2024).entry.no === 55 && at(2024).champion.name === "横浜" && at(2025).entry.no === 56 && at(2025).champion.name === "九州国際大付" &&
    at(2025).champion.prefecture === "福岡" && at(2025).runnerUp.name === "神戸国際大付" && at(2025).runnerUp.prefecture === "兵庫" && at(2025).entry.score === "11-1",
    [2024, 55, 2025, 56, 11, 1]);
  fact("1973年の第4回から、中止2回をのぞいて52大会", d.rows.length === 52 && d.cancelled.length === 2 && Math.min(...d.rows.map((r) => r.entry.year)) === 1973 && at(1973).entry.no === 4, [1973, 4, 2, 52]);
  const reg = d.byRegion.map((r) => `${r.region}${r.total}`);
  fact("優勝は東京10・東北7・北信越7・東海6・九州6・近畿5・四国5・関東4・北海道2。中国は優勝なし",
    eq(reg, ["東京10", "東北7", "北信越7", "東海6", "九州6", "近畿5", "四国5", "関東4", "北海道2"]) && eq(d.noTitleRegions, ["中国"]) && d.byRegion.reduce((n, r) => n + r.total, 0) === 52,
    [10, 7, 6, 5, 4, 2], JSON.stringify(reg));
  const pf = d.byPrefecture.slice(0, 7).map((r) => `${r.name}${r.total}`);
  fact("都道府県別は東京10・宮城6・神奈川4・大阪4・福岡3・石川3・高知3（上位7）。8位以降は2回以下",
    eq(pf, ["東京10", "宮城6", "神奈川4", "大阪4", "福岡3", "石川3", "高知3"]) && d.byPrefecture[7].total <= 2, [3]);
  const last10 = d.rows.slice(0, 10);
  const cnt = {};
  for (const r of last10) cnt[r.champion.region] = (cnt[r.champion.region] ?? 0) + 1;
  fact("直近10大会は2016〜2026年（2020年は中止）。近畿3・関東2・九州/北信越/東海/北海道/四国が1",
    Math.min(...last10.map((r) => r.entry.year)) === 2016 && !d.rows.some((r) => r.entry.year === 2020) && d.cancelled.some((c) => c.year === 2020) &&
    eq(cnt, { 関東: 2, 九州: 1, 北信越: 1, 近畿: 3, 東海: 1, 北海道: 1, 四国: 1 }), [2016, 2020, 10, 3, 2, 1], JSON.stringify(cnt));
  fact("1点差の決勝は15回", d.rows.filter((r) => { const [a, b] = r.entry.score.split("-").map(Number); return a - b === 1; }).length === 15, [15]);
  const pr = d.publicRows;
  fact("公立の優勝・準優勝は15大会、優勝は5回。1973〜1975は公立が続けて優勝",
    pr.length === 15 && pr.filter((r) => r.champion.school).length === 5 && [1973, 1974, 1975].every((y) => at(y).champion.school), [5, 1973, 1975]);
  const all = d.rows.filter((r) => r.tournament);
  fact("全試合を収録している大会は25大会（2026年を含む）", all.length === 25 && at(2026).tournament !== null && all.every((r) => r.entry.year >= 1999), [25]);
  mustSay([
    "第57回大会は、関東の横浜（神奈川）が、東海の常葉大菊川（静岡）を4対1で破って優勝しました。出場校は10校",
    "横浜は、2024年の第55回大会も優勝しています。2025年の第56回大会は、九州国際大付（福岡）が神戸国際大付（兵庫）を11対1で破りました",
    "1973年の第4回大会から、中止になった2回をのぞいて52大会",
    "東京が10回で最も多く、東北と北信越が7回ずつ、東海と九州が6回ずつ、近畿と四国が5回ずつ、関東が4回、北海道が2回です。中国地区の優勝は、まだありません",
    "東京が10回、宮城が6回、神奈川と大阪が4回ずつ、福岡と石川と高知が3回ずつ",
    "直近の10大会（2016年から2026年。2020年は中止）では、近畿が3回、関東が2回、九州と北信越と東海と北海道と四国が1回ずつ",
    "決勝のうち、1点差だったのは15回", "52大会のうち15大会で、優勝は5回です。1973年から1975年の3年は、公立高校が続けて優勝しました",
    "全試合を収録している大会は25大会あり、[2026年大会の全試合](/jingu/2026)も",
  ]);
});

console.log(totalNg === 0 ? "\nすべて一致しました。" : `\n${totalNg} 件の不一致があります。`);
process.exit(totalNg === 0 ? 0 : 1);
