import test from "node:test";
import assert from "node:assert/strict";
import { fitTransform, screenToImage, imageToScreen, findNearbyStamp, isClearTap, nextStampNumber } from "../src/core.js";

test("image coordinates survive fit, zoom and pan round trip", () => {
  const transform = fitTransform(390, 600, 2400, 1800, 2.4, 37, -28);
  const original = { x: 1732.25, y: 811.5 };
  const restored = screenToImage(imageToScreen(original, transform), transform);
  assert.ok(Math.abs(restored.x - original.x) < 1e-8);
  assert.ok(Math.abs(restored.y - original.y) < 1e-8);
});

test("near duplicate is detected but a dense legitimate neighbor can be outside threshold", () => {
  const stamps = [{ x: 100, y: 100, radius: 12 }];
  assert.equal(findNearbyStamp(stamps, { x: 108, y: 103 }, 12), stamps[0]);
  assert.equal(findNearbyStamp(stamps, { x: 116, y: 100 }, 12), null);
});

test("swipes and long presses are not clear taps", () => {
  assert.equal(isClearTap({ x: 0, y: 0 }, { x: 4, y: 5 }, 120), true);
  assert.equal(isClearTap({ x: 0, y: 0 }, { x: 20, y: 0 }, 120), false);
  assert.equal(isClearTap({ x: 0, y: 0 }, { x: 1, y: 1 }, 900), false);
});

test("numbering continues beyond hundreds", () => {
  const stamps = Array.from({ length: 1001 }, (_, index) => ({ number: index + 1 }));
  assert.equal(nextStampNumber(stamps), 1002);
});
