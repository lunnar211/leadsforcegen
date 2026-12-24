import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeAdminStats, isFakeAccount } from "../lib/adminStats.ts";

const wk = "2026-12-17T00:00:00Z";
const P = (id: string, email: string, plan: string, active: boolean, created = "2026-11-01T00:00:00Z") =>
  ({ id, email, plan, is_active: active, created_at: created });

describe("admin stats exclude fake probes", () => {
  it("124 banned testmail do not pollute total/pro/free", () => {
    const profiles = [
      P("1", "owner@gmail.com", "pro", true), P("2", "a@gmail.com", "pro", true),
      P("3", "b@yahoo.com", "pro", true), P("4", "c@gmail.com", "free", true),
      ...Array.from({ length: 124 }, (_, i) => P(`f${i}`, `probe${i}@testmail.com`, "free", false)),
    ];
    const s = computeAdminStats(profiles, new Set(), new Set(), wk);
    assert.equal(s.users, 4); assert.equal(s.pro, 3); assert.equal(s.free, 1);
    assert.equal(s.banned, 0); assert.equal(s.fakeBanned, 124);
    assert.equal(s.proManual, 3); assert.equal(s.proPaid, 0);
  });
  it("paid pro via captured payment or active sub is not manual", () => {
    const profiles = [P("1", "paid@gmail.com", "pro", true), P("2", "sub@gmail.com", "pro", true)];
    const s = computeAdminStats(profiles, new Set(["paid@gmail.com"]), new Set(["2"]), wk);
    assert.equal(s.proManual, 0); assert.equal(s.proPaid, 2);
  });
  it("isFakeAccount only fake domains", () => {
    assert.equal(isFakeAccount("x@test.com"), true);
    assert.equal(isFakeAccount("x@gmail.com"), false);
    assert.equal(isFakeAccount("x@testing-company.com"), false);
  });
});
