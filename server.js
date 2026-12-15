import { createServer as createHttpServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";

const port = Number(process.env.PORT ?? 8080);
const roles = new Set(["monster", "recorder", "uncontrollable", "shooter", "talker"]);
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

export function createProjectServer() {
  let latestMonsterPose = null;
  const latestPlayerPoses = new Map();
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

  websocketServer.on("connection", (client, request) => {
    const role = new URL(request.url ?? "/", "http://localhost").searchParams.get("role");
    if (!roles.has(role)) {
      client.close(1008, "Unknown role");
      return;
    }

    client.role = role;
    client.on("error", (error) => console.error(`WebSocket client error (${role}):`, error));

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
