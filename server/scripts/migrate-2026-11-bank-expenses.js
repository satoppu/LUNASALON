// 一回限りの本番データ移行スクリプト。2026年12月10日に受け取った銀行明細
// (11/11〜11/30)のうち、経費になる10件を既にseed済みの本番DBに追加する
// (initialExpenses.jsへの追記と同じ内容)。
// 楽天カードの引き落とし(明細の各行を別に登録済み)・カブアンド(個人の投資)・
// 売上の入金は経費ではないため含めない。12/9の京葉ガス(11月分)は12月に登録する。
// 11/1〜11/10は経費の出金がなかった(入金のみ)。
// オーナーズワンは64,300円が振り込まれているが、家賃は57,700円(差額は誤り)のため
// 57,700円で登録する。最初の版で64,300円の行を追加済みの場合は57,700円に直す。
// 各行は同じ内容(date/category/amount/source/description/store)の行が既に
// あればスキップするため、誤って2回実行しても重複しない。
//
// 使い方(本番サーバーのserver/ディレクトリで):
//   node scripts/migrate-2026-11-bank-expenses.js          # 確認のみ(dry-run)
//   node scripts/migrate-2026-11-bank-expenses.js --apply  # 実際に追加
import db from "../src/db.js";

const INSERTS = [
  { date: "2026-11-11", category: "水道光熱費", store: "Bellezza", amount: 1197, description: "京葉ガス", source: "bank" },
  { date: "2026-11-11", category: "水道光熱費", store: "Forest", amount: 1330, description: "京葉ガス", source: "bank" },
  { date: "2026-11-13", category: "水道光熱費", store: "Asteria", amount: 1887, description: "東京電力", source: "bank" },
  { date: "2026-11-26", category: "水道光熱費", store: "Asteria", amount: 2196, description: "エネサンス(ASTERIA電気代)", source: "bank" },
  { date: "2026-11-27", category: "通信費", store: null, amount: 9953, description: "楽天モバイル(Wifi)", source: "bank" },
  { date: "2026-11-27", category: "家賃", store: "Bellezza", amount: 72930, description: "ヤチントウ(家賃)", source: "bank" },
  { date: "2026-11-27", category: "家賃", store: "Forest", amount: 72930, description: "ヤチントウ(家賃)", source: "bank" },
  { date: "2026-11-30", category: "家賃", store: "Asteria", amount: 57700, description: "オーナーズワン(家賃)", source: "bank" },
  { date: "2026-11-30", category: "家賃", store: "Asteria", amount: 12000, description: "エイビイシー(駐車場代)", source: "bank" },
  { date: "2026-11-30", category: "支払手数料", store: null, amount: 154, description: "フリコミ　テスウリヨウ", source: "bank" },
];

const apply = process.argv.includes("--apply");

const findDup = db.prepare(
  `SELECT id FROM expenses WHERE date = ? AND category = ? AND amount = ? AND source = ? AND description = ? AND store IS ?`
);
const doInsert = db.prepare(
  `INSERT INTO expenses (date, category, store, amount, description, source) VALUES (?, ?, ?, ?, ?, ?)`
);

// 最初の版で登録したオーナーズワン64,300円の行(あれば57,700円に直す)
const FIX = { date: "2026-11-30", category: "家賃", store: "Asteria", from: 64300, to: 57700, description: "オーナーズワン(家賃)", source: "bank" };
const fixRow = findDup.get(FIX.date, FIX.category, FIX.from, FIX.source, FIX.description, FIX.store);
const doFix = db.prepare(`UPDATE expenses SET amount = ? WHERE id = ?`);
if (fixRow) console.log(`${FIX.date} "${FIX.description}" ¥${FIX.from} → ¥${FIX.to} に修正`);
const isFixTarget = (e) =>
  e.date === FIX.date && e.category === FIX.category && e.amount === FIX.to && e.source === FIX.source && e.description === FIX.description && e.store === FIX.store;

const checks = INSERTS.map((e) => ({
  e,
  existing: findDup.get(e.date, e.category, e.amount, e.source, e.description, e.store) || (fixRow && isFixTarget(e) ? fixRow : undefined),
}));
for (const { e, existing } of checks) {
  console.log(`${e.date} ${e.category} ¥${e.amount} "${e.description}"(${e.store || "店舗未指定"}) — ${existing ? "既にあり(スキップ)" : "新規"}`);
}

if (!apply) {
  console.log("dry-runのため追加はしていません。実際に反映するには --apply を付けて再実行してください。");
  process.exit(0);
}

db.exec("BEGIN");
try {
  if (fixRow) {
    doFix.run(FIX.to, fixRow.id);
    console.log("オーナーズワンを57,700円に直しました。");
  }
  let inserted = 0;
  for (const { e, existing } of checks) {
    if (existing) continue;
    doInsert.run(e.date, e.category, e.store, e.amount, e.description, e.source);
    inserted += 1;
  }
  db.exec("COMMIT");
  console.log(`${inserted}件を追加しました。`);
} catch (err) {
  db.exec("ROLLBACK");
  console.error("追加中にエラーが発生したため、すべて取り消しました:", err);
  process.exit(1);
}
