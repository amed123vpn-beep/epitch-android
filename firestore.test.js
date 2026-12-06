const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const { test, before, after, beforeEach } = require("node:test");
const fs = require("node:fs");

let testEnv;
const PROJECT_ID = process.env.GCP_PROJECT || "demo-no-project";
const ALICE_UID = "alice_uid_123";
const BOB_UID = "bob_uid_456";
const CHARLIE_UID = "charlie_uid_789";

const [emulatorHost, emulatorPortStr] = (process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085").split(":");
const emulatorPort = parseInt(emulatorPortStr, 10);

before(async () => {
  const rules = fs.readFileSync("./firestore.rules", "utf8");
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: emulatorHost,
      port: emulatorPort,
    },
  });
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

beforeEach(async () => {
  if (testEnv) {
    await testEnv.clearFirestore();
  }
});

test("Unauthenticated users cannot read or write profiles, cards, events, or rooms", async () => {
  const unauth = testEnv.unauthenticatedContext().firestore();
  const past = new Date(Date.now() - 2000);
  await assertFails(unauth.collection("users").doc(ALICE_UID).get());
  await assertFails(
    unauth.collection("users").doc(ALICE_UID).set({
      userId: ALICE_UID,
      clubName: "Vetadience FC",
      coins: 10000,
      division: 100,
      divisionPoints: 0,
      divisionMatchesPlayed: 0,
      cupsWon: 0,
      activeFormation: "4-3-3",
      activeManagerId: "mgr_starter",
      createdAt: past,
      updatedAt: past,
    })
  );
  await assertFails(unauth.collection("rooms").doc("4829").get());
});

test("Club owner can create/update profile and cards; cross-user access and @DocumentId 'id' are rejected", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const past = new Date(Date.now() - 5000);

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).set({
      userId: ALICE_UID,
      clubName: "ePitch Stars",
      coins: 10000,
      division: 100,
      divisionPoints: 0,
      divisionMatchesPlayed: 0,
      cupsWon: 0,
      activeFormation: "4-3-3",
      activeManagerId: "mgr_starter",
      createdAt: past,
      updatedAt: past,
    })
  );

  // Partial update succeeds
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).update({
      coins: 8500,
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Immutable createdAt mutation fails
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).update({
      createdAt: new Date(Date.now() - 500),
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Bob cannot read or mutate Alice's profile
  await assertFails(bobDb.collection("users").doc(ALICE_UID).get());
  await assertFails(bobDb.collection("users").doc(ALICE_UID).update({ coins: 0, updatedAt: new Date(Date.now() - 500) }));

  // Alice adds a Big Time Legend card (NO 'id' field)
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("cards").doc("card_amine").set({
      userId: ALICE_UID,
      templateId: "bt_mohamed_amine",
      name: "MOHAMED AMINE",
      tier: "BIG_TIME",
      position: "ALL",
      ovr: 99,
      pace: 98,
      shooting: 99,
      passing: 98,
      dribbling: 99,
      defending: 92,
      physical: 95,
      nationality: "MAR",
      slotIndex: 9,
      createdAt: past,
      updatedAt: past,
    })
  );

  // Reject card payload containing 'id' field
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("cards").doc("card_bad").set({
      id: "card_bad",
      userId: ALICE_UID,
      templateId: "bt_anass",
      name: "ANASS",
      tier: "BIG_TIME",
      position: "ALL",
      ovr: 99,
      pace: 99,
      shooting: 97,
      passing: 98,
      dribbling: 99,
      defending: 91,
      physical: 94,
      nationality: "MAR",
      slotIndex: -1,
      createdAt: past,
      updatedAt: past,
    })
  );

  // Subcollection list query succeeds for Alice, fails for Bob
  await assertSucceeds(aliceDb.collection("users").doc(ALICE_UID).collection("cards").get());
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("cards").get());
});

test("Online 1v1 Room lifecycle: 4-digit code create, guest join, member sync, terminal lock, and filtered list", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const charlieDb = testEnv.authenticatedContext(CHARLIE_UID).firestore();
  const past = new Date(Date.now() - 5000);

  // Invalid non-4-digit room code fails
  await assertFails(
    aliceDb.collection("rooms").doc("ABC").set({
      roomCode: "ABC",
      hostId: ALICE_UID,
      hostName: "Alice FC",
      hostOvr: 95,
      memberUids: [ALICE_UID],
      status: "waiting",
      extraTime: true,
      penalties: true,
      hostScore: 0,
      guestScore: 0,
      matchMinute: 0,
      ballX: 0,
      ballZ: 0,
      hostX: -10,
      hostZ: 0,
      guestX: 10,
      guestZ: 0,
      iceConfig: "stun:stun.l.google.com:19302",
      createdAt: past,
      updatedAt: past,
    })
  );

  // Host creates valid 4-digit room
  await assertSucceeds(
    aliceDb.collection("rooms").doc("4829").set({
      roomCode: "4829",
      hostId: ALICE_UID,
      hostName: "Alice FC",
      hostOvr: 95,
      memberUids: [ALICE_UID],
      status: "waiting",
      extraTime: true,
      penalties: true,
      hostScore: 0,
      guestScore: 0,
      matchMinute: 0,
      ballX: 0,
      ballZ: 0,
      hostX: -10,
      hostZ: 0,
      guestX: 10,
      guestZ: 0,
      iceConfig: "stun:stun.l.google.com:19302,turn:openrelay.metered.ca:80",
      createdAt: past,
      updatedAt: past,
    })
  );

  // Bob joins room 4829
  await assertSucceeds(
    bobDb.collection("rooms").doc("4829").update({
      guestId: BOB_UID,
      guestName: "Bob United",
      guestOvr: 92,
      memberUids: [ALICE_UID, BOB_UID],
      status: "playing",
      updatedAt: new Date(Date.now() - 2000),
    })
  );

  // Charlie cannot hijack or update playing match
  await assertFails(
    charlieDb.collection("rooms").doc("4829").update({
      hostScore: 10,
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Filtered list query for Alice succeeds; unfiltered list fails
  await assertSucceeds(
    aliceDb.collection("rooms").where("memberUids", "array-contains", ALICE_UID).get()
  );
  await assertFails(aliceDb.collection("rooms").get());

  // Host finishes match; subsequent updates blocked by terminal state lock
  await assertSucceeds(
    aliceDb.collection("rooms").doc("4829").update({
      hostScore: 2,
      guestScore: 1,
      matchMinute: 90,
      status: "finished",
      winnerId: ALICE_UID,
      updatedAt: new Date(Date.now() - 500),
    })
  );
  await assertFails(
    bobDb.collection("rooms").doc("4829").update({
      guestScore: 3,
      updatedAt: new Date(Date.now() - 200),
    })
  );
});
