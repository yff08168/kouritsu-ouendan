/**
 * コラム2本の数字を、サイトの生成物と突き合わせる。
 *   - `koshien-public-spring-summer` … 春の選抜と夏の選手権 ― 公立高校の出場を季節で見る
 *   - `koshien-public-old-names`     … 校名が変わった公立高校 ― 甲子園の記録に残る呼び名
 *
 *   node scripts/verify-column-two.mjs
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
const nt = await jiti.import("@/lib/national-tournaments");
const { COLUMNS } = await jiti.import("@/lib/content/columns");
const resolve = idx.buildSchoolNameIndex(rows, "koshien").find;
const years = kp.listPublicYears(resolve);
const pc = kp.listPublicChampions(resolve);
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

const tours = [];
for (const y of years) for (const s of y.tournaments) tours.push({ y: y.year, season: s.tournament.season, s });

// ------------------------------------------------------------------
// 春と夏
// ------------------------------------------------------------------
runColumn("koshien-public-spring-summer", ({ fact, mustSay }) => {
  const st = { spring: { n: 0, w: 0, t: 0 }, summer: { n: 0, w: 0, t: 0 } };
  const decN = { spring: {}, summer: {} };
  const bySchool = new Map();
  let sp2001 = 0, c21 = 0;
  for (const { y, season, s } of tours) {
    st[season].t += 1;
    for (const e of s.entrants) {
      st[season].n += 1;
      st[season].w += e.wins;
      decN[season][decade(y)] = (decN[season][decade(y)] ?? 0) + 1;
      const k = e.slug ?? `unlinked:${e.name}`;
      const c = bySchool.get(k) ?? { sp: 0, su: 0, name: e.name };
      c[season === "spring" ? "sp" : "su"] += 1;
      bySchool.set(k, c);
      if (season === "spring" && y >= 2001) { sp2001 += 1; if (s.twentyFirst.has(e.slug)) c21 += 1; }
    }
  }
  fact("春は大会97・のべ1249校・勝利1007、夏は大会105・のべ1811校・勝利1515",
    st.spring.t === 97 && st.spring.n === 1249 && st.spring.w === 1007 && st.summer.t === 105 && st.summer.n === 1811 && st.summer.w === 1515,
    [97, 1249, 1007, 105, 1811, 1515], JSON.stringify(st));
  fact("春の年代別（1920年代53〜2020年代41）。最多は1970年代",
    eq(decN.spring, { 1920: 53, 1930: 136, 1940: 72, 1950: 142, 1960: 154, 1970: 164, 1980: 151, 1990: 130, 2000: 121, 2010: 85, 2020: 41 }) &&
    Math.max(...Object.values(decN.spring)) === decN.spring[1970],
    [1920, 53, 1930, 136, 1940, 72, 1950, 142, 1960, 154, 1970, 164, 1980, 151, 1990, 130, 2000, 121, 2010, 85, 2020, 41], JSON.stringify(decN.spring));
  fact("夏の年代別（1910年代37〜2020年代57）。最多は1980年代",
    eq(decN.summer, { 1910: 37, 1920: 124, 1930: 127, 1940: 81, 1950: 193, 1960: 209, 1970: 230, 1980: 263, 1990: 203, 2000: 163, 2010: 124, 2020: 57 }) &&
    Math.max(...Object.values(decN.summer)) === decN.summer[1980],
    [1910, 37, 124, 127, 81, 193, 209, 230, 263, 203, 163, 124, 57], JSON.stringify(decN.summer));
  const v = [...bySchool.values()];
  fact("甲子園に出た公立は697校（春夏288・春だけ154・夏だけ255）",
    v.length === 697 && v.filter((c) => c.sp && c.su).length === 288 && v.filter((c) => !c.su).length === 154 && v.filter((c) => !c.sp).length === 255,
    [697, 288, 154, 255]);
  const top = [...v].sort((a, b) => b.sp + b.su - (a.sp + a.su)).slice(0, 5).map((c) => `${c.name}${c.sp + c.su}:${c.sp}/${c.su}`);
  fact("出場回数は岐阜商業57（春27夏30）・高松商業51（29/22）・熊本工業45（22/23）・広島商業44（22/22）・静岡43（17/26）",
    eq(top, ["岐阜商業高校57:27/30", "高松商業高校51:29/22", "熊本工業高校45:22/23", "広島商業高校44:22/22", "静岡高校43:17/26"]),
    [57, 27, 30, 51, 29, 22, 45, 23, 44, 43, 17, 26], JSON.stringify(top));
  fact("2001年以降の春の公立は235校、うち21世紀枠は66校", sp2001 === 235 && c21 === 66, [2001, 235, 66]);
  const all = nt.listKoshienTournaments();
  fact("2020年は春も夏も大会が無い（記録にも2020年の大会が無い）。2026年まで", !all.some((t) => t.year === 2020) && Math.max(...all.map((t) => t.year)) === 2026, [2020, 2026]);
  mustSay([
    "春の選抜が1249校、夏の選手権が1811校です。勝った試合の数（のべ）は、春が1007、夏が1515です。記録のある大会は、春が97、夏が105",
    "1920年代が53、1930年代が136、1940年代が72、1950年代が142、1960年代が154、1970年代が164、1980年代が151、1990年代が130、2000年代が121、2010年代が85、2020年代が41です。もっとも多いのは1970年代",
    "1910年代が37、1920年代が124、1930年代が127、1940年代が81、1950年代が193、1960年代が209、1970年代が230、1980年代が263、1990年代が203、2000年代が163、2010年代が124、2020年代が57です。もっとも多いのは1980年代",
    "697校です。そのうち、春にも夏にも出たのは288校、春だけが154校、夏だけが255校",
    "岐阜商業の57回（春27回、夏30回）です。高松商業が51回（春29回、夏22回）、熊本工業が45回（春22回、夏23回）、広島商業が44回（春22回、夏22回）、静岡が43回（春17回、夏26回）",
    "春に出場した公立高校は235校で、そのうち66校が21世紀枠", "2020年は春も夏も大会が中止になりました",
  ]);
});

// ------------------------------------------------------------------
// 呼び名
// ------------------------------------------------------------------
runColumn("koshien-public-old-names", ({ fact, mustSay }) => {
  let total = 0, alias = 0;
  const dec = {};
  const bySchool = new Map();
  const champs = [];
  for (const { y, season, s } of tours) {
    for (const e of s.entrants) {
      total += 1;
      if (!e.alias) continue;
      alias += 1;
      dec[decade(y)] = (dec[decade(y)] ?? 0) + 1;
      const k = e.slug ?? `unlinked:${e.name}`;
      const c = bySchool.get(k) ?? { name: e.name, n: 0, disp: new Set() };
      c.n += 1; c.disp.add(e.display);
      bySchool.set(k, c);
      if (e.result === "優勝") champs.push({ y, season, display: e.display, name: e.name });
    }
  }
  fact("公立の出場はのべ3060、呼び名が今の校名と違うのは799、学校の数にすると226", total === 3060 && alias === 799 && bySchool.size === 226, [3060, 799, 226]);
  fact("年代別（1910年代35〜2020年代13）。最多は1930年代",
    eq(dec, { 1910: 35, 1920: 126, 1930: 158, 1940: 87, 1950: 59, 1960: 69, 1970: 71, 1980: 68, 1990: 52, 2000: 35, 2010: 26, 2020: 13 }) &&
    Math.max(...Object.values(dec)) === dec[1930],
    [1910, 35, 1920, 126, 1930, 158, 1940, 87, 1950, 59, 1960, 69, 1970, 71, 1980, 68, 1990, 52, 2000, 2010, 26, 2020, 13], JSON.stringify(dec));
  fact("公立の優勝75大会のうち、呼び名が今と違う優勝は28大会（優勝した出場の総数も75）",
    pc.champions.length === 75 && champs.length === 28, [75, 28]);
  const at = (y, disp, name) => champs.some((c) => c.y === y && c.display === disp && c.name.startsWith(name));
  fact("1915京都二中→鳥羽・1917愛知一中→旭丘・1919神戸一中→神戸・1926静岡中→静岡・1948京都一商→西京・1964徳島海南→海部・1984取手二→取手第二・1995観音寺中央→観音寺総合",
    at(1915, "京都二中", "鳥羽") && at(1917, "愛知一中", "旭丘") && at(1919, "神戸一中", "神戸") && at(1926, "静岡中", "静岡") &&
    at(1948, "京都一商", "西京") && at(1964, "徳島海南", "海部") && at(1984, "取手二", "取手第二") && at(1995, "観音寺中央", "観音寺総合"),
    [1915, 1917, 1919, 1926, 1948, 1964, 1984, 1995]);
  fact("和歌山中は1921・1922・1927に優勝（桐蔭）", [1921, 1922, 1927].every((y) => at(y, "和歌山中", "桐蔭")), [1921, 1922, 1927]);
  fact("いちばん古い呼び名つき優勝は1915年", Math.min(...champs.map((c) => c.y)) === 1915, []);
  const top = [...bySchool.values()].sort((a, b) => b.n - a.n).slice(0, 5).map((c) => `${c.name}${c.n}`);
  fact("呼び名が違う出場は岐阜商業57・広島商業44・桐蔭29・静岡19・神港橘17（上位5。同数なし）",
    eq(top, ["岐阜商業高校57", "広島商業高校44", "桐蔭高校29", "静岡高校19", "神港橘高校17"]), [57, 44, 29, 19, 17], JSON.stringify(top));
  const names = (n) => [...bySchool.values()].find((c) => c.name === n)?.disp;
  fact("岐阜商業の呼び名は県岐阜商・岐阜商、広島商業は広島商、桐蔭は和歌山中",
    eq([...names("岐阜商業高校")].sort(), ["岐阜商", "県岐阜商"]) && eq([...names("広島商業高校")], ["広島商"]) && eq([...names("桐蔭高校")], ["和歌山中"]), []);
  mustSay([
    "3060校のうち、大会記事の呼び名がいまの校名と違うのは799校です。学校の数にすると226校",
    "1910年代が35、1920年代が126、1930年代が158、1940年代が87、1950年代が59、1960年代が69、1970年代が71、1980年代が68、1990年代が52、2000年代が35、2010年代が26、2020年代が13です。もっとも多いのは1930年代",
    "75大会のうち、大会記事の呼び名がいまの校名と違う優勝は28大会",
    "1915年は、京都二中が優勝しました。現在の鳥羽高校", "1917年の愛知一中は旭丘高校、1919年の神戸一中は神戸高校、1921年と1922年と1927年の和歌山中は桐蔭高校、1926年の静岡中は静岡高校",
    "1948年の京都一商（現在の西京高校）、1964年の徳島海南（現在の海部高校）、1984年の取手二（取手第二高校）、1995年の観音寺中央（観音寺総合高校）",
    "岐阜商業の57回です。大会記事は「県岐阜商」「岐阜商」と書いています。広島商業が44回で、記事の呼び名は「広島商」です。桐蔭が29回で、呼び名は「和歌山中」です。静岡が19回、神港橘が17回",
  ]);
});

console.log(totalNg === 0 ? "\nすべて一致しました。" : `\n${totalNg} 件の不一致があります。`);
process.exit(totalNg === 0 ? 0 : 1);
