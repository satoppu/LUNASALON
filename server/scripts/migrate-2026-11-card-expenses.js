// 一回限りの本番データ移行スクリプト。楽天カードの11月利用分(12月請求)14件を、
// 既にseed済みの本番DBに追加する(initialExpenses.jsへの追記と同じ内容)。
// AMAZONの2件(11/17 1,299円・11/24 1,453円)は個人の買い物のため含めない。
// 柏高島屋(インテリア)は3店舗共通のため店舗未指定。ヘッドレストは柏の2店舗に1つずつ。
// 分割払いの4回目以降(8月購入分)は購入時に全額を登録済みのため含めない。
// 各行は同じ内容(date/category/amount/source/description/store)の行が既に
// あればスキップするため、誤って2回実行しても重複しない。
//
// 使い方(本番サーバーのserver/ディレクトリで):
//   node scripts/migrate-2026-11-card-expenses.js          # 確認のみ(dry-run)
//   node scripts/migrate-2026-11-card-expenses.js --apply  # 実際に追加
import db from "../src/db.js";

const INSERTS = [
  { date: "2026-11-01", category: "通信費", store: null, amount: 5500, description: "LINE公式(LINE予約)" },
  { date: "2026-11-01", category: "通信費", store: null, amount: 550, description: "サブライン(mj-japanの電話)" },
  { date: "2026-11-04", category: "消耗品費", store: null, amount: 767, description: "カワチ薬品つくばみどりの(電池など)" },
  { date: "2026-11-09", category: "通信費", store: null, amount: 4299, description: "お名前.comサーバー(HP)" },
  { date: "2026-11-09", category: "消耗品費", store: "Asteria", amount: 1870, description: "セリア フォルテつくば店" },
  { date: "2026-11-12", category: "消耗品費", store: "Bellezza", amount: 3054, description: "AMAZON(ヘッドレスト)" },
  { date: "2026-11-16", category: "消耗品費", store: null, amount: 2530, description: "イーアスつくば(日用品)" },
  { date: "2026-11-17", category: "消耗品費", store: "Forest", amount: 3054, description: "AMAZON(ヘッドレスト)" },
  { date: "2026-11-19", category: "消耗品費", store: null, amount: 1760, description: "柏高島屋(インテリア)" },
  { date: "2026-11-19", category: "消耗品費", store: null, amount: 770, description: "柏高島屋(インテリア)" },
  { date: "2026-11-19", category: "消耗品費", store: null, amount: 5940, description: "柏高島屋(インテリア)" },
  { date: "2026-11-24", category: "システム利用料", store: null, amount: 980, description: "ヨヤクル(予約サイト)" },
  { date: "2026-11-24", category: "消耗品費", store: "Bellezza", amount: 15400, description: "AMAZON(TWヒートマット)" },
  { date: "2026-11-28", category: "水道光熱費", store: "Bellezza", amount: 5444, description: "ジャパンデンリョク" },
].map((e) => ({ ...e, source: "card_rakuten" }));

const apply = process.argv.includes("--apply");

const findDup = db.prepare(
  `SELECT id FROM expenses WHERE date = ? AND category = ? AND amount = ? AND source = ? AND description = ? AND store IS ?`
);
const doInsert = db.prepare(
  `INSERT INTO expenses (date, category, store, amount, description, source) VALUES (?, ?, ?, ?, ?, ?)`
);

const checks = INSERTS.map((e) => ({ e, existing: findDup.get(e.date, e.category, e.amount, e.source, e.description, e.store) }));
for (const { e, existing } of checks) {
  console.log(`${e.date} ${e.category} ¥${e.amount} "${e.description}"(${e.store || "店舗未指定"}) — ${existing ? "既にあり(スキップ)" : "新規"}`);
}

if (!apply) {
  console.log("dry-runのため追加はしていません。実際に反映するには --apply を付けて再実行してください。");
  process.exit(0);
}

db.exec("BEGIN");
try {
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
