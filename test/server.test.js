import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import WebSocket from "ws";
import { createProjectServer } from "../server.js";

async function startProjectServer(t, options) {
  const project = createProjectServer({ startInLobby: false, ...options });
  await new Promise((resolve, reject) => {
    project.httpServer.once("error", reject);
    project.httpServer.listen(0, "127.0.0.1", resolve);
  });

  const { port } = project.httpServer.address();
  t.after(async () => {
    const closeWebSockets = new Promise((resolve) => project.websocketServer.close(resolve));
    for (const client of project.websocketServer.clients) client.terminate();
    await closeWebSockets;
    await new Promise((resolve, reject) => {
      project.httpServer.close((error) => error ? reject(error) : resolve());
    });
  });

  return {
    ...project,
    baseUrl: `http://127.0.0.1:${port}`,
    socketUrl: `ws://127.0.0.1:${port}`,
  };
}

async function connectRole(socketUrl, role) {
  const socket = new WebSocket(`${socketUrl}/?role=${role}`);
  const messages = [];
  const waiters = [];
  socket.on("message", (rawMessage) => {
    const message = JSON.parse(rawMessage.toString());
    const resolve = waiters.shift();
    if (resolve) resolve(message);
    else messages.push(message);
  });
  await once(socket, "open");
  return {
    socket,
    messages,
    nextMessage() {
      if (messages.length) return Promise.resolve(messages.shift());
      return new Promise((resolve) => waiters.push(resolve));
    },
  };
}

test("relays monster and receiver poses, including the latest poses for new clients", async (t) => {
  const { baseUrl, socketUrl } = await startProjectServer(t);
  const page = await fetch(baseUrl);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /The Recorder/);

  const monster = await connectRole(socketUrl, "monster");
  const recorder = await connectRole(socketUrl, "recorder");
  assert.deepEqual(await recorder.nextMessage(), {
    type: "game-state",
    maxHealth: 1000,
    health: 1000,
    phase: "playing",
  });
  const monsterPose = {
    type: "monster-pose",
    position: { x: 1.25, z: 5.5 },
    yaw: -0.3,
    pitch: 0.12,
    moving: false,
  };

  monster.socket.send(JSON.stringify(monsterPose));
  assert.deepEqual(await recorder.nextMessage(), monsterPose);

  const movedMonsterPose = {
    ...monsterPose,
    position: { x: 1.25, z: 4.7 },
    moving: true,
  };
  monster.socket.send(JSON.stringify(movedMonsterPose));
  assert.deepEqual(await recorder.nextMessage(), movedMonsterPose);

  const playerPose = {
    type: "player-pose",
    role: "recorder",
    position: { x: -3.1, z: 9.8 },
    yaw: 0.2,
    pitch: -0.1,
    moving: true,
    recording: true,
  };
  recorder.socket.send(JSON.stringify(playerPose));
  assert.deepEqual(await monster.nextMessage(), playerPose);

  const talker = await connectRole(socketUrl, "talker");
  assert.deepEqual(await talker.nextMessage(), {
    type: "game-state",
    maxHealth: 1000,
    health: 1000,
    phase: "playing",
  });
  assert.deepEqual(await talker.nextMessage(), movedMonsterPose);
  assert.deepEqual(await talker.nextMessage(), playerPose);

  const stoppedRecordingPose = { ...playerPose, recording: false };
  recorder.socket.send(JSON.stringify(stoppedRecordingPose));
  assert.deepEqual(await monster.nextMessage(), stoppedRecordingPose);
  assert.deepEqual(await talker.nextMessage(), stoppedRecordingPose);
});

test("allows only one connected client per role and releases the role on disconnect", async (t) => {
  const { socketUrl } = await startProjectServer(t);
  const roles = ["monster", "recorder", "uncontrollable", "shooter", "talker"];

  for (const role of roles) {
    const activeClient = await connectRole(socketUrl, role);
    const duplicateClient = await connectRole(socketUrl, role);
    const duplicateClosed = once(duplicateClient.socket, "close");

    assert.deepEqual(await duplicateClient.nextMessage(), { type: "role-taken", role });
    const [code] = await duplicateClosed;
    assert.equal(code, 1008);

    const activeClosed = once(activeClient.socket, "close");
    activeClient.socket.close();
    await activeClosed;
  }

  const availableClient = await connectRole(socketUrl, "recorder");
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(availableClient.socket.readyState, WebSocket.OPEN);
});

test("rejects receiver clients publishing monster poses", async (t) => {
  const { socketUrl } = await startProjectServer(t);
  const receiver = await connectRole(socketUrl, "shooter");
  const closed = once(receiver.socket, "close");
  receiver.socket.send(JSON.stringify({
    type: "monster-pose",
    position: { x: 0, z: 6 },
    yaw: 0,
    pitch: 0,
  }));

  const [code] = await closed;
  assert.equal(code, 1008);
});

test("rejects monster poses without movement state", async (t) => {
  const { socketUrl } = await startProjectServer(t);
  const monster = await connectRole(socketUrl, "monster");
  const closed = once(monster.socket, "close");
  monster.socket.send(JSON.stringify({
    type: "monster-pose",
    position: { x: 0, z: 6 },
    yaw: 0,
    pitch: 0,
  }));

  const [code] = await closed;
  assert.equal(code, 1008);
});

test("rejects recording state from roles other than the recorder", async (t) => {
  const { socketUrl } = await startProjectServer(t);
  const talker = await connectRole(socketUrl, "talker");
  const closed = once(talker.socket, "close");
  talker.socket.send(JSON.stringify({
    type: "player-pose",
    role: "talker",
    position: { x: -3.35, z: 10.1 },
    yaw: 0,
    pitch: 0,
    moving: false,
    recording: true,
  }));

  const [code] = await closed;
  assert.equal(code, 1008);
});

test("resolves shooter hits, enforces reload, and shares health only with receiver roles", async (t) => {
  let currentTime = 1000;
  const randomValues = [0.59, 0.6, 0.85, 0.95];
  const { socketUrl } = await startProjectServer(t, {
    now: () => currentTime,
    random: () => randomValues.shift() ?? 0,
  });
  const monster = await connectRole(socketUrl, "monster");
  const shooter = await connectRole(socketUrl, "shooter");
  const receivers = [
    shooter,
    await connectRole(socketUrl, "recorder"),
    await connectRole(socketUrl, "uncontrollable"),
    await connectRole(socketUrl, "talker"),
  ];
  const initialGameState = {
    type: "game-state",
    maxHealth: 1000,
    health: 1000,
    phase: "playing",
  };
  for (const receiver of receivers) {
    assert.deepEqual(await receiver.nextMessage(), initialGameState);
  }

  const monsterPose = {
    type: "monster-pose",
    position: { x: 0, z: 6 },
    yaw: 0,
    pitch: 0,
    moving: false,
  };
  monster.socket.send(JSON.stringify(monsterPose));
  for (const receiver of receivers) {
    assert.deepEqual(await receiver.nextMessage(), monsterPose);
  }

  const shooterPose = {
    type: "player-pose",
    role: "shooter",
    position: { x: -1.12, z: 9.5 },
    yaw: Math.atan2(-1.12, 3.5),
    pitch: 0,
    moving: false,
    recording: false,
  };
  shooter.socket.send(JSON.stringify(shooterPose));
  assert.deepEqual(await monster.nextMessage(), shooterPose);
  for (const receiver of receivers.slice(1)) {
    assert.deepEqual(await receiver.nextMessage(), shooterPose);
  }

  const expectedHits = [
    { color: "red", damage: 10, health: 990 },
    { color: "blue", damage: 25, health: 965 },
    { color: "purple", damage: 50, health: 915 },
    { color: "green", damage: 37, health: 878 },
  ];
  for (const [index, expected] of expectedHits.entries()) {
    if (index > 0) currentTime += 5000;
    shooter.socket.send(JSON.stringify({ type: "fire" }));

    const shot = await shooter.nextMessage();
    assert.equal(shot.type, "shot-fired");
    assert.equal(shot.color, expected.color);
    assert.equal(shot.damage, expected.damage);
    assert.equal(shot.hit, true);
    assert.equal(shot.impact.z > 6, true);
    assert.deepEqual(await monster.nextMessage(), shot);
    assert.equal(Object.hasOwn(shot, "health"), false);

    for (const receiver of receivers.slice(1)) {
      assert.deepEqual(await receiver.nextMessage(), shot);
      assert.deepEqual(await receiver.nextMessage(), {
        type: "game-state",
        maxHealth: 1000,
        health: expected.health,
        phase: "playing",
      });
    }
    assert.deepEqual(await shooter.nextMessage(), {
      type: "game-state",
      maxHealth: 1000,
      health: expected.health,
      phase: "playing",
    });

    if (index === 0) {
      currentTime += 1;
      shooter.socket.send(JSON.stringify({ type: "fire" }));
      assert.deepEqual(await shooter.nextMessage(), {
        type: "shot-rejected",
        reason: "reloading",
        retryAfterMs: 4999,
      });
    }
  }

  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(monster.messages, []);
});

test("damages the monster after a sustained recording-camera stare and stops when it looks away", async (t) => {
  let currentTime = 1000;
  const { socketUrl } = await startProjectServer(t, { now: () => currentTime });
  const monster = await connectRole(socketUrl, "monster");
  const recorder = await connectRole(socketUrl, "recorder");
  assert.deepEqual(await recorder.nextMessage(), {
    type: "game-state",
    maxHealth: 1000,
    health: 1000,
    phase: "playing",
  });

  const recorderPose = (recording) => ({
    type: "player-pose",
    role: "recorder",
    position: { x: 3.35, z: 10 },
    yaw: 0,
    pitch: 0,
    moving: false,
    recording,
  });
  const monsterPose = (yaw = Math.PI) => ({
    type: "monster-pose",
    position: { x: 0, z: 6 },
    yaw,
    pitch: 0,
    moving: false,
    viewAspect: 2,
  });
  async function sendRecorderPose(recording) {
    const pose = recorderPose(recording);
    recorder.socket.send(JSON.stringify(pose));
    assert.deepEqual(await monster.nextMessage(), pose);
  }
  async function sendMonsterPose(yaw = Math.PI, expectedHealth) {
    const pose = monsterPose(yaw);
    monster.socket.send(JSON.stringify(pose));
    assert.deepEqual(await recorder.nextMessage(), pose);
    if (expectedHealth !== undefined) {
      assert.deepEqual(await recorder.nextMessage(), {
        type: "game-state",
        maxHealth: 1000,
        health: expectedHealth,
        phase: "playing",
      });
    }
  }

  await sendRecorderPose(false);
  await sendMonsterPose();
  currentTime += 1;
  await sendRecorderPose(true);
  await sendMonsterPose();

  for (let elapsed = 200; elapsed <= 10000; elapsed += 200) {
    currentTime = 1001 + elapsed;
    await sendMonsterPose(Math.PI, elapsed === 10000 ? 990 : undefined);
    await sendRecorderPose(true);
  }
  for (let elapsed = 10200; elapsed <= 13000; elapsed += 200) {
    currentTime = 1001 + elapsed;
    await sendMonsterPose(Math.PI, elapsed === 13000 ? 980 : undefined);
    await sendRecorderPose(true);
  }

  currentTime += 200;
  await sendMonsterPose(0);
  await sendRecorderPose(true);
  for (let elapsed = 200; elapsed <= 5000; elapsed += 200) {
    currentTime += 200;
    await sendMonsterPose(0);
    await sendRecorderPose(true);
  }

  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(monster.messages, []);
  assert.deepEqual(recorder.messages, []);
});

test("rejects shots from non-shooter roles", async (t) => {
  const { socketUrl } = await startProjectServer(t);
  const recorder = await connectRole(socketUrl, "recorder");
  const closed = once(recorder.socket, "close");
  recorder.socket.send(JSON.stringify({ type: "fire" }));

  const [code] = await closed;
  assert.equal(code, 1008);
});

test("announces monster escape without sending its health to the monster role", async (t) => {
  const { socketUrl } = await startProjectServer(t);
  const monster = await connectRole(socketUrl, "monster");
  const recorder = await connectRole(socketUrl, "recorder");
  await recorder.nextMessage();

  const exitPose = {
    type: "monster-pose",
    position: { x: 0, z: -130.5 },
    yaw: 0,
    pitch: 0,
    moving: true,
  };
  monster.socket.send(JSON.stringify(exitPose));

  assert.deepEqual(await recorder.nextMessage(), exitPose);
  assert.deepEqual(await recorder.nextMessage(), {
    type: "game-state",
    maxHealth: 1000,
    health: 1000,
    phase: "monster-escaped",
  });
  const monsterResult = await monster.nextMessage();
  assert.deepEqual(monsterResult, { type: "round-over", outcome: "monster-escaped" });
  assert.equal(Object.hasOwn(monsterResult, "health"), false);
});

test("stops the monster when its shared health reaches zero", async (t) => {
  let currentTime = 1000;
  const { socketUrl } = await startProjectServer(t, {
    now: () => currentTime,
    random: () => 0.9,
  });
  const monster = await connectRole(socketUrl, "monster");
  const shooter = await connectRole(socketUrl, "shooter");
  await shooter.nextMessage();

  monster.socket.send(JSON.stringify({
    type: "monster-pose",
    position: { x: 0, z: 6 },
    yaw: 0,
    pitch: 0,
    moving: false,
  }));
  await shooter.nextMessage();
  shooter.socket.send(JSON.stringify({
    type: "player-pose",
    role: "shooter",
    position: { x: 0, z: 10 },
    yaw: 0,
    pitch: 0,
    moving: false,
    recording: false,
  }));
  await monster.nextMessage();

  for (let shotIndex = 0; shotIndex < 20; shotIndex += 1) {
    shooter.socket.send(JSON.stringify({ type: "fire" }));
    const shot = await shooter.nextMessage();
    assert.equal(shot.type, "shot-fired");
    assert.equal(shot.color, "purple");
    assert.equal(shot.damage, 50);
    assert.equal(shot.hit, true);
    assert.equal((await monster.nextMessage()).type, "shot-fired");

    const health = 1000 - (shotIndex + 1) * 50;
    const phase = health === 0 ? "monster-stopped" : "playing";
    assert.deepEqual(await shooter.nextMessage(), {
      type: "game-state",
      maxHealth: 1000,
      health,
      phase,
    });

    if (health === 0) {
      assert.deepEqual(await shooter.nextMessage(), {
        type: "round-over",
        outcome: "monster-stopped",
      });
      assert.deepEqual(await monster.nextMessage(), {
        type: "round-over",
        outcome: "monster-stopped",
      });
    } else {
      currentTime += 5000;
    }
  }
});

test("applies one charged fighter punch per release with matching screen effects", async (t) => {
  let currentTime = 1000;
  const { socketUrl } = await startProjectServer(t, { now: () => currentTime });
  const monster = await connectRole(socketUrl, "monster");
  const fighter = await connectRole(socketUrl, "uncontrollable");
  const receivers = [
    fighter,
    await connectRole(socketUrl, "recorder"),
    await connectRole(socketUrl, "shooter"),
    await connectRole(socketUrl, "talker"),
  ];
  const initialGameState = {
    type: "game-state",
    maxHealth: 1000,
    health: 1000,
    phase: "playing",
  };
  for (const receiver of receivers) {
    assert.deepEqual(await receiver.nextMessage(), initialGameState);
  }

  const monsterPose = {
    type: "monster-pose",
    position: { x: 0, z: 6 },
    yaw: 0,
    pitch: 0,
    moving: false,
  };
  monster.socket.send(JSON.stringify(monsterPose));
  for (const receiver of receivers) {
    assert.deepEqual(await receiver.nextMessage(), monsterPose);
  }

  const fighterPose = {
    type: "player-pose",
    role: "uncontrollable",
    position: { x: 0, z: 7.5 },
    yaw: 0,
    pitch: 0,
    moving: false,
    recording: false,
  };
  fighter.socket.send(JSON.stringify(fighterPose));
  assert.deepEqual(await monster.nextMessage(), fighterPose);
  for (const receiver of receivers.slice(1)) {
    assert.deepEqual(await receiver.nextMessage(), fighterPose);
  }

  const expectedPunches = [
    { heldMs: 0, damage: 10, blurMs: 0, shakeMs: 0, flashMs: 0, invertMs: 0, health: 990 },
    { heldMs: 10000, damage: 20, blurMs: 5000, shakeMs: 0, flashMs: 0, invertMs: 0, health: 970 },
    { heldMs: 25000, damage: 30, blurMs: 10000, shakeMs: 0, flashMs: 0, invertMs: 0, health: 940 },
    { heldMs: 40000, damage: 40, blurMs: 20000, shakeMs: 20000, flashMs: 0, invertMs: 0, health: 900 },
    { heldMs: 60000, damage: 50, blurMs: 30000, shakeMs: 30000, flashMs: 130, invertMs: 30000, health: 850 },
  ];
  for (const expected of expectedPunches) {
    fighter.socket.send(JSON.stringify({ type: "punch", heldMs: expected.heldMs }));
    const punch = await fighter.nextMessage();
    assert.deepEqual(punch, {
      type: "punch-fired",
      role: "uncontrollable",
      heldMs: expected.heldMs,
      reloadTimeMs: 5000,
      damage: expected.damage,
      blurMs: expected.blurMs,
      shakeMs: expected.shakeMs,
      flashMs: expected.flashMs,
      invertMs: expected.invertMs,
      position: { x: 0, z: 6 },
    });
    assert.deepEqual(await monster.nextMessage(), punch);

    for (const receiver of receivers.slice(1)) {
      assert.deepEqual(await receiver.nextMessage(), punch);
      assert.deepEqual(await receiver.nextMessage(), {
        type: "game-state",
        maxHealth: 1000,
        health: expected.health,
        phase: "playing",
      });
    }
    assert.deepEqual(await fighter.nextMessage(), {
      type: "game-state",
      maxHealth: 1000,
      health: expected.health,
      phase: "playing",
    });

    currentTime += 1;
    fighter.socket.send(JSON.stringify({ type: "punch", heldMs: expected.heldMs }));
    assert.deepEqual(await fighter.nextMessage(), {
      type: "punch-result",
      hit: false,
      reason: "reloading",
      retryAfterMs: 4999,
    });
    currentTime += 4999;
  }

  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(monster.messages, []);
});

test("fighter punches only damage the monster at close range", async (t) => {
  let currentTime = 1000;
  const { socketUrl } = await startProjectServer(t, { now: () => currentTime });
  const monster = await connectRole(socketUrl, "monster");
  const fighter = await connectRole(socketUrl, "uncontrollable");
  await fighter.nextMessage();

  monster.socket.send(JSON.stringify({
    type: "monster-pose",
    position: { x: 0, z: 6 },
    yaw: 0,
    pitch: 0,
    moving: false,
  }));
  await fighter.nextMessage();
  fighter.socket.send(JSON.stringify({
    type: "player-pose",
    role: "uncontrollable",
    position: { x: 0, z: 8.5 },
    yaw: 0,
    pitch: 0,
    moving: false,
    recording: false,
  }));
  await monster.nextMessage();

  fighter.socket.send(JSON.stringify({ type: "punch", heldMs: 60000 }));
  assert.deepEqual(await fighter.nextMessage(), {
    type: "punch-result",
    hit: false,
    reason: "out-of-range",
    retryAfterMs: 5000,
  });
  fighter.socket.send(JSON.stringify({ type: "punch", heldMs: 60000 }));
  assert.deepEqual(await fighter.nextMessage(), {
    type: "punch-result",
    hit: false,
    reason: "reloading",
    retryAfterMs: 5000,
  });

  const newReceiver = await connectRole(socketUrl, "talker");
  assert.deepEqual(await newReceiver.nextMessage(), {
    type: "game-state",
    maxHealth: 1000,
    health: 1000,
    phase: "playing",
  });
});

test("rejects punches from roles other than the fighter", async (t) => {
  const { socketUrl } = await startProjectServer(t);
  const talker = await connectRole(socketUrl, "talker");
  const closed = once(talker.socket, "close");
  talker.socket.send(JSON.stringify({ type: "punch", heldMs: 10000 }));

  const [code] = await closed;
  assert.equal(code, 1008);
});

test("talk bubbles damage the monster once when visible as speech begins", async (t) => {
  let currentTime = 1000;
  const { socketUrl } = await startProjectServer(t, { now: () => currentTime });
  const monster = await connectRole(socketUrl, "monster");
  const talker = await connectRole(socketUrl, "talker");
  assert.deepEqual(await talker.nextMessage(), {
    type: "game-state",
    maxHealth: 1000,
    health: 1000,
    phase: "playing",
  });

  const monsterPose = {
    type: "monster-pose",
    position: { x: 0, z: 6 },
    yaw: 0,
    pitch: 0,
    moving: false,
    viewAspect: 2,
  };
  monster.socket.send(JSON.stringify(monsterPose));
  assert.deepEqual(await talker.nextMessage(), monsterPose);

  const talkerPose = {
    type: "player-pose",
    role: "talker",
    position: { x: -3.35, z: 0 },
    yaw: 0,
    pitch: 0,
    moving: false,
    recording: false,
  };
  talker.socket.send(JSON.stringify(talkerPose));
  assert.deepEqual(await monster.nextMessage(), talkerPose);

  talker.socket.send(JSON.stringify({ type: "talk", lineId: 0 }));
  const speech = {
    type: "talk-fired",
    talkId: 1,
    lineId: 0,
    position: { x: -3.35, z: 0 },
    durationMs: 5000,
    cooldownMs: 3000,
  };
  assert.deepEqual(await talker.nextMessage(), speech);
  assert.deepEqual(await monster.nextMessage(), speech);
  assert.deepEqual(await talker.nextMessage(), {
    type: "game-state",
    maxHealth: 1000,
    health: 990,
    phase: "playing",
  });

  currentTime = 6000;
  monster.socket.send(JSON.stringify(monsterPose));
  assert.deepEqual(await talker.nextMessage(), monsterPose);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(talker.messages, []);
  assert.deepEqual(monster.messages, []);

  talker.socket.send(JSON.stringify({ type: "talk", lineId: 1 }));
  assert.deepEqual(await talker.nextMessage(), {
    type: "talk-rejected",
    reason: "cooldown",
    retryAfterMs: 3000,
  });
});

test("talk bubbles do not damage if first seen after they appear", async (t) => {
  let currentTime = 2000;
  const { socketUrl } = await startProjectServer(t, { now: () => currentTime });
  const monster = await connectRole(socketUrl, "monster");
  const talker = await connectRole(socketUrl, "talker");
  await talker.nextMessage();

  const monsterPose = {
    type: "monster-pose",
    position: { x: 0, z: 6 },
    yaw: Math.PI,
    pitch: 0,
    moving: false,
    viewAspect: 1,
  };
  monster.socket.send(JSON.stringify(monsterPose));
  assert.deepEqual(await talker.nextMessage(), monsterPose);

  const talkerPose = {
    type: "player-pose",
    role: "talker",
    position: { x: 0, z: 0 },
    yaw: 0,
    pitch: 0,
    moving: false,
    recording: false,
  };
  talker.socket.send(JSON.stringify(talkerPose));
  assert.deepEqual(await monster.nextMessage(), talkerPose);

  talker.socket.send(JSON.stringify({ type: "talk", lineId: 0 }));
  assert.equal((await talker.nextMessage()).type, "talk-fired");
  assert.equal((await monster.nextMessage()).type, "talk-fired");

  monster.socket.send(JSON.stringify({ ...monsterPose, yaw: 0 }));
  assert.deepEqual(await talker.nextMessage(), { ...monsterPose, yaw: 0 });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(talker.messages, []);
});

test("talk bubbles expire after five seconds and cannot damage afterward", async (t) => {
  let currentTime = 2000;
  const { socketUrl } = await startProjectServer(t, { now: () => currentTime });
  const monster = await connectRole(socketUrl, "monster");
  const talker = await connectRole(socketUrl, "talker");
  await talker.nextMessage();

  const monsterPose = {
    type: "monster-pose",
    position: { x: 0, z: 6 },
    yaw: Math.PI,
    pitch: 0,
    moving: false,
  };
  monster.socket.send(JSON.stringify(monsterPose));
  await talker.nextMessage();
  talker.socket.send(JSON.stringify({
    type: "player-pose",
    role: "talker",
    position: { x: 0, z: 0 },
    yaw: 0,
    pitch: 0,
    moving: false,
    recording: false,
  }));
  await monster.nextMessage();

  talker.socket.send(JSON.stringify({ type: "talk", lineId: 2 }));
  assert.equal((await talker.nextMessage()).type, "talk-fired");
  assert.equal((await monster.nextMessage()).type, "talk-fired");

  currentTime = 7000;
  const aimedPose = { ...monsterPose, yaw: 0 };
  monster.socket.send(JSON.stringify(aimedPose));
  assert.deepEqual(await talker.nextMessage(), aimedPose);

  const observer = await connectRole(socketUrl, "shooter");
  assert.deepEqual(await observer.nextMessage(), {
    type: "game-state",
    maxHealth: 1000,
    health: 1000,
    phase: "playing",
  });
});

test("rejects talk requests from roles other than the talker", async (t) => {
  const { socketUrl } = await startProjectServer(t);
  const shooter = await connectRole(socketUrl, "shooter");
  await shooter.nextMessage();
  const closed = once(shooter.socket, "close");
  shooter.socket.send(JSON.stringify({ type: "talk", lineId: 0 }));

  const [code] = await closed;
  assert.equal(code, 1008);
});

test("the lobby treats receiver roles as optional and waits for connected roles to finish the intro", async (t) => {
  const { socketUrl } = await startProjectServer(t, {
    startInLobby: true,
    introLineDurationMs: 1,
  });
  const roles = ["monster", "recorder", "uncontrollable", "shooter", "talker"];
  const clients = [];
  for (const role of roles) clients.push(await connectRole(socketUrl, role));
  await new Promise((resolve) => setTimeout(resolve, 10));

  for (const receiver of clients.slice(1)) {
    const initialState = receiver.messages.find((message) => message.type === "game-state");
    assert.deepEqual(initialState, {
      type: "game-state",
      maxHealth: 1000,
      health: 1000,
      phase: "lobby",
    });
  }
  const currentLobbyState = clients[0].messages
    .filter((message) => message.type === "lobby-state")
    .at(-1);
  assert.equal(currentLobbyState.canStart, true);
  assert.deepEqual(new Set(currentLobbyState.connectedRoles), new Set(roles));
  assert.deepEqual(currentLobbyState.requiredRoles, ["monster"]);

  clients.forEach((client) => { client.messages.length = 0; });
  clients[0].socket.send(JSON.stringify({ type: "start-game" }));
  for (const client of clients) {
    assert.equal((await client.nextMessage()).phase, "intro");
    assert.deepEqual(await client.nextMessage(), {
      type: "intro-start",
      lineDurationMs: 1,
      lineCount: 3,
    });
  }

  for (const client of clients.slice(0, -1)) {
    client.socket.send(JSON.stringify({ type: "intro-finished" }));
  }
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(clients.every((client) => client.messages.length === 0));

  clients.at(-1).socket.send(JSON.stringify({ type: "intro-finished" }));
  for (const receiver of clients.slice(1)) {
    assert.deepEqual(await receiver.nextMessage(), {
      type: "game-state",
      maxHealth: 1000,
      health: 1000,
      phase: "playing",
    });
    assert.deepEqual(await receiver.nextMessage(), { type: "game-started" });
  }
  assert.deepEqual(await clients[0].nextMessage(), { type: "game-started" });
});

test("the Monster can start with only the required role connected", async (t) => {
  const { socketUrl } = await startProjectServer(t, { startInLobby: true });
  const monster = await connectRole(socketUrl, "monster");
  assert.deepEqual(await monster.nextMessage(), {
    type: "lobby-state",
    phase: "lobby",
    connectedRoles: ["monster"],
    requiredRoles: ["monster"],
    canStart: true,
  });

  monster.socket.send(JSON.stringify({ type: "start-game" }));
  assert.deepEqual(await monster.nextMessage(), {
    type: "lobby-state",
    phase: "intro",
    connectedRoles: ["monster"],
    requiredRoles: ["monster"],
    canStart: false,
  });
  assert.deepEqual(await monster.nextMessage(), {
    type: "intro-start",
    lineDurationMs: 2500,
    lineCount: 3,
  });

  monster.socket.send(JSON.stringify({ type: "intro-finished" }));
  assert.deepEqual(await monster.nextMessage(), { type: "game-started" });
  assert.deepEqual(await monster.nextMessage(), {
    type: "lobby-state",
    phase: "playing",
    connectedRoles: ["monster"],
    requiredRoles: ["monster"],
    canStart: false,
  });
});

test("a fresh lobby is available after every role disconnects", async (t) => {
  const { socketUrl } = await startProjectServer(t, {
    startInLobby: true,
    introLineDurationMs: 1,
  });
  const monster = await connectRole(socketUrl, "monster");
  await monster.nextMessage();

  monster.socket.send(JSON.stringify({ type: "start-game" }));
  assert.equal((await monster.nextMessage()).phase, "intro");
  await monster.nextMessage();
  monster.socket.send(JSON.stringify({ type: "intro-finished" }));
  await monster.nextMessage();
  assert.equal((await monster.nextMessage()).phase, "playing");

  const closed = once(monster.socket, "close");
  monster.socket.close();
  await closed;

  const recorder = await connectRole(socketUrl, "recorder");
  assert.deepEqual(await recorder.nextMessage(), {
    type: "game-state",
    maxHealth: 1000,
    health: 1000,
    phase: "lobby",
  });
  assert.deepEqual(await recorder.nextMessage(), {
    type: "lobby-state",
    phase: "lobby",
    connectedRoles: ["recorder"],
    requiredRoles: ["monster"],
    canStart: false,
  });

  const reconnectedMonster = await connectRole(socketUrl, "monster");
  assert.deepEqual(await reconnectedMonster.nextMessage(), {
    type: "lobby-state",
    phase: "lobby",
    connectedRoles: ["recorder", "monster"],
    requiredRoles: ["monster"],
    canStart: true,
  });
  assert.deepEqual(await recorder.nextMessage(), {
    type: "lobby-state",
    phase: "lobby",
    connectedRoles: ["recorder", "monster"],
    requiredRoles: ["monster"],
    canStart: true,
  });
});

test("receiver roles still cannot start the game by themselves", async (t) => {
  const { socketUrl } = await startProjectServer(t, { startInLobby: true });
  const recorder = await connectRole(socketUrl, "recorder");
  await recorder.nextMessage();
  await recorder.nextMessage();

  const closed = once(recorder.socket, "close");
  recorder.socket.send(JSON.stringify({ type: "start-game" }));
  const [code] = await closed;
  assert.equal(code, 1008);
});
