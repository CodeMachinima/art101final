import * as THREE from "https://esm.sh/three@0.170.0";
import { connectPoseSocket } from "./network.js";
import {
  introSequences,
  endingSequences,
  movementSpeeds,
  playerRoles,
  recorderGaze,
  talkerLines,
} from "./players.js";

const mount = document.querySelector("#scene");
const connectionStatus = document.querySelector("#connection-status");
const roundOutcome = document.querySelector("#round-outcome");
const impactFlash = document.querySelector("#impact-flash");
const speechBubble = document.querySelector("#speech-bubble");
const readyScreen = document.querySelector("#ready-screen");
const lobbyMessage = document.querySelector("#lobby-message");
const roleReadiness = document.querySelector("#role-readiness");
const startGameButton = document.querySelector("#start-game");
const introScreen = document.querySelector("#intro-screen");
const introLine = document.querySelector("#intro-line");
const endingScreen = document.querySelector("#ending-screen");
const endingLine = document.querySelector("#ending-line");

const scene = new THREE.Scene();
const spitballTubeY = 1.86;
scene.background = new THREE.Color(0xbcbcbc);
scene.fog = new THREE.FogExp2(0xd0d0d0, 0.004);

const camera = new THREE.PerspectiveCamera(74, 1, 0.1, 180);
camera.position.set(0, 1.68, 6);
camera.rotation.order = "YXZ";

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.3;
mount.prepend(renderer.domElement);

const materials = {
  floor: new THREE.MeshStandardMaterial({ color: 0xb8b8b8, roughness: 0.88 }),
  wall: new THREE.MeshStandardMaterial({ color: 0xd0d0d0, roughness: 0.92 }),
  ceiling: new THREE.MeshStandardMaterial({ color: 0xa8a8a8, roughness: 0.95 }),
  trim: new THREE.MeshStandardMaterial({ color: 0xe0e0e0, roughness: 0.65, metalness: 0.08 }),
  locker: new THREE.MeshStandardMaterial({ color: 0x929292, roughness: 0.68, metalness: 0.18 }),
  lockerFace: new THREE.MeshStandardMaterial({ color: 0xb5b5b5, roughness: 0.62, metalness: 0.12 }),
  lockerDark: new THREE.MeshStandardMaterial({ color: 0x696969, roughness: 0.58, metalness: 0.1 }),
  door: new THREE.MeshStandardMaterial({ color: 0x9b9b9b, roughness: 0.8 }),
  doorInset: new THREE.MeshStandardMaterial({ color: 0xbcbcbc, roughness: 0.75 }),
  entranceDoor: new THREE.MeshStandardMaterial({ color: 0x3c3c3c, roughness: 0.82 }),
  entranceGlass: new THREE.MeshStandardMaterial({ color: 0xb0b0b0, emissive: 0x222222, roughness: 0.35 }),
  light: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1.1 }),
  exit: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  dark: new THREE.MeshStandardMaterial({ color: 0x777777, roughness: 0.8 }),
};

const hemiLight = new THREE.HemisphereLight(0xffffff, 0x707070, 2.1);
scene.add(hemiLight);

const entranceLight = new THREE.PointLight(0xffffff, 70, 32, 1.5);
entranceLight.position.set(0, 4, 9);
scene.add(entranceLight);

const exitLight = new THREE.PointLight(0xffffff, 180, 52, 1.35);
exitLight.position.set(0, 3.2, -126);
scene.add(exitLight);

function addBox(width, height, depth, material, x, y, z, castShadow = false) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

function addHallway() {
  addBox(12, 0.25, 154, materials.floor, 0, -0.14, -58, false);
  addBox(12, 0.3, 154, materials.ceiling, 0, 5.55, -58);
  addBox(0.35, 5.7, 154, materials.wall, -5.95, 2.7, -58);
  addBox(0.35, 5.7, 154, materials.wall, 5.95, 2.7, -58);
  addBox(12, 5.7, 0.4, materials.wall, 0, 2.7, -133);
  addBox(12, 5.7, 0.4, materials.wall, 0, 2.7, 17);

  for (let z = 10; z > -128; z -= 24) {
    addBox(1.7, 0.08, 0.65, materials.dark, 0, 5.34, z);
    addBox(1.48, 0.035, 0.46, materials.light, 0, 5.27, z);
    const ceilingGlow = new THREE.PointLight(0xffffff, 4, 9, 2);
    ceilingGlow.position.set(0, 4.9, z);
    scene.add(ceilingGlow);
  }
}

function addLockerBank(side, z) {
  const centerX = side * 5.63;
  addBox(0.7, 2.55, 4.05, materials.locker, centerX, 1.42, z);

  for (let i = 0; i < 3; i += 1) {
    const lockerZ = z - 1.25 + i * 1.25;
    addBox(0.055, 2.37, 1.18, materials.lockerFace, side * 5.255, 1.43, lockerZ);
    addBox(0.03, 0.18, 0.035, materials.lockerDark, side * 5.21, 1.43, lockerZ + 0.38);
  }
}

function addClassroomDoor(side, z) {
  const frameX = side * 5.57;
  addBox(0.32, 3.5, 2.05, materials.trim, frameX, 1.77, z);
  addBox(0.2, 3.27, 1.78, materials.door, side * 5.38, 1.65, z);
  const faceX = side * 5.268;
  addBox(0.035, 2.45, 1.38, materials.doorInset, faceX, 1.75, z);
  addBox(0.04, 0.12, 0.04, materials.lockerDark, faceX - side * 0.045, 1.04, z - side * 0.58);
}

function addHallDetails() {
  let index = 0;
  for (let z = -6; z > -127; z -= 4.05) {
    if (index % 4 === 3) {
      const side = Math.floor(index / 4) % 2 === 0 ? -1 : 1;
      addClassroomDoor(side, z);
      addLockerBank(-side, z);
    } else {
      addLockerBank(-1, z);
      addLockerBank(1, z);
    }
    index += 1;
  }
}

function addEntranceDoors(z) {
  addBox(5.7, 4.45, 0.3, materials.trim, 0, 2.18, z);
  addBox(5.3, 4.1, 0.08, materials.dark, 0, 2.03, z - 0.18);

  const doorZ = z - 0.24;
  for (const side of [-1, 1]) {
    addBox(2.58, 4.02, 0.12, materials.entranceDoor, side * 1.3, 2.01, doorZ);
    addBox(0.18, 1.35, 0.035, materials.entranceGlass, side * 0.68, 2.86, z - 0.315);
  }

  addBox(0.035, 3.94, 0.045, materials.trim, 0, 2, z - 0.32);
  addBox(1.75, 0.08, 0.07, materials.trim, 1.35, 1.58, z - 0.34);
  addBox(0.06, 0.24, 0.06, materials.trim, 0.6, 1.58, z - 0.34);
  addBox(0.06, 0.24, 0.06, materials.trim, 2.1, 1.58, z - 0.34);

  for (const side of [-1, 1]) {
    for (const y of [0.55, 3.45]) {
      addBox(0.06, 0.22, 0.06, materials.trim, side * 2.52, y, z - 0.32);
    }
  }
}

function addExitLight() {
  addBox(5.5, 4.45, 0.3, materials.trim, 0, 2.34, -132.5);
  addBox(4.95, 3.95, 0.24, materials.dark, 0, 2.32, -132.25);
  addBox(4.58, 3.65, 0.12, materials.exit, 0, 2.33, -132.15);
  addBox(5.4, 0.16, 0.7, materials.light, 0, 4.75, -131.8);
}

function addPlaceholderPerson(x, z, color, isRecorder, isShooter, isFighter) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  scene.add(group);
  const limbs = { arms: [], legs: [] };

  const uniform = new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
  const pants = new THREE.MeshStandardMaterial({ color: 0x292f35, roughness: 0.9 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xb98768, roughness: 0.88 });
  const hair = new THREE.MeshStandardMaterial({ color: 0x312820, roughness: 1 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.29, 0.62, 4, 8), uniform);
  body.position.y = 1.23;
  body.castShadow = true;
  group.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), skin);
  head.position.y = 1.99;
  head.castShadow = true;
  group.add(head);

  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.205, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.48), hair);
  hairCap.position.y = 2.04;
  group.add(hairCap);

  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.46, 3, 6), uniform);
    arm.position.set(side * 0.38, 1.2, 0);
    arm.rotation.z = side * -0.08;
    arm.castShadow = true;
    group.add(arm);
    if (isFighter) {
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), skin);
      hand.position.y = -0.35;
      arm.add(hand);
    }
    limbs.arms.push(arm);

    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.56, 3, 6), pants);
    leg.position.set(side * 0.15, 0.42, 0);
    leg.castShadow = true;
    group.add(leg);
    limbs.legs.push(leg);
  }

  if (isRecorder) {
    const phone = new THREE.Group();
    phone.position.set(0.34, 1.17, -0.2);
    group.add(phone);

    const phoneCase = new THREE.MeshStandardMaterial({ color: 0x171b22, roughness: 0.42, metalness: 0.38 });
    const cameraModule = new THREE.MeshStandardMaterial({ color: 0x080b10, roughness: 0.35, metalness: 0.25 });
    const lens = new THREE.MeshStandardMaterial({ color: 0x101a2a, roughness: 0.15, metalness: 0.72 });
    const recordingLight = new THREE.MeshStandardMaterial({
      color: 0x252525,
      emissive: 0xffffff,
      emissiveIntensity: 0,
    });

    const phoneBody = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.32, 0.035), phoneCase);
    phoneBody.position.z = -0.02;
    phoneBody.castShadow = true;
    phone.add(phoneBody);

    const cameraBump = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.105, 0.016), cameraModule);
    cameraBump.position.set(-0.02, 0.09, -0.046);
    phone.add(cameraBump);

    for (const [x, y] of [[-0.05, 0.115], [-0.005, 0.115], [-0.05, 0.07]]) {
      const lensDot = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), lens);
      lensDot.position.set(x, y, -0.058);
      phone.add(lensDot);
    }

    const phoneLight = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), recordingLight);
    phoneLight.position.set(0.012, 0.07, -0.058);
    phone.add(phoneLight);

    group.userData.phoneCamera = phone;
    group.userData.recordingLight = recordingLight;
    group.userData.recordingTarget = new THREE.Vector3(0.34, 1.28, -0.27);
  }

  if (isShooter) {
    const tubeMaterial = new THREE.MeshStandardMaterial({ color: 0xddd2bb, roughness: 0.88 });
    const tubeRingMaterial = new THREE.MeshStandardMaterial({ color: 0x736c5f, roughness: 0.76 });
    const tube = new THREE.Group();
    tube.position.set(0, spitballTubeY, -0.2);
    group.add(tube);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.28, 10), tubeMaterial);
    barrel.rotation.x = -Math.PI / 2;
    barrel.position.z = -0.11;
    barrel.castShadow = true;
    tube.add(barrel);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 12), tubeRingMaterial);
    rim.position.z = -0.255;
    tube.add(rim);
    group.userData.spitballTube = tube;
  }

  group.userData.limbs = limbs;
  group.userData.isFighter = isFighter;
  return group;
}

function addPlaceholders() {
  return new Map(Object.entries(playerRoles).map(([role, { x, z, color }]) => [
    role,
    addPlaceholderPerson(
      x,
      z,
      color,
      role === "recorder",
      role === "shooter",
      role === "uncontrollable",
    ),
  ]));
}

function animateWalking(group, delta) {
  const limbs = group.userData.limbs;
  const phase = (group.userData.walkPhase ?? 0) + delta * 8;
  const stride = group.userData.isMoving ? 0.3 : 0;
  const punchProgress = group.userData.punchStartedAt === undefined
    ? 1
    : (performance.now() - group.userData.punchStartedAt) / 300;
  const punchStrength = punchProgress >= 0 && punchProgress < 1
    ? Math.sin(punchProgress * Math.PI)
    : 0;
  if (punchProgress >= 1) delete group.userData.punchStartedAt;
  group.userData.walkPhase = phase;

  limbs.legs.forEach((leg, index) => {
    leg.rotation.x = Math.sin(phase + index * Math.PI) * stride;
  });
  limbs.arms.forEach((arm, index) => {
    const jab = group.userData.isFighter && index === 0 ? 1.05 * punchStrength : 0;
    arm.rotation.x = Math.sin(phase + index * Math.PI + Math.PI) * stride * 0.6 + jab;
  });
}

addHallway();
addHallDetails();
addEntranceDoors(16.55);
addExitLight();
const players = addPlaceholders();

const player = { x: 0, z: 6, yaw: 0, pitch: 0 };
const keys = new Set();
const movementSpeed = movementSpeeds.monster;
let currentMovementSpeed = movementSpeed;
let recorderStareStartedAt = null;
const exitZ = -132;
let gamePhase = "lobby";
let isRoundOver = false;
let blurUntil = 0;
let cameraShakeUntil = 0;
let invertControlsUntil = 0;
let impactFlashStartedAt = 0;
let impactFlashUntil = 0;
const spitballs = [];
const spitballRadii = {
  red: 0.035,
  blue: 0.06,
  green: 0.09,
  purple: 0.13,
};
let activeSpeech = null;
let introTimer = 0;
let endingTimer = 0;
let endingStarted = false;
const readinessRoles = [["monster", "The Monster"], ...Object.entries(playerRoles).map(([role, playerRole]) => [role, playerRole.name])];

function updateLobbyScreen(state) {
  gamePhase = state.phase;
  const connectedRoles = new Set(state.connectedRoles);
  players.forEach((character, role) => {
    character.visible = connectedRoles.has(role);
  });
  roleReadiness.replaceChildren(...readinessRoles.map(([role, name]) => {
    const item = document.createElement("li");
    const isReady = connectedRoles.has(role);
    item.dataset.ready = String(isReady);
    item.dataset.current = String(role === "monster");
    const label = document.createElement("span");
    label.textContent = name;
    const status = document.createElement("span");
    status.className = "readiness-state";
    status.textContent = isReady ? "READY" : "OPTIONAL";
    item.append(label, status);
    return item;
  }));
  startGameButton.disabled = !state.canStart;
  lobbyMessage.textContent = state.canStart
    ? "The Monster can start now. Other roles are optional."
    : "Waiting for The Monster to connect. Other roles are optional.";

  if (state.phase === "lobby") {
    readyScreen.hidden = false;
  } else if (state.phase === "playing" || state.phase === "monster-stopped" || state.phase === "monster-escaped") {
    readyScreen.hidden = true;
    introScreen.hidden = true;
  }
}

function playIntro({ lineDurationMs }) {
  window.clearTimeout(introTimer);
  gamePhase = "intro";
  isRoundOver = false;
  keys.clear();
  readyScreen.hidden = true;
  introScreen.hidden = false;
  const lines = introSequences.monster;
  let index = 0;

  function showNextLine() {
    if (index >= lines.length) {
      introLine.textContent = "";
      if (!poseConnection.sendIntroFinished()) introLine.textContent = "Waiting for connection…";
      return;
    }
    introLine.textContent = lines[index];
    index += 1;
    introTimer = window.setTimeout(showNextLine, lineDurationMs);
  }

  showNextLine();
}

function resetToLobby() {
  window.clearTimeout(introTimer);
  window.clearTimeout(endingTimer);
  endingStarted = false;
  gamePhase = "lobby";
  isRoundOver = false;
  keys.clear();
  roundOutcome.hidden = true;
  introScreen.hidden = true;
  endingScreen.hidden = true;
  endingScreen.classList.remove("is-visible");
  readyScreen.hidden = false;
}

function playEndingSequence(lines) {
  if (endingStarted) return;
  endingStarted = true;
  window.clearTimeout(introTimer);
  gamePhase = "monster-stopped";
  isRoundOver = true;
  keys.clear();
  dragging = false;
  previousPointer = null;
  roundOutcome.hidden = true;
  readyScreen.hidden = true;
  introScreen.hidden = true;
  endingScreen.hidden = false;
  window.requestAnimationFrame(() => endingScreen.classList.add("is-visible"));

  let index = 0;
  function showNextLine() {
    endingLine.textContent = lines[index];
    index += 1;
    if (index < lines.length) endingTimer = window.setTimeout(showNextLine, 2500);
  }
  showNextLine();
}

const poseConnection = connectPoseSocket("monster", {
  onLobbyState(state) {
    updateLobbyScreen(state);
  },
  onIntroStart: playIntro,
  onGameStarted() {
    window.clearTimeout(introTimer);
    gamePhase = "playing";
    isRoundOver = false;
    keys.clear();
    introScreen.hidden = true;
    readyScreen.hidden = true;
  },
  onGameReset: resetToLobby,
  onStartRejected(rejection) {
    lobbyMessage.textContent = rejection.reason === "not-ready"
      ? "The Monster must be connected before the game can start."
      : "The game has already started.";
    startGameButton.disabled = true;
  },
  onMonsterPose: () => {},
  onPlayerPose(pose) {
    const playerCharacter = players.get(pose.role);
    if (!playerCharacter) return;
    playerCharacter.position.set(pose.position.x, 0, pose.position.z);
    playerCharacter.rotation.y = pose.yaw;
    playerCharacter.userData.isMoving = pose.moving;
    playerCharacter.userData.isRecording = pose.recording;
    if (playerCharacter.userData.recordingLight) {
      playerCharacter.userData.recordingLight.emissiveIntensity = pose.recording ? 3 : 0;
      playerCharacter.userData.recordingLight.color.set(pose.recording ? 0xffffff : 0x252525);
    }
  },
  onShotFired(shot) {
    const shooter = players.get("shooter");
    const ballRadius = spitballRadii[shot.color];
    if (!shooter || ballRadius === undefined) return;

    shooter.updateMatrixWorld(true);
    const start = shooter.localToWorld(new THREE.Vector3(0, spitballTubeY, -0.48));
    const end = new THREE.Vector3(shot.impact.x, shot.impact.y, shot.impact.z);
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(ballRadius, 10, 8),
      new THREE.MeshStandardMaterial({
        color: 0xd8d2c2,
        roughness: 0.9,
      }),
    );
    ball.castShadow = true;
    scene.add(ball);
    spitballs.push({
      ball,
      start,
      end,
      startedAt: performance.now(),
      duration: Math.max(140, start.distanceTo(end) / 32 * 1000),
    });
  },
  onPunchFired(punch) {
    const now = performance.now();
    blurUntil = Math.max(blurUntil, now + punch.blurMs);
    cameraShakeUntil = Math.max(cameraShakeUntil, now + punch.shakeMs);
    invertControlsUntil = Math.max(invertControlsUntil, now + punch.invertMs);
    if (punch.flashMs > 0) {
      impactFlashStartedAt = now;
      impactFlashUntil = now + punch.flashMs;
      impactFlash.hidden = false;
    }

    const fighter = players.get("uncontrollable");
    if (fighter) fighter.userData.punchStartedAt = now;
  },
  onTalkFired(talk) {
    activeSpeech = {
      lineId: talk.lineId,
      expiresAt: performance.now() + talk.durationMs,
    };
  },
  onRoundOver(result) {
    if (result.outcome === "monster-stopped") {
      playEndingSequence(endingSequences.monster);
      return;
    }
    gamePhase = result.outcome;
    isRoundOver = true;
    keys.clear();
    roundOutcome.hidden = false;
    roundOutcome.textContent = result.outcome === "monster-stopped"
      ? "YOU WERE STOPPED"
      : "YOU REACHED THE EXIT";
  },
  onStatus(status) {
    const messages = {
      connecting: "Connecting to WebSocket…",
      connected: "WebSocket connected",
      error: "WebSocket error",
      offline: "WebSocket offline · reconnecting",
    };
    connectionStatus.textContent = messages[status] ?? status;
  },
});
startGameButton.addEventListener("click", () => {
  if (!poseConnection.sendStartGame()) {
    lobbyMessage.textContent = "Waiting for the WebSocket connection.";
  }
});
let dragging = false;
let previousPointer = null;

function resize() {
  const { width, height } = mount.getBoundingClientRect();
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
}

function updateLook(deltaX, deltaY) {
  player.yaw -= deltaX * 0.0022;
  player.pitch = THREE.MathUtils.clamp(player.pitch - deltaY * 0.0018, -1.08, 1.08);
  camera.rotation.set(player.pitch, player.yaw, 0);
}

const recorderCameraTarget = new THREE.Vector3();
const monsterLookDirection = new THREE.Vector3();
const speechBubbleAnchor = new THREE.Vector3();
function isLookingAtRecordingPhone() {
  const recorder = players.get("recorder");
  if (!recorder?.userData.isRecording || !recorder.userData.recordingTarget) return false;

  recorder.updateMatrixWorld(true);
  recorderCameraTarget.copy(recorder.userData.recordingTarget);
  recorder.localToWorld(recorderCameraTarget);
  recorderCameraTarget.sub(camera.position);

  if (recorderCameraTarget.lengthSq() > 26 * 26) return false;
  camera.getWorldDirection(monsterLookDirection);
  return recorderCameraTarget.normalize().dot(monsterLookDirection) >= Math.cos(THREE.MathUtils.degToRad(18));
}

function isSlowedByRecorder(currentTime) {
  if (!isLookingAtRecordingPhone()) {
    recorderStareStartedAt = null;
    return false;
  }
  recorderStareStartedAt ??= currentTime;
  return currentTime - recorderStareStartedAt >= recorderGaze.durationMs;
}

function updateSpeechBubble() {
  if (!activeSpeech || performance.now() >= activeSpeech.expiresAt) {
    activeSpeech = null;
    speechBubble.hidden = true;
    return;
  }

  const talker = players.get("talker");
  if (!talker) {
    speechBubble.hidden = true;
    return;
  }

  speechBubbleAnchor.set(talker.position.x, 2.8, talker.position.z).project(camera);
  const { width, height } = mount.getBoundingClientRect();
  speechBubble.hidden = speechBubbleAnchor.z < -1
    || speechBubbleAnchor.z > 1
    || Math.abs(speechBubbleAnchor.x) > 1
    || Math.abs(speechBubbleAnchor.y) > 1;
  if (speechBubble.hidden) return;

  speechBubble.textContent = talkerLines[activeSpeech.lineId].hallway;
  speechBubble.style.left = `${(speechBubbleAnchor.x + 1) * width / 2}px`;
  speechBubble.style.top = `${(1 - speechBubbleAnchor.y) * height / 2}px`;
}

renderer.domElement.addEventListener("pointerdown", (event) => {
  dragging = true;
  previousPointer = { x: event.clientX, y: event.clientY };
  renderer.domElement.setPointerCapture(event.pointerId);
});

document.addEventListener("pointerup", () => {
  dragging = false;
  previousPointer = null;
});

document.addEventListener("pointermove", (event) => {
  if (dragging && previousPointer) {
    updateLook(event.clientX - previousPointer.x, event.clientY - previousPointer.y);
    previousPointer = { x: event.clientX, y: event.clientY };
  }
});

document.addEventListener("keydown", (event) => {
  if (gamePhase !== "playing") return;
  const key = event.key.toLowerCase();
  if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) {
    event.preventDefault();
    keys.add(key);
  }
});

document.addEventListener("keyup", (event) => {
  keys.delete(event.key.toLowerCase());
});

window.addEventListener("blur", () => keys.clear());
new ResizeObserver(resize).observe(mount);
resize();

const clock = new THREE.Clock();
function animate() {
  const delta = Math.min(clock.getDelta(), 0.05);
  const time = clock.elapsedTime;
  const effectTime = performance.now();
  let forward = Number(keys.has("w") || keys.has("arrowup")) - Number(keys.has("s") || keys.has("arrowdown"));
  let strafe = Number(keys.has("d") || keys.has("arrowright")) - Number(keys.has("a") || keys.has("arrowleft"));
  if (effectTime < invertControlsUntil) {
    forward *= -1;
    strafe *= -1;
  }
  const length = Math.hypot(forward, strafe) || 1;
  forward /= length;
  strafe /= length;

  const targetSpeed = movementSpeed * (
    isSlowedByRecorder(effectTime) ? movementSpeeds.recorderSlowdown : 1
  );
  currentMovementSpeed = THREE.MathUtils.damp(currentMovementSpeed, targetSpeed, 5, delta);
  const step = gamePhase !== "playing" || isRoundOver ? 0 : currentMovementSpeed * delta;
  player.x += (Math.cos(player.yaw) * strafe - Math.sin(player.yaw) * forward) * step;
  player.z += (-Math.sin(player.yaw) * strafe - Math.cos(player.yaw) * forward) * step;
  player.x = THREE.MathUtils.clamp(player.x, -4.85, 4.85);
  player.z = THREE.MathUtils.clamp(player.z, exitZ + 1.5, 13.2);
  const shake = effectTime < cameraShakeUntil;
  const effectSeconds = effectTime / 1000;
  const yawShake = shake ? Math.sin(effectSeconds * 16) * 0.16 : 0;
  const pitchShake = shake ? Math.cos(effectSeconds * 13) * 0.12 : 0;
  camera.position.set(
    player.x + (shake ? Math.sin(effectSeconds * 19) * 0.1 : 0),
    1.68 + (shake ? Math.sin(effectSeconds * 17) * 0.07 : 0),
    player.z + (shake ? Math.cos(effectSeconds * 15) * 0.1 : 0),
  );
  camera.rotation.set(
    THREE.MathUtils.clamp(player.pitch + pitchShake, -1.08, 1.08),
    player.yaw + yawShake,
    0,
  );
  camera.updateMatrixWorld();
  renderer.domElement.style.filter = effectTime < blurUntil ? "blur(4px)" : "";
  if (effectTime < impactFlashUntil) {
    impactFlash.hidden = false;
    impactFlash.style.opacity = String(0.92 * (impactFlashUntil - effectTime) / (impactFlashUntil - impactFlashStartedAt));
  } else {
    impactFlash.hidden = true;
  }

  players.forEach((playerCharacter) => animateWalking(playerCharacter, delta));
  updateSpeechBubble();
  for (let index = spitballs.length - 1; index >= 0; index -= 1) {
    const projectile = spitballs[index];
    const progress = (performance.now() - projectile.startedAt) / projectile.duration;
    projectile.ball.position.lerpVectors(projectile.start, projectile.end, Math.min(progress, 1));
    if (progress >= 1) {
      scene.remove(projectile.ball);
      projectile.ball.geometry.dispose();
      projectile.ball.material.dispose();
      spitballs.splice(index, 1);
    }
  }

  if (gamePhase === "playing" && time - lastPoseSentAt >= 1 / 30) {
    poseConnection.sendMonsterPose({
      position: { x: player.x, z: player.z },
      yaw: player.yaw + yawShake,
      pitch: THREE.MathUtils.clamp(player.pitch + pitchShake, -1.08, 1.08),
      moving: !isRoundOver && (forward !== 0 || strafe !== 0),
    });
    lastPoseSentAt = time;
  }

  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

let lastPoseSentAt = 0;
animate();
