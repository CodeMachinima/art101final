import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import WebSocket from "ws";
import { createProjectServer } from "../server.js";

async function startProjectServer(t) {
  const project = createProjectServer();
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
  assert.deepEqual(await talker.nextMessage(), movedMonsterPose);
  assert.deepEqual(await talker.nextMessage(), playerPose);

  const stoppedRecordingPose = { ...playerPose, recording: false };
  recorder.socket.send(JSON.stringify(stoppedRecordingPose));
  assert.deepEqual(await monster.nextMessage(), stoppedRecordingPose);
  assert.deepEqual(await talker.nextMessage(), stoppedRecordingPose);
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
