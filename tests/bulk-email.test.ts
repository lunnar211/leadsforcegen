// Bulk-email safety tests (2026-12-17): attachment allowlist and
// list extraction/dedupe. Pure logic — no mail is sent.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { attachmentAllowed } from "../lib/email/attachments.ts";
import { extractEmails, emailShapeOk } from "../lib/email/extract.ts";

describe("attachment allowlist", () => {
  it("documents and images allowed", () => {
    for (const n of ["offer.pdf", "photo.JPG", "list.csv", "deck.pptx", "sheet.xlsx"]) {
      assert.equal(attachmentAllowed(n), true, n);
    }
  });
  it("executables, scripts, HTML and macro files refused", () => {
    for (const n of ["run.exe", "x.js", "page.html", "invoice.docm", "book.xlsm", "a.zip", "noext"]) {
      assert.equal(attachmentAllowed(n), false, n);
    }
  });
});

describe("list extraction", () => {
  it("dedupes, lowercases, drops malformed", () => {
    const out = extractEmails("A@Example.com, a@example.com\nbad..dots@example.com, ben@test.org junk");
    assert.deepEqual(out, ["a@example.com", "ben@test.org"]);
  });
  it("shape check", () => {
    assert.equal(emailShapeOk("a@example.com"), true);
    assert.equal(emailShapeOk("not-an-email"), false);
  });
});
