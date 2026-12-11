import { beforeEach, describe, expect, it } from "vitest";
import { importJudgeMeCsv, reviewsFor } from "@/server/reviews";
import { parseCsv } from "@/lib/csv";
import { resetDb } from "./helpers";

const csv = `title,body,rating,review_date,source,curated,reviewer_name,reviewer_email,product_id,product_handle
Love it,"Great fit, ""super"" soft
would buy again",5,2025-03-01 10:00:00 UTC,web,ok,Sam,sam@x.test,1,believe-hoodie
Meh,Spam spam,1,2025-03-02,web,spam,Bot,b@x.test,1,believe-hoodie
Nice,Good,4,2025-04-01,web,ok,Jo,jo@x.test,1,believe-hoodie
`;

describe("Judge.me review import", () => {
  beforeEach(resetDb);

  it("parses quoted fields with commas, quotes and newlines", () => {
    const rows = parseCsv(csv);
    expect(rows[1][1]).toBe('Great fit, "super" soft\nwould buy again');
  });

  it("imports published reviews once, even if the file is uploaded twice", async () => {
    expect(await importJudgeMeCsv(csv)).toEqual({ imported: 2, skipped: 1 });
    expect(await importJudgeMeCsv(csv)).toEqual({ imported: 0, skipped: 3 });
    const r = await reviewsFor("believe-hoodie");
    expect(r.rows).toHaveLength(2);
    expect(r.average).toBe(4.5);
  });
});
