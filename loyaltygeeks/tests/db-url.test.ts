import { describe, expect, it } from "vitest";
import { cleanDatabaseUrl } from "@/db";

describe("cleanDatabaseUrl", () => {
  const u = "postgresql://user:pw@host.example/db?sslmode=require";
  it("keeps a clean URL", () => expect(cleanDatabaseUrl(u)).toBe(u));
  it("strips quotes, spaces and a pasted DATABASE_URL= prefix", () => {
    expect(cleanDatabaseUrl(` "${u}" `)).toBe(u);
    expect(cleanDatabaseUrl(`'${u}'`)).toBe(u);
    expect(cleanDatabaseUrl(`DATABASE_URL="${u}"`)).toBe(u);
  });
  it("falls back to the local database when unset", () => {
    expect(cleanDatabaseUrl(undefined)).toContain("localhost");
  });
});
