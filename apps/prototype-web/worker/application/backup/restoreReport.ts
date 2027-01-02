/**
 * تقرير الاستعادة ومقارنتها بالبيان — بند 1/6 من أمر النسخ الليلي المشفّر
 * (الوكيل 2، 1/1/2027): عدّ كل جدول في الهدف مقابل البيان، ومقارنة المجاميع
 * المالية ومجاميع الصناديق بعد الإدراج. جزء من نواة الاستعادة (restoreCore.ts).
 */

import type postgres from "postgres";
import {
  isDataCopied,
  quoteIdent,
  type BoxTotal,
  type NumericTotal,
  type SnapshotCatalog,
  type SnapshotTable,
} from "./dbSnapshot.ts";

export interface RestoreTableReport {
  name: string;
  manifestRows: number;
  restoredRows: number;
  equal: boolean;
}

export interface RestoreReport {
  tables: RestoreTableReport[];
  /** عدد الجداول التي كل صفوفها متساوية مع البيان. */
  tablesEqual: number;
  rowsInManifest: number;
  rowsRestored: number;
  /** الصفوف المرجعية التي كانت في الهدف قبل الاستعادة واستُبدلت بنسخة البيان. */
  replacedRows: number;
  /** صفوف زرع كانت في الهدف وليست في البيان فغادرت (الاستعادة تجعل الجدول مساوياً للبيان). */
  prunedSeedRows: number;
  totals: {
    equal: boolean;
    checked: number;
    mismatches: Array<{ table: string; column: string; manifest: string | null; restored: string | null }>;
  };
  boxes: {
    equal: boolean;
    rows: Array<{ boxId: string; kind: string | null; manifest: string; restored: string | null }>;
  };
  sequences: Array<{
    name: string;
    action: "restored" | "raised_to_max" | "untouched";
    value: string | null;
  }>;
  migrations: { manifest: number; target: number; extraInTarget: string[] };
}

/** عدّ كل جدول في الهدف ومقارنته بعدد البيان. */
export async function reportTables(
  tx: postgres.TransactionSql,
  manifestTables: SnapshotTable[],
  manifestRows: Readonly<Record<string, number>>,
): Promise<RestoreTableReport[]> {
  const reports: RestoreTableReport[] = [];
  for (const table of manifestTables) {
    const rows = (await tx.unsafe(`SELECT count(*)::int AS n FROM ${quoteIdent(table.name)}`)) as Array<{
      n: number;
    }>;
    const count = Number(rows[0]?.n ?? 0);
    const expected = manifestRows[table.name] ?? 0;
    reports.push({
      name: table.name,
      manifestRows: expected,
      restoredRows: count,
      equal: count === expected,
    });
  }
  return reports;
}

export function compareTotals(
  manifest: SnapshotCatalog,
  restoredTotals: NumericTotal[],
): RestoreReport["totals"] {
  const mismatches: RestoreReport["totals"]["mismatches"] = [];
  for (const total of manifest.totals) {
    const restored = restoredTotals.find(
      candidate => candidate.table === total.table && candidate.column === total.column,
    );
    if (!restored || restored.sum !== total.sum || restored.count !== total.count) {
      mismatches.push({
        table: total.table,
        column: total.column,
        manifest: total.sum,
        restored: restored?.sum ?? null,
      });
    }
  }
  return { equal: mismatches.length === 0, checked: manifest.totals.length, mismatches };
}

export function compareBoxes(manifest: SnapshotCatalog, restoredBoxes: BoxTotal[]): RestoreReport["boxes"] {
  const rows = manifest.boxes.map(box => {
    const restored = restoredBoxes.find(candidate => candidate.boxId === box.boxId);
    return {
      boxId: box.boxId,
      kind: box.kind,
      manifest: box.deltaMinor,
      restored: restored?.deltaMinor ?? null,
    };
  });
  const equal = rows.length === restoredBoxes.length && rows.every(row => row.manifest === row.restored);
  return { equal, rows };
}
