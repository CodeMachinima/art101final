import { playerRoles, talkerLines } from "./players.js";

const validRoles = new Set(["monster", ...Object.keys(playerRoles)]);
const requiredRoles = new Set(["monster"]);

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
  return isPose(pose)
    && typeof pose.moving === "boolean"
    && (pose.viewAspect === undefined
      || (Number.isFinite(pose.viewAspect) && pose.viewAspect > 0 && pose.viewAspect <= 10));
}

const shotDamage = { red: 10, blue: 25, green: 37, purple: 50 };
const gamePhases = new Set(["lobby", "intro", "playing", "monster-stopped", "monster-escaped"]);
const lobbyPhases = new Set(["lobby", "intro", "playing", "monster-stopped", "monster-escaped"]);
const roundOutcomes = new Set(["monster-stopped", "monster-escaped"]);
const punchEffects = {
  10: { blurMs: 0, shakeMs: 0, flashMs: 0, invertMs: 0 },
  20: { blurMs: 5000, shakeMs: 0, flashMs: 0, invertMs: 0 },
  30: { blurMs: 10000, shakeMs: 0, flashMs: 0, invertMs: 0 },
  40: { blurMs: 20000, shakeMs: 20000, flashMs: 0, invertMs: 0 },
  50: { blurMs: 30000, shakeMs: 30000, flashMs: 130, invertMs: 30000 },
};

function isGameState(message) {
  return Number.isInteger(message?.health)
    && Number.isInteger(message?.maxHealth)
    && message.health >= 0
    && message.health <= message.maxHealth
    && gamePhases.has(message.phase);
}

function isLobbyState(message) {
  if (!lobbyPhases.has(message?.phase)
    || !Array.isArray(message.connectedRoles)
    || !Array.isArray(message.requiredRoles)
    || typeof message.canStart !== "boolean") return false;

  const connectedRoles = new Set(message.connectedRoles);
  const expectedCanStart = message.phase === "lobby"
    && [...requiredRoles].every((role) => connectedRoles.has(role));
  return connectedRoles.size === message.connectedRoles.length
    && [...connectedRoles].every((role) => validRoles.has(role))
    && message.requiredRoles.length === requiredRoles.size
    && [...requiredRoles].every((role) => message.requiredRoles.includes(role))
    && message.canStart === expectedCanStart;
}

function isIntroStart(message) {
  return Number.isInteger(message?.lineDurationMs)
    && message.lineDurationMs > 0
    && message.lineDurationMs <= 10000
    && message.lineCount === 3;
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

function isPunchFired(message) {
  const expectedEffect = punchEffects[message?.damage];
  return message?.role === "uncontrollable"
    && Number.isInteger(message.heldMs)
    && message.heldMs >= 0
    && message.heldMs <= 60000
    && expectedEffect !== undefined
    && message.blurMs === expectedEffect.blurMs
    && message.shakeMs === expectedEffect.shakeMs
    && message.flashMs === expectedEffect.flashMs
    && message.invertMs === expectedEffect.invertMs
    && message.reloadTimeMs === 5000
    && Number.isFinite(message.position?.x)
    && Number.isFinite(message.position?.z);
}

function isTalkFired(message) {
  return Number.isInteger(message?.talkId)
    && Number.isInteger(message.lineId)
    && message.lineId >= 0
    && message.lineId < talkerLines.length
    && Number.isFinite(message.position?.x)
    && Number.isFinite(message.position?.z)
    && Number.isFinite(message.durationMs)
    && message.durationMs > 0
    && message.durationMs <= 5000
    && Number.isFinite(message.cooldownMs)
    && message.cooldownMs >= 0
    && message.cooldownMs <= 3000;
}

export function connectPoseSocket(role, {
  onMonsterPose,
  onPlayerPose,
  onGameState = () => {},
  onLobbyState = () => {},
  onIntroStart = () => {},
  onGameStarted = () => {},
  onGameReset = () => {},
  onStartRejected = () => {},
  onShotFired = () => {},
  onShotRejected = () => {},
  onPunchFired = () => {},
  onPunchResult = () => {},
  onTalkFired = () => {},
  onTalkRejected = () => {},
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

      if (message?.type === "role-taken") {
        if (message.role !== role) {
          console.warn("Ignoring malformed role-taken message from WebSocket server.");
          return;
        }
        stopped = true;
        onStatus("role-taken");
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

      if (message?.type === "lobby-state") {
        if (!isLobbyState(message)) {
          console.warn("Ignoring malformed lobby state from WebSocket server.");
          return;
        }
        onLobbyState(message);
        return;
      }

      if (message?.type === "intro-start") {
        if (!isIntroStart(message)) {
          console.warn("Ignoring malformed intro event from WebSocket server.");
          return;
        }
        onIntroStart(message);
        return;
      }

      if (message?.type === "game-started") {
        onGameStarted();
        return;
      }

      if (message?.type === "game-reset") {
        onGameReset();
        return;
      }

      if (message?.type === "start-rejected") {
        if (!["not-ready", "already-started"].includes(message.reason)) {
          console.warn("Ignoring malformed start rejection from WebSocket server.");
          return;
        }
        onStartRejected(message);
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

      if (message?.type === "punch-fired") {
        if (!isPunchFired(message)) {
          console.warn("Ignoring malformed punch event from WebSocket server.");
          return;
        }
        onPunchFired(message);
        return;
      }

      if (message?.type === "punch-result") {
        if (message.hit !== false
          || !["not-ready", "out-of-range", "reloading", "round-over"].includes(message.reason)
          || !Number.isFinite(message.retryAfterMs)
          || message.retryAfterMs < 0) {
          console.warn("Ignoring malformed punch result from WebSocket server.");
          return;
        }
        onPunchResult(message);
        return;
      }

      if (message?.type === "talk-fired") {
        if (!isTalkFired(message)) {
          console.warn("Ignoring malformed talk event from WebSocket server.");
          return;
        }
        onTalkFired(message);
        return;
      }

      if (message?.type === "talk-rejected") {
        if (!["cooldown", "not-ready", "round-over"].includes(message.reason)
          || !Number.isFinite(message.retryAfterMs)
          || message.retryAfterMs < 0) {
          console.warn("Ignoring malformed talk rejection from WebSocket server.");
          return;
        }
        onTalkRejected(message);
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

    socket.addEventListener("error", () => {
      if (!stopped) onStatus("error");
    });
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
    sendPunch(heldMs) {
      if (role !== "uncontrollable" || socket.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify({ type: "punch", heldMs }));
      return true;
    },
    sendTalk(lineId) {
      if (role !== "talker"
        || !Number.isInteger(lineId)
        || lineId < 0
        || lineId >= talkerLines.length
        || socket.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify({ type: "talk", lineId }));
      return true;
    },
    sendStartGame() {
      if (role !== "monster" || socket.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify({ type: "start-game" }));
      return true;
    },
    sendIntroFinished() {
      if (socket.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify({ type: "intro-finished" }));
      return true;
    },
    close() {
      stopped = true;
      window.clearTimeout(reconnectTimer);
      socket.close();
    },
  };
}
