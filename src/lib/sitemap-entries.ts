import type { MetadataRoute } from "next";
import { SITE, ALL_DISTRICT_SLUGS, PREFECTURES, RANKINGS } from "@/lib/constants";
import {
  getAllSchoolSlugs,
  getIndexableSchoolSlugs,
  getSchoolNameIndex,
} from "@/lib/queries/schools";
import { listPublicYearsWithEntrants } from "@/lib/koshien-public";
import { GUIDES } from "@/lib/content/guides";
import { COLUMNS } from "@/lib/content/columns";
import { getAllNewsSlugs } from "@/lib/queries/news";
import { getAllPhenomenonSlugs } from "@/lib/queries/phenomena";
import { getAllFeatureSlugs } from "@/lib/queries/features";
import { getRegionalDistrict } from "@/lib/regional-results";
import { listTournaments } from "@/lib/regional-tournaments";
import { livePrefectures } from "@/lib/live/hsb";
import { jinguFeatureYear } from "@/lib/jingu-live";
import { AUTUMN_SUMMARY_YEARS } from "@/lib/autumn-summary";
import { snapshotUpdated, snapshotYears } from "@/lib/senbatsu-21seiki";
import { SENBATSU_21SEIKI } from "@/lib/content/senbatsu-21seiki";
import {
  listJinguTournaments,
  listKoshienTournaments,
} from "@/lib/national-tournaments";
import { vsPath } from "@/lib/head-to-head";
import { getRegionalSchoolSlugs } from "@/lib/school-index";
import { listArchiveYears } from "@/lib/archive";
import { PRO_ALUMNI_INDEX } from "@/lib/data/pro-alumni/loaders";
import { proRegionCounts } from "@/lib/pro-alumni";

const url = (path: string) => new URL(path, SITE.url).toString();

/*
  ★★★**サイトマップは種類ごとに分けてある**（2026-11-03。**1枚 → 5枚**）。

  ★**なぜ分けたか** —— 障害でクロールが 1日480件 → 134件 に落ちたまま、
  **未登録7,820件のうち7,010件が「検出 - インデックス未登録」**（見つけてはいるが
  取りに来ていない）。**どの種類が順番待ちで止まっているのかが、1枚のままでは分からない。**
  ★★**Search Console はサイトマップごとにインデックス状況を出す**ので、
  分ければ「`/vs/` が本当に飢えているのか」を当て推量でなく数字で確かめられる。
  ★**クロール予算そのものは増えない。** 増えるのは分かることだけ。

  ★★**`/sitemap.xml` は「サイトマップ索引」になった**（`src/app/sitemap.xml/route.ts`）。
  **GSC に登録済みのURLと robots.txt の行を変えずに済む**ので、送り直さなくても
  Google が索引から子を見つける。★**この2つを別々に動かさないこと。**

  ★**分け方は「GSC で見たい単位」**。件数の多い `schools` と `vs` を必ず独立させる。
*/
export const SITEMAP_GROUPS = [
  { id: "main", label: "固定ページ・順位・解説・公立旋風・特集・年別アーカイブ" },
  { id: "prefectures", label: "地区と地方大会" },
  { id: "koshien", label: "甲子園・明治神宮の大会" },
  { id: "schools", label: "学校" },
  { id: "vs", label: "直接対決" },
] as const;

export type SitemapGroupId = (typeof SITEMAP_GROUPS)[number]["id"];

export type SitemapGroups = Record<SitemapGroupId, MetadataRoute.Sitemap>;

/*
  ★★**5枚ぶんを1回の計算で作る**（2026-11-03）。
  **Next は種類ごとに別のルートとして描く**ので、素直に書くと
  **51県のファイル読みと21,508組の数え上げが5回**走る。
  ★**60秒だけ憶える** —— 1回のビルドの5枚を1回にまとめるためのもの。
  **永久に持たないこと**（サイトマップが更新されなくなる）。
*/
let memo: { at: number; value: Promise<SitemapGroups> } | null = null;
const MEMO_MS = 60_000;

export function sitemapGroups(): Promise<SitemapGroups> {
  const now = Date.now();
  if (memo && now - memo.at < MEMO_MS) return memo.value;
  const value = buildSitemapGroups();
  memo = { at: now, value };
  // ★失敗を持ち越さない（次の要求でやり直す）
  value.catch(() => {
    if (memo?.value === value) memo = null;
  });
  return value;
}

/**
 * sitemap の中身をDBと生成物から組み立てる。
 *
 * 非公開のコンテンツはRLSで取得できないため、下書き記事のURLが
 * sitemapに載ることはない（アプリ側でstatusを除外する必要がない）。
 */
async function buildSitemapGroups(): Promise<SitemapGroups> {
  const [
    koshienSchoolSlugs,
    regionalSchoolSlugs,
    publishedSchoolSlugs,
    newsSlugs,
    phenomenonSlugs,
    featureSlugs,
  ] = await Promise.all([
    // 甲子園出場歴のある学校（678校）
    getIndexableSchoolSlugs(),
    // ★**地方大会に出ている学校**（2,184校。2026-08-28 追加）
    getRegionalSchoolSlugs(),
    // ★**公開中の学校**（RLS が draft を返さない）。下の絞り込みに使う
    getAllSchoolSlugs(),
    getAllNewsSlugs(),
    getAllPhenomenonSlugs(),
    getAllFeatureSlugs(),
  ]);

  /*
    ★★**sitemap に載せる学校と、noindex にしない学校を一致させる。**
    判定の規則は `lib/school-index.ts` の `isIndexableSchool` にあり、
    学校ページもそれを見ている。**ここで条件を書き足さないこと** ——
    食い違うと「sitemap に載っているのに noindex」という矛盾になる。

    ★**重複を除く。** 甲子園出場歴があって地方大会にも出ている学校は多い。

    ★★**公開中の学校だけに絞る。** 地方大会の生成物は**生成した時点の
    学校マスタ**と突き合わせた slug を持っているので、その後
    `status = 'draft'` にした学校（硬式野球部が無いと分かった学校）の slug が
    残りうる。**そのまま載せると404のURLを検索エンジンに知らせることになる。**
  */
  const published = new Set(publishedSchoolSlugs);
  const schoolSlugs = [...new Set([...koshienSchoolSlugs, ...regionalSchoolSlugs])]
    .filter((slug) => published.has(slug))
    .sort();

  const now = new Date();

  /*
    ★★★**`lastmod` には「ほんとうに変わった日」を書く**（2026-10-18。**検索に戻すための手当て**）。

    それまでは**11,779件のうち11,765件が「今日」**だった（毎回のビルドで `now` を入れていたため）。
    ★★**Google は当てにならない `lastmod` を無視する。**
    **9月29日〜10月11日の障害でクロールが1日480件から10〜50件まで落ちている**いま、
    **「どこを見に来ればよいか」を伝えられる数少ない手段**なのに、全部が「今日」では区別が付かない。
    ★**試合データから出せるものは出す**（地区・大会・学校・直接対決・甲子園・神宮）。
    ★★**分からないものは書かない**（`undefined`）——
    **1つでも当てにならない値があると、サイトマップ全体の `lastmod` が信用されなくなる。**
    ★**毎日中身が変わるページ**（トップ・速報・進捗地図）**だけは `now` が事実。**
  */
  /*
    ★★★**1970年より前の日付は書かない**（2026-10-29。**Search Console のサイトマップに
    「無効な日付」が 58 件出ていた**）。

    ★**Google の lastmod は Unix 時間が下限**で、**1970-01-01 より前は受け取らない。**
    甲子園は1915年から収録しているので、`t.lastDate` をそのまま入れると
    `/koshien/1915-summer` が `1915-08-23` になる。
    ★**本番のサイトマップを数えたら、1970年より前のURLはちょうど 58 件**で、
    Search Console の件数と一致した。

    ★★**埋めずに落とす**（`undefined`）—— **その頁がいつ変わったかは持っていない。**
    1970-01-01 のような作り物の日付を書くと、上の決めごと（分からないものは書かない）に反する。
    ★**失うものは無い** —— 100年前の大会の頁はもともと再クロールの優先度がいちばん低く、
    `lastmod` が無ければ Google が自分で判断する。
    ★★**1970年以降は触らない。** 1962年の大会に `1962-08-xx` と書くのは
    「古い＝急いで見に来なくてよい」を正しく伝えており、**少ないクロール予算を
    新しい頁に回すために効いている。**
  */
  const LASTMOD_FLOOR = Date.UTC(1970, 0, 1);
  const asDate = (iso: string | null | undefined): Date | undefined => {
    if (!iso) return undefined;
    const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return undefined;
    // ★**1970年より前は Google が受け取らない**（上の注記）
    if (d.getTime() < LASTMOD_FLOOR) return undefined;
    // ★**先の日付は書かない**（組み合わせ（未実施）の日付が混ざっても未来にならないように）
    return d > now ? now : d;
  };
  const keepLatest = (into: Map<string, string>, key: string, date: string | null) => {
    if (!date) return;
    const cur = into.get(key);
    if (!cur || cur < date) into.set(key, date);
  };

  /*
    ★**県のファイルはここで1度だけ読む。** 大会ページ・直接対決・学校の3か所が
    同じ中身を見るので読み直さない（`getRegionalDistrict` は県ごとの動的 import）。
  */
  const districtEntries = await Promise.all(
    ALL_DISTRICT_SLUGS.map(async (slug) => [slug, await getRegionalDistrict(slug)] as const),
  );
  /** 地区 slug → その地区でいちばん新しい試合の日付 */
  const districtLast = new Map<string, string>();
  /** 学校 slug → その学校のいちばん新しい試合の日付 */
  const schoolLast = new Map<string, string>();
  for (const [slug, district] of districtEntries) {
    for (const game of district?.games ?? []) {
      if (!game.date) continue;
      keepLatest(districtLast, slug, game.date);
      for (const team of game.teams) {
        if (team.slug) keepLatest(schoolLast, team.slug, game.date);
      }
    }
  }
  const newest = (dates: (string | null | undefined)[]) =>
    asDate(dates.filter((d): d is string => Boolean(d)).sort().at(-1));
  /** 地方大会でいちばん新しい試合の日付（一覧ページ用） */
  const regionalLast = newest([...districtLast.values()]);
  /** ★**公開済みのコラムだけ**（下書きは本番では404なので sitemap にも載せない） */
  const publishedColumns = COLUMNS.filter((c) => c.published);

  // ★**全国大会は生成物を読むだけ**なので、ここで1度だけ組み立てて下でも使う
  const koshienTournaments = listKoshienTournaments();
  const jinguTournaments = listJinguTournaments();
  const nationalLast = newest(
    [...koshienTournaments, ...jinguTournaments].map((t) => t.lastDate),
  );
  /** 年（文字列） → その年の甲子園でいちばん新しい試合の日付 */
  const koshienYearLast = new Map<string, string>();
  for (const t of koshienTournaments) keepLatest(koshienYearLast, String(t.year), t.lastDate);

  const staticPages: MetadataRoute.Sitemap = [
    { url: url("/"), lastModified: now, changeFrequency: "daily", priority: 1 },
    /*
      ★**`/news` は 2026-08-24 に sitemap から外した**（運営者の判断。運用予定が無い）。
      **記事が0件の一覧を検索エンジンに知らせない。**
      始めるときはこの行と、下の `newsPages` を戻す。
      { url: url("/news"), lastModified: now, changeFrequency: "daily", priority: 0.9 },
    */
    { url: url("/schools"), lastModified: regionalLast, changeFrequency: "weekly", priority: 0.9 },
    // ★**順位・公立旋風・特集は「いつ変わったか」を持っていない**ので `lastmod` を書かない
    { url: url("/rankings"), changeFrequency: "monthly", priority: 0.8 },
    { url: url("/phenomenon"), changeFrequency: "weekly", priority: 0.8 },
    /*
      ★**選抜の21世紀枠の特設ページ**（2026-11-18）。推薦校の発表・9地区候補校・選考結果で内容が変わる。
      `lastmod` は**取り込んである控えの更新日**（描くときに取りに行く値は sitemap では使わない。
      主催者のページを叩くと sitemap の作り直しが短くなる）。
    */
    // ★秋季大会のまとめ（2026-11-18）。生成物の並べ替えで、内容が変わるのは地方大会の自動更新（1日2回）のとき
    ...AUTUMN_SUMMARY_YEARS.map((y) => ({
      url: url(`/regional/autumn/${y}`),
      lastModified: regionalLast,
      changeFrequency: "daily" as const,
      priority: 0.8,
    })),
    ...snapshotYears()
      .filter((y) => SENBATSU_21SEIKI[y])
      .map((y) => ({
        url: url(`/koshien/21seiki/${y}`),
        lastModified: snapshotUpdated(y),
        changeFrequency: "weekly" as const,
        priority: 0.8,
      })),
    { url: url("/features"), changeFrequency: "weekly", priority: 0.7 },
    { url: url("/prefectures"), lastModified: regionalLast, changeFrequency: "monthly", priority: 0.7 },
    // 全国大会（2026-08-26 追加）。大会ごとのページは下の nationalPages
    { url: url("/koshien"), lastModified: nationalLast, changeFrequency: "monthly", priority: 0.8 },
    // ★**公立高校の甲子園出場校（年別）**（2026-09-21）。年ページは下の publicYearPages
    { url: url("/koshien/public"), lastModified: nationalLast, changeFrequency: "monthly", priority: 0.8 },
    { url: url("/koshien/public/champions"), lastModified: nationalLast, changeFrequency: "monthly", priority: 0.7 },
    // ★**甲子園の歴代優勝校（私立も含む全大会）**（2026-09-21）
    { url: url("/koshien/champions"), lastModified: nationalLast, changeFrequency: "monthly", priority: 0.8 },
    // ★**公立高校出身のプロ野球選手**（2026-11-25）。lastmod は生成物を作り直した日（本当の更新日）
    { url: url("/pro-players"), lastModified: new Date(PRO_ALUMNI_INDEX.generatedAt), changeFrequency: "monthly", priority: 0.8 },
    // 地方ごとの選手の一覧（選手が1人もいない地方はページが無い）
    ...(await proRegionCounts())
      .filter((r) => r.players > 0)
      .map((r) => ({
        url: url(`/pro-players/${r.slug}`),
        lastModified: new Date(PRO_ALUMNI_INDEX.generatedAt),
        changeFrequency: "monthly" as const,
        priority: 0.7,
      })),
    // ★**ルールと制度の解説**（2026-09-21）。各ページは下の guidePages（`checkedOn` が最終確認日）
    {
      url: url("/guide"),
      lastModified: newest(GUIDES.map((g) => g.checkedOn)),
      changeFrequency: "monthly",
      priority: 0.7,
    },
    // ★**コラム**（2026-11-21。運営者の観戦記）。**公開済みが1本も無いあいだは載せない**（`/column` が 404 のため）
    ...(publishedColumns.length > 0
      ? [
          {
            url: url("/column"),
            lastModified: newest(publishedColumns.map((c) => c.updatedOn ?? c.publishedOn)),
            changeFrequency: "monthly" as const,
            priority: 0.6,
          },
        ]
      : []),
    { url: url("/jingu"), lastModified: nationalLast, changeFrequency: "monthly", priority: 0.6 },
    // ★**明治神宮大会（高校の部）の歴代優勝校**（2026-11-20）。**年ごとの大会ページ（下の nationalPages）とは別**
    { url: url("/jingu/champions"), lastModified: nationalLast, changeFrequency: "monthly", priority: 0.7 },
    /*
      ★**開催中の明治神宮大会の特設ページ**（2026-11-11）。**日付の窓だけで決める**
      （`jinguFeatureYear`）。主催者のページを取りに行くと sitemap の作り直しが5分ごとになる。
      ★その年の大会が生成物に入ったら、下の `nationalPages` が通常の大会ページとして載せる。
    */
    ...(() => {
      const year = jinguFeatureYear();
      if (year === null || jinguTournaments.some((t) => t.year === year)) return [];
      return [
        {
          url: url(`/jingu/${year}`),
          lastModified: now,
          changeFrequency: "daily" as const,
          priority: 0.7,
        },
      ];
    })(),
    // 地方大会の進捗。大会中は毎日変わる
    { url: url("/regional"), lastModified: now, changeFrequency: "daily", priority: 0.8 },
    /*
      ★★**試合速報**（2026-09-05 追加）。**中身は毎日入れ替わるがURLは固定**なので、
      `changeFrequency: "daily"` で載せる（新聞の速報面と同じ扱い）。
      ★★**試合ごとのページ（`/live/<県>/<token>`）は載せない** ——
      **トークンに期限が入っており、URLが数時間で無効になる。** あちらは `noindex`。
    */
    { url: url("/live"), lastModified: now, changeFrequency: "daily", priority: 0.9 },
    ...livePrefectures().map((p) => ({
      url: url(`/live/${p.slug}`),
      lastModified: now,
      changeFrequency: "daily" as const,
      priority: 0.8,
    })),
    // ★**年別アーカイブ**（2026-08-29 追加）。年ページは下でまとめて足す
    { url: url("/archive"), lastModified: regionalLast, changeFrequency: "weekly", priority: 0.7 },
    // ★**手で書く4ページは「いつ直したか」を持っていない**ので `lastmod` を書かない
    { url: url("/about"), changeFrequency: "yearly", priority: 0.3 },
    { url: url("/contact"), changeFrequency: "yearly", priority: 0.3 },
    { url: url("/privacy"), changeFrequency: "yearly", priority: 0.1 },
    { url: url("/terms"), changeFrequency: "yearly", priority: 0.1 },
  ];

  // ランキングは検索条件（?season= など）を持つが、正規URLは条件なしの形にしてある。
  // sitemap にも条件なしだけを載せる。
  const rankingPages: MetadataRoute.Sitemap = RANKINGS.map((r) => ({
    url: url(`/rankings/${r.slug}`),
    lastModified: nationalLast,
    changeFrequency: "monthly",
    priority: 0.7,
  }));

  // ★**地方大会だけの2地区（北海道・東京）も載せる**（2026-09-05 その2）
  const prefecturePages: MetadataRoute.Sitemap = ALL_DISTRICT_SLUGS.map((slug) => ({
    url: url(`/prefectures/${slug}`),
    lastModified: asDate(districtLast.get(slug)),
    changeFrequency: "weekly",
    priority: 0.6,
  }));

  /*
    ★**大会ごとのページ**（2026-08-24 追加）。
    「◯◯県 高校野球 2025 秋」のような検索に当たるのはこちらなので、
    県のページだけでなく1大会ずつ載せる。実測150件ほど。
    ★**`getRegionalDistrict` は県ごとの動的 import** なので、
    ここで全県を読んでも他のページには入らない。
  */
  const tournamentPages: MetadataRoute.Sitemap = districtEntries.flatMap(
    ([slug, district]) =>
      district
        ? listTournaments(district).map((t) => ({
            url: url(`/prefectures/${slug}/${t.slug}`),
            // ★**終わった大会はその最終日から変わらない**（日付の無い大会は書かない）
            lastModified: asDate(t.lastDate),
            changeFrequency: "weekly" as const,
            priority: 0.6,
          }))
        : [],
  );

  /*
    ★**全国大会の大会ページ**（2026-08-26 追加）。
    「1985年 甲子園」「第90回選抜」のような検索に当たるのはこちらなので、
    一覧だけでなく1大会ずつ載せる。甲子園190件＋神宮24件。
    ★**生成物を読むだけ**なのでDBには当たらない。
  */
  const nationalPages: MetadataRoute.Sitemap = [
    ...koshienTournaments.map((t) => ({
      url: url(`/koshien/${t.slug}`),
      lastModified: asDate(t.lastDate),
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
    ...jinguTournaments.map((t) => ({
      url: url(`/jingu/${t.slug}`),
      lastModified: asDate(t.lastDate),
      changeFrequency: "monthly" as const,
      priority: 0.5,
    })),
  ];

  /*
    ★**公立高校の甲子園出場校の年ページ**（2026-09-21）。
    ★**公立が1校も結び付かない年は載せない**（ページ側も 404 にしている。
    ページの無いURLを検索エンジンに知らせない）。
    ★校名の索引は5分の憶え書きがあるので、ここで1回引いても DB には1度しか行かない。
  */
  const koshienNameIndex = await getSchoolNameIndex("koshien");
  const publicYearPages: MetadataRoute.Sitemap = listPublicYearsWithEntrants((d, p) =>
    koshienNameIndex.find(d, p),
  ).map((y) => ({
    url: url(`/koshien/public/${y.year}`),
    // ★**その年の甲子園が終わった日**（中身はその年の出場校なので、以後は変わらない）
    lastModified: asDate(koshienYearLast.get(String(y.year))),
    changeFrequency: "monthly" as const,
    priority: 0.6,
  }));

  // ★**ルールと制度の解説**（2026-09-21。手書き。`src/lib/content/guides.ts`）
  const guidePages: MetadataRoute.Sitemap = GUIDES.map((g) => ({
    url: url(`/guide/${g.slug}`),
    lastModified: new Date(g.checkedOn),
    changeFrequency: "monthly" as const,
    priority: 0.7,
  }));

  // ★**コラム**（2026-11-21。手書き。`src/lib/content/columns.ts`）。**公開済みだけ**。更新日（なければ公開日）が最終更新
  const columnPages: MetadataRoute.Sitemap = publishedColumns.map((c) => ({
    url: url(`/column/${c.slug}`),
    lastModified: asDate(c.updatedOn ?? c.publishedOn),
    changeFrequency: "monthly" as const,
    priority: 0.6,
  }));

  /*
    ★**年別アーカイブの年ページ**（2026-08-29 追加）。
    ★**地方大会がある年だけ**（`listArchiveYears`）。甲子園だけの年は作っていない
    ので、ここで年を組み立てないこと（ページの無いURLを検索エンジンに知らせることになる）。
  */
  const archivePages: MetadataRoute.Sitemap = (await listArchiveYears()).map((y) => ({
    url: url(`/archive/${y.year}`),
    /*
      ★**今年の分だけは「いちばん新しい試合の日」**（まだ増える）。
      ★**過去の年は書かない** —— 遡って集めた試合が入れば変わるので、
      「この日から変わっていない」とは言えない。
    */
    lastModified: y.year === now.getUTCFullYear() ? regionalLast : undefined,
    changeFrequency: "weekly" as const,
    priority: 0.6,
  }));

  /*
    ★**直接対決のページ**（2026-08-26 追加）。
    ★★**全部は載せない。** 公立どうしの組は**21,387**あり、
    1回しか当たっていない組（14,849）は**その1試合しか中身が無く、
    試合ごとのページと重なる。** 自分から薄いページを知らせない。
    ★**ページ自体は1回でも当たっていれば開ける**（ISRで作る）。

    ------------------------------------------------------------------
    ★★★**しきい値を 3回以上 → 2回以上 に下げた**（2026-09-07。Search Console のデータ）。

    **この形はいちばん当たっている** —— 表示129回でクリック9・**CTR 6.98%・平均7.2位**
    （学校 1.83%・大会 0.43% に対して桁が違う）。`/vs/akaho/inakita` は
    **23表示で5クリック＝21.7%**。**「◯◯高校 ◯◯高校」という検索と中身がぴったり合う。**

    ★**2回の組は 4,026 増える**（2,512 → 6,538）。**2試合＋通算成績があり、
    3回の組と中身の作りは同じ**なので、薄いページを足すことにはならない。
    ★**1回の組までは広げない**（上の理由）。
    ★**戻すならここの数字だけ。**

    ------------------------------------------------------------------
    ★★★**しきい値を 2回以上 → 3回以上 に戻した**（2026-12-08。運営者の判断）。
    **9月24日からの Google のスパム対策アップデートと表示の落ち込みが重なっており**
    （Google 由来の訪問が 1日21.6 → 0.6件）、**sitemap の57%（6,690件）が `/vs/`** で、
    **自動で作った同じ形のページが並ぶ**のは「薄い自動生成」と見られやすい。
    ★**いまの Googlebot は1日45件前後**なので、**行列を短くして本命（大会・解説・学校）に回す**。
    ★**ページ自体は消していない**（1回でも当たっていれば開く・リンクも生きている）。
    **すでに登録されている2回の組は、sitemap から外れても登録されたまま**
    （sitemap は「知らせる」ものでインデックスの有無を決めない）。
    ★**CTR がいちばん高い種類（6.98%）を絞る**ので、**効果は数週間見て判断する**。
    **戻すなら下の数字だけ**（2回以上で 6,690件）。
  */
  const versusDistricts = new Set(PREFECTURES.map((p) => p.slug));
  const versusPages: MetadataRoute.Sitemap = districtEntries.flatMap(([slug, district]) => {
    if (!district || !versusDistricts.has(slug)) return [];
    const pairs = new Map<string, number>();
    // ★**その組がいちばん最後に当たった日**（`lastmod` に使う）
    const pairLast = new Map<string, string>();
    for (const game of district.games) {
      const [x, y] = game.teams;
      if (!x?.slug || !y?.slug || x.combined || y.combined) continue;
      const key = [x.slug, y.slug].sort().join("	");
      pairs.set(key, (pairs.get(key) ?? 0) + 1);
      keepLatest(pairLast, key, game.date);
    }
    return [...pairs.entries()]
      .filter(([, n]) => n >= 3)
      .map(([key]) => {
        const [x, y] = key.split("	");
        return {
          url: url(vsPath(x, y)),
          lastModified: asDate(pairLast.get(key)),
          changeFrequency: "monthly" as const,
          priority: 0.5,
        };
      });
  });

  const schoolPages: MetadataRoute.Sitemap = schoolSlugs.map((slug) => ({
    url: url(`/schools/${slug}`),
    // ★**その学校のいちばん新しい試合の日**（地方大会に1試合も無い学校は書かない）
    lastModified: asDate(schoolLast.get(slug)),
    changeFrequency: "weekly",
    priority: 0.8,
  }));

  // ★**ニュースは sitemap から外してある**（上の staticPages の注記を読むこと）。
  //   `getAllNewsSlugs` は残してあるので、戻すのはここを使う側だけ。
  void newsSlugs;

  /*
    ★**公立旋風と特集は `lastmod` を書かない**（2026-10-18）——
    **slug しか取っていないので「いつ直したか」が分からない。**
    書くなら `updated_at` も一緒に取ること（当てずっぽうの日付は書かない）。
  */
  const phenomenonPages: MetadataRoute.Sitemap = phenomenonSlugs.map((slug) => ({
    url: url(`/phenomenon/${slug}`),
    changeFrequency: "monthly",
    priority: 0.7,
  }));

  const featurePages: MetadataRoute.Sitemap = featureSlugs.map((slug) => ({
    url: url(`/features/${slug}`),
    changeFrequency: "monthly",
    priority: 0.6,
  }));

  /*
    ★**どの種類をどの枚に入れるか。**
    ★★**ページを足したら、必ずどれかに入れること** —— どれにも入れないと
    **索引からも子からも漏れる。** 1枚だったころと違い、合計を数えても気づけない。
  */
  return {
    main: [
      ...staticPages,
      ...rankingPages,
      ...guidePages,
      ...columnPages,
      ...archivePages,
      ...phenomenonPages,
      ...featurePages,
    ],
    prefectures: [...prefecturePages, ...tournamentPages],
    koshien: [...nationalPages, ...publicYearPages],
    schools: schoolPages,
    vs: versusPages,
  };
}
