import type { Sql } from "postgres";
export type Migration = { tag: string; when: number; hash: string; statements: string[] };
export function readMigrations(folder?: string): Migration[];
export function migrate(sql: Sql, migrations?: Migration[]): Promise<string[]>;
