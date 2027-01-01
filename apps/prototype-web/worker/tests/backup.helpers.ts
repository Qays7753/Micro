/**
 * مساعدات اختبارات النسخ الاحتياطي: قاعدة هدف ثانية (فارغة ومهجّرة) في
 * خادم PostgreSQL نفسه الذي يرفعه vitest للاختبارات، بنفس ترتيب الترحيلات
 * الذي يطبّقه harness.ts. لا شبكة ولا خدمة خارجية.
 */

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { sqlClient } from "../db/pg.ts";
import { seedTablesIn } from "../application/backup/restoreCore.ts";

const migrationsDir = path.join(import.meta.dirname, "..", "db", "migrations-pg");

function adminConnectionString(): string {
  const value = process.env.MICRO_TEST_PG_CONNECTION;
  if (!value) throw new Error("MICRO_TEST_PG_CONNECTION is not set — run through vitest");
  return value;
}

export function connectionStringOf(name: string): string {
  const admin = adminConnectionString();
  return `${admin.replace(/\/[^/]*$/, "")}/${name}`;
}

/** نفس تقسيم العبارات في harness.ts (تعليقات وسطور ثم `;`). */
export async function applyMigrations(sql: postgres.Sql): Promise<number> {
  const files = migrationFiles();
  for (const { file, text } of files) {
    const statements = text
      .split("\n")
      .filter(line => !line.trimStart().startsWith("--"))
      .join("\n")
      .split(";")
      .map(statement => statement.trim())
      .filter(statement => statement.length > 0);
    for (const statement of statements) await sql.unsafe(statement);
  }
  await recordMigrations(sql, files);
  return files.length;
}

function migrationFiles(): Array<{ file: string; text: string }> {
  return readdirSync(migrationsDir)
    .filter(name => name.endsWith(".sql"))
    .sort()
    .map(file => ({ file, text: readFileSync(path.join(migrationsDir, file), "utf8") }));
}

/** جدول السجل كما تنشئه أداة الترحيل (db-migrate.mjs) وبنفس بصماته. */
export async function recordMigrations(sql: postgres.Sql, files = migrationFiles()): Promise<void> {
  await sql`create table if not exists schema_migrations (
    filename text primary key, checksum text not null, applied_at timestamptz not null default now())`;
  for (const { file, text } of files) {
    const checksum = createHash("sha256").update(text, "utf8").digest("hex");
    await sql`insert into schema_migrations (filename, checksum) values (${file}, ${checksum})
              on conflict (filename) do nothing`;
  }
}

export interface TargetDatabase {
  name: string;
  url: string;
  sql: postgres.Sql;
  drop: () => Promise<void>;
}

/** ينشئ قاعدة جديدة فارغة ويطبّق عليها الترحيلات؛ drop يحذفها في النهاية. */
export async function createTargetDatabase(): Promise<TargetDatabase> {
  const name = `micro_bt_${Math.random().toString(36).slice(2, 10)}`;
  const admin = postgres(adminConnectionString(), { max: 1 });
  await admin`create database ${admin(name)}`;
  await admin.end();
  const url = connectionStringOf(name);
  const sql = sqlClient(url);
  await applyMigrations(sql);
  return {
    name,
    url,
    sql,
    drop: async () => {
      await sql.end({ timeout: 2 });
      const adminAgain = postgres(adminConnectionString(), { max: 1 });
      await adminAgain`drop database ${adminAgain(name)} with (force)`;
      await adminAgain.end();
    },
  };
}

/** جداول الزرع كما يحسبها سكربت الاستعادة من ملفات الترحيلات نفسها. */
export function seedTablesFromRepo(): Set<string> {
  const files = readdirSync(migrationsDir)
    .filter(name => name.endsWith(".sql"))
    .sort();
  return seedTablesIn(files.map(file => readFileSync(path.join(migrationsDir, file), "utf8")));
}
