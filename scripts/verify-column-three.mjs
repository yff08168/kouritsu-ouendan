/**
 * 下書きコラム3本の数字を、サイトの生成物と突き合わせる。
 *   - `jingu-public-finals`        … 明治神宮大会で決勝に進んだ公立高校
 *   - `koshien-public-prefectures` … 公立高校の甲子園出場を都道府県で見る
 *   - `koshien-public-vs-public`   … 公立どうしの対戦
 *
 *   node scripts/verify-column-three.mjs
 *
 * 学校マスタは一時フォルダの控え（無ければ先に `node --env-file=.env.local scripts/check-public-index.mjs`）。
 * Supabase には触れない。作りは `verify-column-koshien-more.mjs` と同じ
 * （本文の数字が全部検算の対象か／主張の文言が本文にそのまま書いてあるか）。終了コード 0 ＝ すべて一致。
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
const jc = await jiti.import("@/lib/jingu-champions");
const { COLUMNS } = await jiti.import("@/lib/content/columns");
const resolve = idx.buildSchoolNameIndex(rows, "koshien").find;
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
  if (column.published) { console.log("NG  公開済みになっています（この3本は運営者の指示があるまで下書き）"); totalNg += 1; }
  const text = [column.title, ...column.lead, ...column.sections.flatMap((s) => [s.heading ?? "", s.body])].join("\n");
  const usedNumbers = new Set((text.replace(/\]\([^)]*\)/g, "").match(/\d+/g) ?? []).map(Number));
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
// 神宮
// ------------------------------------------------------------------
runColumn("jingu-public-finals", ({ fact, mustSay }) => {
  const jd = jc.listJinguChampions(resolve);
  const pr = jd.publicRows;
  const isPub = (s) => !!s.school;
  const champs = pr.filter((r) => isPub(r.champion)).map((r) => `${r.entry.year}${r.champion.name}`).sort();
  const rus = pr.filter((r) => isPub(r.runnerUp)).map((r) => `${r.entry.year}${r.runnerUp.name}`).sort();
  fact("高校の部は第4回（1973年）から。中止2回をのぞく52大会", jd.rows.length === 52 && jd.cancelled.length === 2 &&
    Math.min(...jd.rows.map((r) => r.entry.year)) === 1973 && jd.rows.find((r) => r.entry.year === 1973)?.entry.no === 4, [4, 1973, 2, 52]);
  fact("公立の優勝または準優勝は15大会（優勝5・準優勝10・両方公立の決勝は無い）",
    pr.length === 15 && champs.length === 5 && rus.length === 10 && !pr.some((r) => isPub(r.champion) && isPub(r.runnerUp)), [15, 5, 10]);
  fact("優勝は1973若狭・1974福井商・1975徳島商・1999四日市工・2015高松商",
    eq(champs, ["1973若狭", "1974福井商", "1975徳島商", "1999四日市工", "2015高松商"].sort()), [1973, 1974, 1975, 1999, 2015], JSON.stringify(champs));
  fact("準優勝は1976大田・1977高知商・1978市神港・1979鳴門・1981大府・1987明石・1990木本・1995福井商・1997沖縄水産・2024広島商",
    eq(rus, ["1976大田", "1977高知商", "1978市神港", "1979鳴門", "1981大府", "1987明石", "1990木本", "1995福井商", "1997沖縄水産", "2024広島商"].sort()),
    [1976, 1977, 1978, 1979, 1981, 1987, 1990, 1995, 1997, 2024], JSON.stringify(rus));
  const dec = {};
  for (const r of pr) dec[decade(r.entry.year)] = (dec[decade(r.entry.year)] ?? 0) + 1;
  fact("年代別は1970年代7・1980年代2・1990年代4・2010年代1・2020年代1（これで全部）",
    eq(dec, { 1970: 7, 1980: 2, 1990: 4, 2010: 1, 2020: 1 }), [1970, 7, 1980, 2, 1990, 4, 2010, 1, 2020, 1], JSON.stringify(dec));
  const first3 = jd.rows.filter((r) => r.entry.year <= 1975).sort((a, b) => a.entry.year - b.entry.year);
  fact("最初の3年（1973〜1975）はどれも公立が優勝", first3.length === 3 && first3.every((r) => isPub(r.champion)), [3]);
  const sc = (y) => pr.find((r) => r.entry.year === y).entry.score;
  fact("1999年の四日市工は14対13、2015年の高松商は8対3", sc(1999) === "14-13" && sc(2015) === "8-3", [14, 13, 8]);
  const oneRun = pr.filter((r) => { const [a, b] = r.entry.score.split("-").map(Number); return a - b === 1; }).length;
  fact("1点差の決勝は6回", oneRun === 6, [6]);
  mustSay([
    "中止になった2回をのぞいて52大会が開かれています。そのうち、公立高校が優勝または準優勝したのは15大会です。優勝が5回、準優勝が10回",
    "1970年代が7回、1980年代が2回、1990年代が4回、2010年代が1回、2020年代が1回",
    "1973年の若狭、1974年の福井商、1975年の徳島商、1999年の四日市工、2015年の高松商",
    "最初の3年は、公立高校が続けて優勝しました", "1999年の四日市工は14対13、2015年の高松商は8対3",
    "1976年の大田、1977年の高知商、1978年の市神港、1979年の鳴門、1981年の大府、1987年の明石、1990年の木本、1995年の福井商、1997年の沖縄水産、2024年の広島商",
    "15大会のうち、1点差の決勝は6回", "第4回の1973年から",
  ]);
});

// ------------------------------------------------------------------
// 都道府県
// ------------------------------------------------------------------
runColumn("koshien-public-prefectures", ({ fact, mustSay }) => {
  const years = kp.listPublicYears(resolve);
  const n = {}, w = {};
  let total = 0;
  for (const y of years) for (const s of y.tournaments) for (const e of s.entrants) {
    total += 1;
    const p = e.pref ?? "?";
    n[p] = (n[p] ?? 0) + 1;
    w[p] = (w[p] ?? 0) + e.wins;
  }
  fact("公立の出場はのべ3060校", total === 3060 && years.reduce((t, y) => t + y.entrantCount, 0) === 3060, [3060]);
  const byN = Object.entries(n).sort((a, b) => b[1] - a[1]);
  fact("のべ出場校数は和歌山160・静岡127・徳島122・愛媛121・山口113（上位5県。同数なし）",
    eq(byN.slice(0, 5), [["和歌山", 160], ["静岡", 127], ["徳島", 122], ["愛媛", 121], ["山口", 113]]) && byN[4][1] > byN[5][1], [160, 127, 122, 121, 113]);
  const over100 = byN.filter(([, c]) => c >= 100);
  fact("のべ100校を超えるのは7県（上の5県に兵庫108・香川106）",
    over100.length === 7 && n["兵庫"] === 108 && n["香川"] === 106 && over100.every(([p]) => ["和歌山", "静岡", "徳島", "愛媛", "山口", "兵庫", "香川"].includes(p)), [100, 7, 108, 106, 5]);
  const byW = Object.entries(w).sort((a, b) => b[1] - a[1]);
  fact("勝利数は和歌山164・愛媛162・徳島144・兵庫118・岐阜108（上位5県。6位は108未満）",
    eq(byW.slice(0, 5), [["和歌山", 164], ["愛媛", 162], ["徳島", 144], ["兵庫", 118], ["岐阜", 108]]) && byW[5][1] < 108, [164, 162, 144, 118, 108]);
  fact("静岡と山口は勝利数の上位5県に入っていない", !byW.slice(0, 5).some(([p]) => p === "静岡" || p === "山口"), []);
  mustSay([
    "のべ3060校", "和歌山の160校です。静岡が127校、徳島が122校、愛媛が121校、山口が113校と続きます",
    "のべ100校を超えているのは、この5県に兵庫（108校）と香川（106校）を加えた7県",
    "和歌山が164、愛媛が162、徳島が144、兵庫が118、岐阜が108",
    "静岡と山口が上位でしたが、勝利数の上位5県には入っていません",
  ]);
});

// ------------------------------------------------------------------
// 公立どうし
// ------------------------------------------------------------------
runColumn("koshien-public-vs-public", ({ fact, mustSay }) => {
  const games = JSON.parse(fs.readFileSync(path.join(ROOT, "src/lib/data/koshien-games.json"), "utf8"));
  const scored = games.filter((g) => g.teams.length === 2 && g.teams.every((t) => t.score != null));
  const pub = (t) => !!resolve(t.display, t.pref);
  const both = scored.filter((g) => pub(g.teams[0]) && pub(g.teams[1]));
  fact("得点まで収録している試合は6188、両チームとも公立は1259（およそ5試合に1試合）",
    scored.length === 6188 && games.length === 6188 && both.length === 1259 && Math.abs(both.length / scored.length - 0.2) < 0.01, [6188, 1259, 5, 1]);
  const dec = {};
  for (const g of both) dec[decade(g.year)] = (dec[decade(g.year)] ?? 0) + 1;
  fact("年代別は1910年代10・1920年代51・1930年代107・1940年代90・1950年代206・1960年代192・1970年代195・1980年代173・1990年代120・2000年代72・2010年代32・2020年代11",
    eq(dec, { 1910: 10, 1920: 51, 1930: 107, 1940: 90, 1950: 206, 1960: 192, 1970: 195, 1980: 173, 1990: 120, 2000: 72, 2010: 32, 2020: 11 }),
    [1910, 10, 1920, 51, 1930, 107, 1940, 90, 1950, 206, 1960, 192, 1970, 195, 1980, 173, 1990, 120, 2000, 72, 2010, 32, 2020, 11], JSON.stringify(dec));
  fact("最多は1950年代。1950〜1980年代は10年ごとに170試合以上。1990年代以降は年代ごとに減る（120→72→32）",
    Math.max(...Object.values(dec)) === dec[1950] && [1950, 1960, 1970, 1980].every((d) => dec[d] >= 170) && dec[1990] > dec[2000] && dec[2000] > dec[2010], [170, 206]);
  fact("2020は大会が開かれていない（2020年の試合が無い）", !games.some((g) => g.year === 2020) && Math.max(...games.map((g) => g.year)) === 2026, [2020, 2026]);
  const rd = {};
  for (const g of both) rd[g.round] = (rd[g.round] ?? 0) + 1;
  fact("回戦別は1回戦524・2回戦403・3回戦66・準々決勝146・準決勝84（決勝36は本文に書かない）",
    rd["1回戦"] === 524 && rd["2回戦"] === 403 && rd["3回戦"] === 66 && rd["準々決勝"] === 146 && rd["準決勝"] === 84 &&
    rd["決勝"] === 36 && Object.values(rd).reduce((a, b) => a + b, 0) === 1259, [524, 403, 927, 66, 146, 84, 2, 3]);
  fact("1回戦と2回戦の合計は927", rd["1回戦"] + rd["2回戦"] === 927, []);
  const walk = games.filter((g) => g.teams.some((t) => t.score == null)).length;
  fact("得点の無い試合は収録に無い（不戦勝は別扱い）", walk === 0, []);
  mustSay([
    "6188試合です。そのうち、両チームとも公立高校だったのは1259試合で、およそ5試合に1試合",
    "1910年代が10、1920年代が51、1930年代が107、1940年代が90、1950年代が206、1960年代が192、1970年代が195、1980年代が173、1990年代が120、2000年代が72、2010年代が32、2020年代が11",
    "もっとも多かったのは1950年代の206試合",
    "1950年代から1980年代までは10年ごとに170試合以上でしたが、1990年代以降は年代ごとに減っています",
    "1回戦が524試合、2回戦が403試合で、この2つで927試合", "3回戦が66試合、準々決勝が146試合、準決勝が84試合",
  ]);
});

console.log(totalNg === 0 ? "\nすべて一致しました。" : `\n${totalNg} 件の不一致があります。`);
process.exit(totalNg === 0 ? 0 : 1);
