function isPose(pose) {
  return Number.isFinite(pose?.position?.x)
    && Number.isFinite(pose?.position?.z)
    && Number.isFinite(pose?.yaw)
    && Number.isFinite(pose?.pitch);
}

function isPlayerPose(pose) {
  return typeof pose?.role === "string"
    && isPose(pose)
    && typeof pose.moving === "boolean"
    && typeof pose.recording === "boolean";
}

function isMonsterPose(pose) {
  return isPose(pose) && typeof pose.moving === "boolean";
}

const shotDamage = { red: 10, blue: 25, green: 37, purple: 50 };
const gamePhases = new Set(["playing", "monster-stopped", "monster-escaped"]);
const roundOutcomes = new Set(["monster-stopped", "monster-escaped"]);

function isGameState(message) {
  return Number.isInteger(message?.health)
    && Number.isInteger(message?.maxHealth)
    && message.health >= 0
    && message.health <= message.maxHealth
    && gamePhases.has(message.phase);
}

function isShotFired(message) {
  const isPoint = (point) => Number.isFinite(point?.x)
    && Number.isFinite(point?.y)
    && Number.isFinite(point?.z);
  return message?.role === "shooter"
    && Number.isInteger(message.shotId)
    && Object.hasOwn(shotDamage, message.color)
    && message.damage === shotDamage[message.color]
    && typeof message.hit === "boolean"
    && isPoint(message.origin)
    && isPoint(message.direction)
    && isPoint(message.impact)
    && Number.isFinite(message.reloadTimeMs);
}

export function connectPoseSocket(role, {
  onMonsterPose,
  onPlayerPose,
  onGameState = () => {},
  onShotFired = () => {},
  onShotRejected = () => {},
  onRoundOver = () => {},
  onStatus,
}) {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const url = `${protocol}//${window.location.host}/?role=${encodeURIComponent(role)}`;
  let socket;
  let reconnectDelay = 500;
  let reconnectTimer;
  let stopped = false;

  function connect() {
    onStatus("connecting");
    socket = new WebSocket(url);

    socket.addEventListener("open", () => {
      reconnectDelay = 500;
      onStatus("connected");
    });

    socket.addEventListener("message", (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch (error) {
        console.error("Unable to parse WebSocket message:", error);
        return;
      }

      if (message?.type === "monster-pose") {
        if (!isMonsterPose(message)) {
          console.warn("Ignoring malformed monster pose from WebSocket server.");
          return;
        }
        onMonsterPose(message);
        return;
      }

      if (message?.type === "player-pose") {
        if (!isPlayerPose(message)) {
          console.warn("Ignoring malformed player pose from WebSocket server.");
          return;
        }
        onPlayerPose(message);
        return;
      }

      if (message?.type === "game-state") {
        if (!isGameState(message)) {
          console.warn("Ignoring malformed game state from WebSocket server.");
          return;
        }
        onGameState(message);
        return;
      }

      if (message?.type === "shot-fired") {
        if (!isShotFired(message)) {
          console.warn("Ignoring malformed shot event from WebSocket server.");
          return;
        }
        onShotFired(message);
        return;
      }

      if (message?.type === "shot-rejected") {
        if (typeof message.reason !== "string" || !Number.isFinite(message.retryAfterMs)) {
          console.warn("Ignoring malformed shot rejection from WebSocket server.");
          return;
        }
        onShotRejected(message);
        return;
      }

      if (message?.type === "round-over") {
        if (!roundOutcomes.has(message.outcome)) {
          console.warn("Ignoring malformed round result from WebSocket server.");
          return;
        }
        onRoundOver(message);
      }
    });

    socket.addEventListener("error", () => onStatus("error"));
    socket.addEventListener("close", () => {
      if (stopped) return;
      onStatus("offline");
      reconnectTimer = window.setTimeout(connect, reconnectDelay);
      reconnectDelay = Math.min(reconnectDelay * 2, 5000);
    });
  }

  connect();

  return {
    sendMonsterPose(pose) {
      if (role !== "monster" || socket.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify({ type: "monster-pose", ...pose }));
      return true;
    },
    sendPlayerPose(pose) {
      if (role === "monster" || socket.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify({ type: "player-pose", ...pose, role }));
      return true;
    },
    sendShot() {
      if (role !== "shooter" || socket.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify({ type: "fire" }));
      return true;
    },
    close() {
      stopped = true;
      window.clearTimeout(reconnectTimer);
      socket.close();
    },
  };
}
