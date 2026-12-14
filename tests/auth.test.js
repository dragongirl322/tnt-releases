import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  checkPin,
  decideFloorAccess,
  decideSyncAccess,
  isAuthed,
  pinConfigured,
  resetPinAttempts,
  resetSyncAttempts,
  sessionToken,
} from "../lib/auth.js";

describe("store pin", { concurrency: false }, () => {
test("open board when STORE_PIN is unset", () => {
  delete process.env.STORE_PIN;
  resetPinAttempts();
  assert.equal(pinConfigured(), false);
  assert.equal(isAuthed(undefined), true);
});

test("STORE_PIN gates the session cookie", () => {
  process.env.STORE_PIN = " 2468 ";
  resetPinAttempts();
  assert.equal(pinConfigured(), true);
  assert.equal(checkPin("2468").ok, true);
  assert.equal(checkPin("nope").ok, false);
  assert.equal(isAuthed(sessionToken()), true);
  assert.equal(isAuthed("not-the-token"), false);
  delete process.env.STORE_PIN;
  resetPinAttempts();
});

test("X-Store-Pin opens the floor when the cookie is missing", () => {
  process.env.STORE_PIN = "2468";
  resetPinAttempts();
  assert.equal(decideFloorAccess({ headerPin: "2468" }).ok, true);
  assert.equal(decideFloorAccess({ headerPin: " 2468 " }).ok, true);
  assert.equal(decideFloorAccess({}).status, 401);
  assert.equal(decideFloorAccess({ headerPin: "nope" }).status, 401);
  delete process.env.STORE_PIN;
  resetPinAttempts();
});

test("a signed-in cookie is not charged for a bad PIN header", () => {
  process.env.STORE_PIN = "2468";
  resetPinAttempts();
  for (let i = 0; i < 8; i += 1) {
    assert.equal(decideFloorAccess({ cookieOk: true, headerPin: "nope" }).ok, true);
  }
  assert.equal(decideFloorAccess({ headerPin: "nope" }).status, 401);
  delete process.env.STORE_PIN;
  resetPinAttempts();
});

test("a missing header does not use up PIN tries", () => {
  process.env.STORE_PIN = "2468";
  resetPinAttempts();
  for (let i = 0; i < 9; i += 1) {
    assert.equal(decideFloorAccess({ headerPin: "  " }).status, 401);
  }
  assert.equal(decideFloorAccess({ headerPin: "2468" }).ok, true);
  delete process.env.STORE_PIN;
  resetPinAttempts();
});

test("SYNC_TOKEN is separate from the store PIN", () => {
  delete process.env.SYNC_TOKEN;
  resetSyncAttempts();
  assert.equal(decideSyncAccess({ token: "secret" }).status, 503);

  process.env.SYNC_TOKEN = " weekly-secret ";
  process.env.STORE_PIN = "2468";
  resetSyncAttempts();
  resetPinAttempts();
  assert.equal(decideSyncAccess({ token: "weekly-secret" }).ok, true);
  assert.equal(decideSyncAccess({ token: "Bearer weekly-secret" }).ok, true);
  assert.equal(decideSyncAccess({ token: "2468" }).status, 401);
  assert.equal(decideFloorAccess({ headerPin: "weekly-secret" }).status, 401);
  assert.equal(decideFloorAccess({ headerPin: "2468" }).ok, true);
  delete process.env.SYNC_TOKEN;
  delete process.env.STORE_PIN;
  resetSyncAttempts();
  resetPinAttempts();
});

test("too many wrong sync tokens pause that check only", () => {
  process.env.SYNC_TOKEN = "weekly-secret";
  process.env.STORE_PIN = "2468";
  resetSyncAttempts();
  resetPinAttempts();
  for (let i = 0; i < 8; i += 1) {
    assert.equal(decideSyncAccess({ token: "nope", ip: "sync" }).status, 401);
  }
  assert.equal(decideSyncAccess({ token: "weekly-secret", ip: "sync" }).status, 429);
  assert.equal(decideFloorAccess({ headerPin: "2468", ip: "sync" }).ok, true);
  delete process.env.SYNC_TOKEN;
  delete process.env.STORE_PIN;
  resetSyncAttempts();
  resetPinAttempts();
});

test("too many wrong headers pause PIN tries", () => {
  process.env.STORE_PIN = "2468";
  resetPinAttempts();
  for (let i = 0; i < 8; i += 1) {
    assert.equal(decideFloorAccess({ headerPin: "nope", ip: "scout" }).status, 401);
  }
  assert.equal(decideFloorAccess({ headerPin: "2468", ip: "scout" }).status, 429);
  assert.equal(decideFloorAccess({ headerPin: "2468", ip: "ipad" }).ok, true);
  delete process.env.STORE_PIN;
  resetPinAttempts();
});
});
