import { createServer as createHttpServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";
import { recorderGaze, talkerLines } from "./players.js";

const port = Number(process.env.PORT ?? 8080);
const roles = new Set(["monster", "recorder", "uncontrollable", "shooter", "talker"]);
const roleList = [...roles];
const requiredRoleList = ["monster"];
const receiverRoles = new Set(["recorder", "uncontrollable", "shooter", "talker"]);
const maxHealth = 1000;
const reloadTimeMs = 5000;
const maxShotRange = 160;
const punchRange = 1.8;
const talkDurationMs = 5000;
const talkCooldownMs = 3000;
const talkBubbleHeight = 2.8;
const cameraVerticalFov = 74 * Math.PI / 180;
const assets = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/hallway.html", ["hallway.html", "text/html; charset=utf-8"]],
  ["/receiver.html", ["receiver.html", "text/html; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/receiver.js", ["receiver.js", "text/javascript; charset=utf-8"]],
  ["/network.js", ["network.js", "text/javascript; charset=utf-8"]],
  ["/players.js", ["players.js", "text/javascript; charset=utf-8"]],
]);

function hasValidPose(message) {
  const position = message?.position;
  return Number.isFinite(position?.x)
    && position.x >= -4.85
    && position.x <= 4.85
    && Number.isFinite(position?.z)
    && position.z >= -130.5
    && position.z <= 13.2
    && Number.isFinite(message.yaw)
    && Number.isFinite(message.pitch)
    && message.pitch >= -1.08
    && message.pitch <= 1.08;
}

function isMonsterPose(message) {
  return message?.type === "monster-pose"
    && hasValidPose(message)
    && typeof message.moving === "boolean"
    && (message.viewAspect === undefined
      || (Number.isFinite(message.viewAspect) && message.viewAspect > 0 && message.viewAspect <= 10));
}

function isPlayerPose(message) {
  return message?.type === "player-pose"
    && hasValidPose(message)
    && typeof message.moving === "boolean"
    && typeof message.recording === "boolean";
}

function getShotType(randomValue) {
  if (randomValue < 0.6) return { color: "red", damage: 10 };
  if (randomValue < 0.85) return { color: "blue", damage: 25 };
  if (randomValue < 0.95) return { color: "purple", damage: 50 };
  return { color: "green", damage: 37 };
}

function getPunchType(heldMs) {
  if (heldMs >= 60000) {
    return { damage: 50, blurMs: 30000, shakeMs: 30000, flashMs: 130, invertMs: 30000 };
  }
  if (heldMs >= 40000) return { damage: 40, blurMs: 20000, shakeMs: 20000, flashMs: 0, invertMs: 0 };
  if (heldMs >= 25000) return { damage: 30, blurMs: 10000, shakeMs: 0, flashMs: 0, invertMs: 0 };
  if (heldMs >= 10000) return { damage: 20, blurMs: 5000, shakeMs: 0, flashMs: 0, invertMs: 0 };
  return { damage: 10, blurMs: 0, shakeMs: 0, flashMs: 0, invertMs: 0 };
}

function getShotImpact(shooterPose, monsterPose) {
  const cosPitch = Math.cos(shooterPose.pitch);
  const origin = { x: shooterPose.position.x, y: 1.68, z: shooterPose.position.z };
  const direction = {
    x: -Math.sin(shooterPose.yaw) * cosPitch,
    y: Math.sin(shooterPose.pitch),
    z: -Math.cos(shooterPose.yaw) * cosPitch,
  };
  const hitSpheres = [
    { x: monsterPose.position.x, y: 1.55, z: monsterPose.position.z, radius: 0.95 },
    { x: monsterPose.position.x, y: 3.05, z: monsterPose.position.z, radius: 0.8 },
  ];
  let distance = Number.POSITIVE_INFINITY;

  for (const sphere of hitSpheres) {
    const offsetX = origin.x - sphere.x;
    const offsetY = origin.y - sphere.y;
    const offsetZ = origin.z - sphere.z;
    const projection = offsetX * direction.x + offsetY * direction.y + offsetZ * direction.z;
    const discriminant = projection ** 2
      - (offsetX ** 2 + offsetY ** 2 + offsetZ ** 2 - sphere.radius ** 2);
    if (discriminant < 0) continue;

    const nearDistance = -projection - Math.sqrt(discriminant);
    const farDistance = -projection + Math.sqrt(discriminant);
    const sphereDistance = nearDistance >= 0 ? nearDistance : farDistance;
    if (sphereDistance >= 0 && sphereDistance < distance) distance = sphereDistance;
  }

  const hit = distance <= maxShotRange;
  const impactDistance = hit ? distance : Math.min(18, maxShotRange);
  return {
    origin,
    direction,
    hit,
    impact: {
      x: origin.x + direction.x * impactDistance,
      y: origin.y + direction.y * impactDistance,
      z: origin.z + direction.z * impactDistance,
    },
  };
}

export function createProjectServer({
  random = Math.random,
  now = Date.now,
  startInLobby = true,
  introLineDurationMs = 2500,
} = {}) {
  if (typeof startInLobby !== "boolean") {
    throw new TypeError("startInLobby must be a boolean.");
  }
  if (!Number.isInteger(introLineDurationMs) || introLineDurationMs < 1 || introLineDurationMs > 10000) {
    throw new RangeError("introLineDurationMs must be an integer between 1 and 10000.");
  }

  let latestMonsterPose = null;
  let latestMonsterPoseAt = null;
  const latestPlayerPoses = new Map();
  let latestRecorderPoseAt = null;
  let recorderStareStartedAt = null;
  let nextRecorderDamageAt = null;
  const lastShotAtByRole = new Map();
  const lastPunchAtByRole = new Map();
  const introFinishedRoles = new Set();
  let health = maxHealth;
  let phase = startInLobby ? "lobby" : "playing";
  let nextShotId = 1;
  let nextTalkAt = 0;
  let nextTalkId = 1;
  let activeTalk = null;
  const httpServer = createHttpServer(async (request, response) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { Allow: "GET, HEAD" });
      response.end("Method Not Allowed");
      return;
    }

    const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
    const asset = assets.get(pathname);
    if (!asset) {
      response.writeHead(404);
      response.end("Not Found");
      return;
    }

    try {
      const contents = await readFile(new URL(asset[0], import.meta.url));
      response.writeHead(200, {
        "Cache-Control": "no-store",
        "Content-Type": asset[1],
        "X-Content-Type-Options": "nosniff",
      });
      response.end(request.method === "HEAD" ? undefined : contents);
    } catch (error) {
      console.error(`Unable to serve ${pathname}:`, error);
      response.writeHead(500);
      response.end("Internal Server Error");
    }
  });

  const websocketServer = new WebSocketServer({
    server: httpServer,
    maxPayload: 1024,
    perMessageDeflate: false,
  });

  function sendToReceivers(message) {
    const serialized = JSON.stringify(message);
    for (const receiver of websocketServer.clients) {
      if (receiverRoles.has(receiver.role) && receiver.readyState === WebSocket.OPEN) {
        receiver.send(serialized);
      }
    }
  }

  function sendToAll(message) {
    const serialized = JSON.stringify(message);
    for (const client of websocketServer.clients) {
      if (client.readyState === WebSocket.OPEN) client.send(serialized);
    }
  }

  function getConnectedRoles() {
    return new Set(
      [...websocketServer.clients]
        .filter((client) => client.readyState === WebSocket.OPEN)
        .map((client) => client.role),
    );
  }

  function hasRequiredRolesConnected() {
    const connectedRoles = getConnectedRoles();
    return requiredRoleList.every((role) => connectedRoles.has(role));
  }

  function sendLobbyState() {
    if (!startInLobby) return;
    const connectedRoles = [...getConnectedRoles()];
    sendToAll({
      type: "lobby-state",
      phase,
      connectedRoles,
      requiredRoles: requiredRoleList,
      canStart: phase === "lobby" && requiredRoleList.every((role) => connectedRoles.includes(role)),
    });
  }

  function rejectStart(client, reason) {
    client.send(JSON.stringify({ type: "start-rejected", reason }));
  }

  function handleStartGame(client) {
    if (phase !== "lobby") {
      rejectStart(client, "already-started");
      return;
    }
    if (!hasRequiredRolesConnected()) {
      sendLobbyState();
      rejectStart(client, "not-ready");
      return;
    }

    phase = "intro";
    introFinishedRoles.clear();
    sendLobbyState();
    sendToAll({ type: "intro-start", lineDurationMs: introLineDurationMs, lineCount: 3 });
  }

  function handleIntroFinished(client) {
    if (phase !== "intro") return;
    introFinishedRoles.add(client.role);
    const connectedRoles = getConnectedRoles();
    const allReady = requiredRoleList.every((role) => connectedRoles.has(role))
      && [...connectedRoles].every((role) => introFinishedRoles.has(role));
    if (!allReady) return;

    phase = "playing";
    sendToReceivers(getGameState());
    sendToAll({ type: "game-started" });
    sendLobbyState();
  }

  function sendIntroStart(client) {
    client.send(JSON.stringify({
      type: "intro-start",
      lineDurationMs: introLineDurationMs,
      lineCount: 3,
    }));
  }

  function getGameState() {
    return { type: "game-state", maxHealth, health, phase };
  }

  function endGame(nextPhase) {
    if (phase !== "playing") return;
    phase = nextPhase;
    sendToReceivers(getGameState());
    sendToAll({ type: "round-over", outcome: phase });
    sendLobbyState();
  }

  function resetGame() {
    latestMonsterPose = null;
    latestMonsterPoseAt = null;
    latestPlayerPoses.clear();
    latestRecorderPoseAt = null;
    resetRecorderStare();
    lastShotAtByRole.clear();
    lastPunchAtByRole.clear();
    introFinishedRoles.clear();
    health = maxHealth;
    phase = "lobby";
    nextShotId = 1;
    nextTalkAt = 0;
    nextTalkId = 1;
    activeTalk = null;
  }

  function handleShot(client) {
    const currentTime = now();
    const lastShotAt = lastShotAtByRole.get(client.role);
    const retryAfterMs = lastShotAt === undefined ? 0 : reloadTimeMs - (currentTime - lastShotAt);
    if (retryAfterMs > 0) {
      client.send(JSON.stringify({ type: "shot-rejected", reason: "reloading", retryAfterMs }));
      return;
    }
    if (phase !== "playing") {
      client.send(JSON.stringify({ type: "shot-rejected", reason: "round-over", retryAfterMs: 0 }));
      return;
    }

    const shooterPose = latestPlayerPoses.get("shooter");
    if (!shooterPose) {
      client.send(JSON.stringify({ type: "shot-rejected", reason: "not-ready", retryAfterMs: 0 }));
      return;
    }

    lastShotAtByRole.set(client.role, currentTime);
    const shotType = getShotType(random());
    const shotImpact = latestMonsterPose
      ? getShotImpact(shooterPose, latestMonsterPose)
      : getShotImpact(shooterPose, { position: { x: 10000, z: 10000 } });
    if (shotImpact.hit) health = Math.max(0, health - shotType.damage);

    sendToAll({
      type: "shot-fired",
      shotId: nextShotId,
      role: "shooter",
      color: shotType.color,
      damage: shotType.damage,
      hit: shotImpact.hit,
      origin: shotImpact.origin,
      direction: shotImpact.direction,
      impact: shotImpact.impact,
      reloadTimeMs,
    });
    nextShotId += 1;

    if (shotImpact.hit) {
      if (health === 0) {
        endGame("monster-stopped");
      } else {
        sendToReceivers(getGameState());
      }
    }
  }

  function handlePunch(client, message) {
    if (!Number.isFinite(message.heldMs) || message.heldMs < 0 || message.heldMs > 60000) {
      console.warn("Rejected invalid fighter punch charge.");
      client.close(1008, "Invalid punch charge");
      return;
    }

    if (phase !== "playing") {
      client.send(JSON.stringify({ type: "punch-result", hit: false, reason: "round-over", retryAfterMs: 0 }));
      return;
    }

    const currentTime = now();
    const lastPunchAt = lastPunchAtByRole.get(client.role);
    const retryAfterMs = lastPunchAt === undefined ? 0 : reloadTimeMs - (currentTime - lastPunchAt);
    if (retryAfterMs > 0) {
      client.send(JSON.stringify({ type: "punch-result", hit: false, reason: "reloading", retryAfterMs }));
      return;
    }

    const fighterPose = latestPlayerPoses.get("uncontrollable");
    if (!fighterPose || !latestMonsterPose) {
      client.send(JSON.stringify({ type: "punch-result", hit: false, reason: "not-ready", retryAfterMs: 0 }));
      return;
    }

    lastPunchAtByRole.set(client.role, currentTime);
    const distance = Math.hypot(
      fighterPose.position.x - latestMonsterPose.position.x,
      fighterPose.position.z - latestMonsterPose.position.z,
    );
    if (distance > punchRange) {
      client.send(JSON.stringify({
        type: "punch-result",
        hit: false,
        reason: "out-of-range",
        retryAfterMs: reloadTimeMs,
      }));
      return;
    }

    const punchType = getPunchType(message.heldMs);
    health = Math.max(0, health - punchType.damage);
    sendToAll({
      type: "punch-fired",
      role: "uncontrollable",
      heldMs: Math.round(message.heldMs),
      reloadTimeMs,
      damage: punchType.damage,
      blurMs: punchType.blurMs,
      shakeMs: punchType.shakeMs,
      flashMs: punchType.flashMs,
      invertMs: punchType.invertMs,
      position: { x: latestMonsterPose.position.x, z: latestMonsterPose.position.z },
    });

    if (health === 0) {
      endGame("monster-stopped");
    } else {
      sendToReceivers(getGameState());
    }
  }

  function isPointOnMonsterScreen(monsterPose, target) {
    const direction = {
      x: target.x - monsterPose.position.x,
      y: target.y - 1.68,
      z: target.z - monsterPose.position.z,
    };
    const cosPitch = Math.cos(monsterPose.pitch);
    const forward = {
      x: -Math.sin(monsterPose.yaw) * cosPitch,
      y: Math.sin(monsterPose.pitch),
      z: -Math.cos(monsterPose.yaw) * cosPitch,
    };
    const right = { x: Math.cos(monsterPose.yaw), y: 0, z: -Math.sin(monsterPose.yaw) };
    const up = {
      x: Math.sin(monsterPose.yaw) * Math.sin(monsterPose.pitch),
      y: cosPitch,
      z: Math.cos(monsterPose.yaw) * Math.sin(monsterPose.pitch),
    };
    const depth = direction.x * forward.x + direction.y * forward.y + direction.z * forward.z;
    if (depth <= 0) return false;

    const halfHeight = depth * Math.tan(cameraVerticalFov / 2);
    const halfWidth = halfHeight * (monsterPose.viewAspect ?? 1);
    const horizontalOffset = direction.x * right.x + direction.y * right.y + direction.z * right.z;
    const verticalOffset = direction.x * up.x + direction.y * up.y + direction.z * up.z;
    return Math.abs(horizontalOffset) <= halfWidth && Math.abs(verticalOffset) <= halfHeight;
  }

  function isTalkBubbleVisible(monsterPose, speakerPose) {
    return isPointOnMonsterScreen(monsterPose, {
      x: speakerPose.position.x,
      y: talkBubbleHeight,
      z: speakerPose.position.z,
    });
  }

  function isLookingAtRecordingPhone(monsterPose, recorderPose) {
    const recorderSin = Math.sin(recorderPose.yaw);
    const recorderCos = Math.cos(recorderPose.yaw);
    const direction = {
      x: recorderPose.position.x + 0.34 * recorderCos - 0.27 * recorderSin - monsterPose.position.x,
      y: 1.28 - 1.68,
      z: recorderPose.position.z - 0.34 * recorderSin - 0.27 * recorderCos - monsterPose.position.z,
    };
    return isPointOnMonsterScreen(monsterPose, {
      x: monsterPose.position.x + direction.x,
      y: 1.68 + direction.y,
      z: monsterPose.position.z + direction.z,
    });
  }

  function resetRecorderStare() {
    recorderStareStartedAt = null;
    nextRecorderDamageAt = null;
  }

  function checkRecorderStare() {
    const currentTime = now();
    const recorderPose = latestPlayerPoses.get("recorder");
    if (phase !== "playing"
      || !latestMonsterPose
      || !recorderPose?.recording
      || latestMonsterPoseAt === null
      || latestRecorderPoseAt === null
      || currentTime - latestMonsterPoseAt > recorderGaze.maxPoseAgeMs
      || currentTime - latestRecorderPoseAt > recorderGaze.maxPoseAgeMs
      || !isLookingAtRecordingPhone(latestMonsterPose, recorderPose)) {
      resetRecorderStare();
      return;
    }

    if (recorderStareStartedAt === null) {
      recorderStareStartedAt = currentTime;
      nextRecorderDamageAt = currentTime + recorderGaze.durationMs;
      return;
    }
    if (currentTime < nextRecorderDamageAt) return;

    const damageTicks = Math.floor(
      (currentTime - nextRecorderDamageAt) / recorderGaze.damageIntervalMs,
    ) + 1;
    health = Math.max(0, health - damageTicks * recorderGaze.damagePerInterval);
    nextRecorderDamageAt += damageTicks * recorderGaze.damageIntervalMs;
    if (health === 0) {
      endGame("monster-stopped");
    } else {
      sendToReceivers(getGameState());
    }
  }

  function rejectTalk(client, reason, retryAfterMs = 0) {
    client.send(JSON.stringify({ type: "talk-rejected", reason, retryAfterMs }));
  }

  function handleTalk(client, message) {
    if (!Number.isInteger(message.lineId) || message.lineId < 0 || message.lineId >= talkerLines.length) {
      console.warn("Rejected invalid talk line.");
      client.close(1008, "Invalid talk line");
      return;
    }

    if (phase !== "playing") {
      rejectTalk(client, "round-over");
      return;
    }

    const currentTime = now();
    if (currentTime < nextTalkAt) {
      rejectTalk(client, "cooldown", nextTalkAt - currentTime);
      return;
    }

    const speakerPose = latestPlayerPoses.get("talker");
    if (!speakerPose) {
      rejectTalk(client, "not-ready");
      return;
    }

    activeTalk = {
      talkId: nextTalkId,
      lineId: message.lineId,
      endsAt: currentTime + talkDurationMs,
      speakerPose,
    };
    nextTalkAt = activeTalk.endsAt + talkCooldownMs;
    sendToAll({
      type: "talk-fired",
      talkId: activeTalk.talkId,
      lineId: activeTalk.lineId,
      position: { x: speakerPose.position.x, z: speakerPose.position.z },
      durationMs: talkDurationMs,
      cooldownMs: talkCooldownMs,
    });
    nextTalkId += 1;
    if (latestMonsterPose && isTalkBubbleVisible(latestMonsterPose, speakerPose)) {
      health = Math.max(0, health - 10);
      if (health === 0) {
        endGame("monster-stopped");
      } else {
        sendToReceivers(getGameState());
      }
    }
  }

  function createActiveTalkMessage() {
    if (!activeTalk || activeTalk.endsAt <= now()) return null;
    const speakerPose = latestPlayerPoses.get("talker") ?? activeTalk.speakerPose;
    return {
      type: "talk-fired",
      talkId: activeTalk.talkId,
      lineId: activeTalk.lineId,
      position: { x: speakerPose.position.x, z: speakerPose.position.z },
      durationMs: activeTalk.endsAt - now(),
      cooldownMs: Math.max(0, nextTalkAt - activeTalk.endsAt),
    };
  }

  websocketServer.on("connection", (client, request) => {
    const role = new URL(request.url ?? "/", "http://localhost").searchParams.get("role");
    if (!roles.has(role)) {
      client.close(1008, "Unknown role");
      return;
    }

    client.on("error", (error) => console.error(`WebSocket client error (${role}):`, error));
    const roleAlreadyConnected = [...websocketServer.clients].some((connectedClient) => (
      connectedClient !== client
      && connectedClient.role === role
      && connectedClient.readyState === WebSocket.OPEN
    ));
    if (roleAlreadyConnected) {
      client.send(JSON.stringify({ type: "role-taken", role }));
      client.close(1008, "Role already taken");
      return;
    }

    client.role = role;
    client.on("close", () => {
      if (!startInLobby) return;
      if (getConnectedRoles().size === 0) {
        resetGame();
      } else if (phase === "intro" && role === "monster" && !getConnectedRoles().has(role)) {
        phase = "lobby";
        introFinishedRoles.clear();
        sendToAll({ type: "game-reset" });
      }
      sendLobbyState();
    });

    if (startInLobby && phase === "intro") introFinishedRoles.delete(role);

    if (receiverRoles.has(role)) client.send(JSON.stringify(getGameState()));
    if (latestMonsterPose) {
      client.send(JSON.stringify(latestMonsterPose));
    }
    for (const pose of latestPlayerPoses.values()) {
      if (role === "monster" || pose.role !== role) {
        client.send(JSON.stringify(pose));
      }
    }
    if (startInLobby) {
      sendLobbyState();
      if (phase === "intro") sendIntroStart(client);
    }
    const activeTalkMessage = createActiveTalkMessage();
    if (activeTalkMessage) client.send(JSON.stringify(activeTalkMessage));
    client.on("message", (rawMessage) => {
      let message;
      try {
        message = JSON.parse(rawMessage.toString());
      } catch (error) {
        console.warn("Rejected malformed WebSocket JSON:", error);
        client.close(1007, "Invalid JSON");
        return;
      }

      if (message?.type === "start-game") {
        if (role !== "monster") {
          console.warn(`Rejected start request from ${role}.`);
          client.close(1008, "Only the monster can start the game");
          return;
        }
        handleStartGame(client);
        return;
      }

      if (message?.type === "intro-finished") {
        handleIntroFinished(client);
        return;
      }

      if (message?.type === "fire") {
        if (role !== "shooter") {
          console.warn(`Rejected shot request from ${role}.`);
          client.close(1008, "Only the shooter can fire");
          return;
        }
        handleShot(client);
        return;
      }

      if (message?.type === "punch") {
        if (role !== "uncontrollable") {
          console.warn(`Rejected punch request from ${role}.`);
          client.close(1008, "Only the fighter can punch");
          return;
        }
        handlePunch(client, message);
        return;
      }

      if (message?.type === "talk") {
        if (role !== "talker") {
          console.warn(`Rejected talk request from ${role}.`);
          client.close(1008, "Only the talker can speak");
          return;
        }
        handleTalk(client, message);
        return;
      }

      if (role === "monster") {
        if (!isMonsterPose(message)) {
          console.warn("Rejected invalid monster pose.");
          client.close(1008, "Invalid monster pose");
          return;
        }

        latestMonsterPose = {
          type: "monster-pose",
          position: { x: message.position.x, z: message.position.z },
          yaw: message.yaw,
          pitch: message.pitch,
          moving: message.moving,
          ...(message.viewAspect === undefined ? {} : { viewAspect: message.viewAspect }),
        };
        latestMonsterPoseAt = now();
        const serializedPose = JSON.stringify(latestMonsterPose);

        for (const receiver of websocketServer.clients) {
          if (receiver.role !== "monster" && receiver.readyState === WebSocket.OPEN) {
            receiver.send(serializedPose);
          }
        }
        if (phase === "playing" && message.position.z <= -130.5) {
          endGame("monster-escaped");
        }
        checkRecorderStare();
        return;
      }

      if (!isPlayerPose(message)
        || message.role !== role
        || (role !== "recorder" && message.recording)) {
        console.warn(`Rejected invalid player pose from ${role}.`);
        client.close(1008, "Invalid player pose");
        return;
      }

      const playerPose = {
        type: "player-pose",
        role,
        position: { x: message.position.x, z: message.position.z },
        yaw: message.yaw,
        pitch: message.pitch,
        moving: message.moving,
        recording: message.recording,
      };
      latestPlayerPoses.set(role, playerPose);
      if (role === "recorder") latestRecorderPoseAt = now();
      const serializedPose = JSON.stringify(playerPose);

      for (const receiver of websocketServer.clients) {
        if (receiver !== client && receiver.readyState === WebSocket.OPEN) {
          receiver.send(serializedPose);
        }
      }
      if (role === "recorder") checkRecorderStare();
    });
  });

  return { httpServer, websocketServer };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new RangeError(`PORT must be an integer between 1 and 65535; received ${process.env.PORT}.`);
  }

  const { httpServer } = createProjectServer();
  httpServer.on("error", (error) => {
    console.error("HTTP/WebSocket server error:", error);
    process.exitCode = 1;
  });
  httpServer.listen(port, "0.0.0.0", () => {
    console.log(`Role scenes and WebSocket relay available at http://localhost:${port}`);
  });
}
