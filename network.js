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

export function connectPoseSocket(role, { onMonsterPose, onPlayerPose, onStatus }) {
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
    close() {
      stopped = true;
      window.clearTimeout(reconnectTimer);
      socket.close();
    },
  };
}
