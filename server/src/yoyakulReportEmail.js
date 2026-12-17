// よやクルProが毎晩1時ごろ info@lunasalon.jp に送ってくる
// 「YYYY年M月D日 売上レポートのお知らせ【LUNAレンタルサロン】」(noreply@yoyakul.com、zip添付)を
// 取り込む。添付のCSVは、ダッシュボードの「インポート」に手で読み込ませるのと同じ処理(importCsv)に渡す。
// よやクルProのサイトには自動でアクセスしない(ボット操作は利用規約違反のため)。
import AdmZip from "adm-zip";
import Papa from "papaparse";
import { importCsv } from "./importService.js";
import { detectRawFormat } from "./rawImportMappers.js";

const REPORT_SUBJECT_RE = /売上レポート/;
const RESULT_KEYS = ["inserted", "updated", "duplicates", "skipped", "skippedUnparseable", "unresolvedOrBad"];

// UTF-8 で読めなければ Shift_JIS として読む(よやクルの出力がどちらでも取り込めるように)。
export function decodeCsv(buffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("shift_jis").decode(buffer);
  }
}

function reportDate(subject) {
  const m = subject.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
  return m ? `${m[1]}/${m[2]}/${m[3]}` : "";
}

/** 添付から CSV を取り出す(zip の中の CSV と、CSV の直接添付の両方)。 */
function csvFiles(attachments) {
  const files = [];
  for (const a of attachments) {
    const name = a.filename || "";
    if (/\.zip$/i.test(name) || /zip/i.test(a.contentType || "")) {
      for (const entry of new AdmZip(a.content).getEntries()) {
        if (!entry.isDirectory && entry.entryName.toLowerCase().endsWith(".csv")) {
          files.push({ name: entry.entryName, text: decodeCsv(entry.getData()) });
        }
      }
    } else if (/\.csv$/i.test(name)) {
      files.push({ name, text: decodeCsv(a.content) });
    }
  }
  return files;
}

/**
 * メール1通を取り込む。
 * @returns {{ ignored: true, summary: string } | { ok: boolean, summary: string }}
 */
export function importYoyakulReport(m) {
  if (!REPORT_SUBJECT_RE.test(m.subject)) return { ignored: true, summary: `対象外のメール: ${m.subject}` };
  const label = `${reportDate(m.subject) || m.subject}の売上レポート`;
  let files;
  try {
    files = csvFiles(m.attachments || []);
  } catch (err) {
    return { ok: false, summary: `${label}: 添付のzipを開けませんでした(${err.message})` };
  }
  if (files.length === 0) return { ok: false, summary: `${label}: 添付にCSVが見つかりませんでした` };

  const total = Object.fromEntries(RESULT_KEYS.map((k) => [k, 0]));
  for (const f of files) {
    const r = importCsv(f.text);
    if (r.error) return { ok: false, summary: `${label}: ${f.name} を取り込めませんでした(${r.error})` };
    for (const k of RESULT_KEYS) total[k] += r[k] || 0;
  }
  const extra = [
    total.duplicates && `重複${total.duplicates}件`,
    total.skipped && `期間対象外${total.skipped}件`,
    total.skippedUnparseable && `解析不能${total.skippedUnparseable}件`,
    total.unresolvedOrBad && `解決不能${total.unresolvedOrBad}件`,
  ].filter(Boolean);
  return { ok: true, summary: `${label}: 新規${total.inserted}件・更新${total.updated}件${extra.length ? `(${extra.join("・")})` : ""}` };
}

/** 確認用(--dry-run): DBは変えず、添付の中身の形だけを表示する(お客様の名前などは出さない)。 */
export function describeYoyakulReport(m) {
  const head = `${m.date?.toISOString().slice(0, 10) ?? "?"} ${m.subject}`;
  if (!REPORT_SUBJECT_RE.test(m.subject)) return `${head}\n  → 対象外のメール`;
  let files;
  try {
    files = csvFiles(m.attachments || []);
  } catch (err) {
    return `${head}\n  → 添付のzipを開けませんでした(${err.message})`;
  }
  const attachmentNames = (m.attachments || []).map((a) => a.filename).join(", ") || "なし";
  const details = files.map((f) => {
    const parsed = Papa.parse(f.text.replace(/^\uFEFF/, ""), { header: true, skipEmptyLines: true });
    const fields = parsed.meta.fields || [];
    return `  ${f.name}: ${parsed.data.length}行・形式 ${detectRawFormat(fields) || "不明"}\n    列: ${fields.join(", ")}`;
  });
  return `${head}\n  添付: ${attachmentNames}\n${details.join("\n") || "  CSVなし"}`;
}
