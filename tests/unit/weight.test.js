import { test } from "node:test";
import assert from "node:assert/strict";
import { isValidWeight, parseWeight } from "../../src/lib/weight.js";

test("a blank or unreadable weight means not weighed", () => {
  for (const v of ["", null, undefined, "abc"]) assert.equal(parseWeight(v), null);
  assert.equal(parseWeight("0"), 0);
  assert.equal(parseWeight("2.5"), 2.5);
});

test("a weight is valid when the numeric(6,2) column can hold it", () => {
  for (const kg of [null, 0, 2.5, 9999.99, 9999.994]) assert.equal(isValidWeight(kg), true, `${kg}`);
  for (const kg of [-0.5, 9999.995, 10000, 12000]) assert.equal(isValidWeight(kg), false, `${kg}`);
});
