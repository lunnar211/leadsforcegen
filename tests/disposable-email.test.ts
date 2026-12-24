import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isFakeEmailDomain } from "../lib/auth/fakeDomains.ts";
import { emailGateReason } from "../lib/auth/emailGate.ts";

// 2026-12-24: test.com / testmail.com accounts reached the admin
// user list because the disposable-domain snapshot never listed
// them. They are now blocked at signup, login and API auth, and
// existing matches are auto-banned in lib/quota getAuthUser.
describe("fake email domains", () => {
  it("blocks test.com and testmail.com, incl. subdomains and case", () => {
    assert.equal(isFakeEmailDomain("test.com"), true);
    assert.equal(isFakeEmailDomain("testmail.com"), true);
    assert.equal(isFakeEmailDomain("mail.test.com"), true);
    assert.equal(isFakeEmailDomain("TESTMAIL.COM"), true);
    assert.equal(isFakeEmailDomain("test.org"), true);
    assert.equal(isFakeEmailDomain("example.com"), true);
  });
  it("blocks reserved TLDs", () => {
    assert.equal(isFakeEmailDomain("anything.test"), true);
    assert.equal(isFakeEmailDomain("x.example"), true);
    assert.equal(isFakeEmailDomain("x.invalid"), true);
    assert.equal(isFakeEmailDomain("x.localhost"), true);
  });
  it("never blocks real providers or company domains", () => {
    for (const d of [
      "gmail.com",
      "outlook.com",
      "yahoo.com",
      "hotmail.com",
      "icloud.com",
      "proton.me",
      "company.com",
      "testing-company.com",
      "testament.com",
      "latest.com",
    ]) {
      assert.equal(isFakeEmailDomain(d), false, d);
    }
  });
  it("gate denies a confirmed test.com account as disposable", () => {
    assert.equal(
      emailGateReason({
        email: "bot@test.com",
        emailConfirmedAt: "2026-01-01",
        provider: "email",
        disposable: isFakeEmailDomain("test.com"),
      }),
      "disposable",
    );
    assert.equal(
      emailGateReason({
        email: "real@gmail.com",
        emailConfirmedAt: "2026-01-01",
        provider: "email",
        disposable: isFakeEmailDomain("gmail.com"),
      }),
      "ok",
    );
  });
});
