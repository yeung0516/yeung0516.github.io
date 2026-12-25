import assert from "node:assert/strict";
import { test } from "node:test";
import {
  HOST_ID,
  applyNearbyScore,
  createGuestSession,
  createHostSession,
  guestApplyRoster,
  guestApplyWelcome,
  hostAcceptHello,
  markNearbyReady,
  nearbyRoster,
  readyMessage,
  relayGuestIds,
  scoreMessage,
} from "../nearby-session.js";

function joinGuest(host, guest, pendingId) {
  const accepted = hostAcceptHello(host, guest.username, pendingId);
  assert.equal(accepted.ok, true);
  guestApplyWelcome(guest, accepted.welcome);
  guestApplyRoster(guest, accepted.roster);
  return accepted;
}

test("nearby guests get stable unique ids even with the same username", () => {
  const host = createHostSession("Mei");
  const guests = [createGuestSession("Mei"), createGuestSession("Mei"), createGuestSession("Mei")];
  guests.forEach((guest, index) => joinGuest(host, guest, `guest-${index + 1}`));
  assert.deepEqual(host.guests.map((guest) => guest.id), ["guest-1", "guest-2", "guest-3"]);
  assert.deepEqual(guests.map((guest) => guest.me), ["guest-1", "guest-2", "guest-3"]);
  assert.equal(new Set([HOST_ID, ...guests.map((guest) => guest.me)]).size, 4);
});

test("host roster sync shows every nearby player to each guest", () => {
  const host = createHostSession("Mei");
  const guestA = createGuestSession("Mei");
  const guestB = createGuestSession("Bo");
  joinGuest(host, guestA, "guest-1");
  const second = joinGuest(host, guestB, "guest-2");
  guestApplyRoster(guestA, second.roster);
  assert.equal(nearbyRoster(host).length, 3);
  assert.equal(guestA.players.length, 3);
  assert.equal(guestB.players.length, 3);
  assert.deepEqual(guestA.players.map((player) => player.id), ["host", "guest-1", "guest-2"]);
});

test("nearby scores stay on the sender id and do not double count", () => {
  const host = createHostSession("Mei");
  const guestA = createGuestSession("Mei");
  const guestB = createGuestSession("Mei");
  joinGuest(host, guestA, "guest-1");
  joinGuest(host, guestB, "guest-2");

  applyNearbyScore(guestA, scoreMessage(guestA, "star-pop", 40));
  const first = applyNearbyScore(host, scoreMessage(guestA, "star-pop", 40));
  assert.equal(first.total, 40);
  guestApplyRoster(guestA, first.roster);
  guestApplyRoster(guestB, first.roster);
  applyNearbyScore(host, scoreMessage(guestA, "star-pop", 40));
  assert.equal(nearbyRoster(host).find((player) => player.id === "guest-1").score, 40);
  assert.equal(nearbyRoster(host).find((player) => player.id === "guest-2").score, 0);
  assert.equal(guestA.players.find((player) => player.id === "guest-1").score, 40);

  applyNearbyScore(host, { type: "score", id: "guest-2", gameId: "star-pop", score: 70 });
  assert.equal(nearbyRoster(host).find((player) => player.id === "guest-2").score, 70);
  assert.deepEqual(relayGuestIds(host, "guest-1"), ["guest-2"]);
});

test("nearby ready waits for every unique id across 2 to 5 players", () => {
  for (const guestCount of [1, 2, 4]) {
    const host = createHostSession("Mei");
    const guests = Array.from({ length: guestCount }, () => createGuestSession("Mei"));
    guests.forEach((guest, index) => joinGuest(host, guest, `guest-${index + 1}`));
    const ids = [HOST_ID, ...guests.map((guest) => guest.me)];
    ids.slice(0, -1).forEach((id) => {
      const step = markNearbyReady(host, id);
      assert.equal(step.advanced, false);
    });
    const last = markNearbyReady(host, ids[ids.length - 1]);
    assert.equal(last.advanced, true);
    assert.equal(readyMessage(guests[0]).id, "guest-1");
  }
});

test("a repeated guest ready id cannot stand in for the other guests", () => {
  const host = createHostSession("Mei");
  joinGuest(host, createGuestSession("Mei"), "guest-1");
  joinGuest(host, createGuestSession("Mei"), "guest-2");
  markNearbyReady(host, "guest");
  markNearbyReady(host, "guest");
  const again = markNearbyReady(host, "guest-1");
  assert.equal(again.ok, true);
  assert.equal(again.advanced, false);
});
