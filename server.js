import { createServer as createHttpServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";

const port = Number(process.env.PORT ?? 8080);
const roles = new Set(["monster", "recorder", "uncontrollable", "shooter", "talker"]);
const receiverRoles = new Set(["recorder", "uncontrollable", "shooter", "talker"]);
const maxHealth = 1000;
const reloadTimeMs = 5000;
const maxShotRange = 160;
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
    && typeof message.moving === "boolean";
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

export function createProjectServer({ random = Math.random, now = Date.now } = {}) {
  let latestMonsterPose = null;
  const latestPlayerPoses = new Map();
  const lastShotAtByRole = new Map();
  let health = maxHealth;
  let phase = "playing";
  let nextShotId = 1;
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

  function getGameState() {
    return { type: "game-state", maxHealth, health, phase };
  }

  function endGame(nextPhase) {
    if (phase !== "playing") return;
    phase = nextPhase;
    sendToReceivers(getGameState());
    sendToAll({ type: "round-over", outcome: phase });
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

  websocketServer.on("connection", (client, request) => {
    const role = new URL(request.url ?? "/", "http://localhost").searchParams.get("role");
    if (!roles.has(role)) {
      client.close(1008, "Unknown role");
      return;
    }

    client.role = role;
    client.on("error", (error) => console.error(`WebSocket client error (${role}):`, error));

    if (receiverRoles.has(role)) client.send(JSON.stringify(getGameState()));
    if (latestMonsterPose) {
      client.send(JSON.stringify(latestMonsterPose));
    }
    for (const pose of latestPlayerPoses.values()) {
      if (role === "monster" || pose.role !== role) {
        client.send(JSON.stringify(pose));
      }
    }
    client.on("message", (rawMessage) => {
      let message;
      try {
        message = JSON.parse(rawMessage.toString());
      } catch (error) {
        console.warn("Rejected malformed WebSocket JSON:", error);
        client.close(1007, "Invalid JSON");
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
        };
        const serializedPose = JSON.stringify(latestMonsterPose);

        for (const receiver of websocketServer.clients) {
          if (receiver.role !== "monster" && receiver.readyState === WebSocket.OPEN) {
            receiver.send(serializedPose);
          }
        }
        if (phase === "playing" && message.position.z <= -130.5) {
          endGame("monster-escaped");
        }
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
      const serializedPose = JSON.stringify(playerPose);

      for (const receiver of websocketServer.clients) {
        if (receiver !== client && receiver.readyState === WebSocket.OPEN) {
          receiver.send(serializedPose);
        }
      }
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
