import * as THREE from "https://esm.sh/three@0.170.0";
import { connectPoseSocket } from "./network.js";
import {
  endingSequences,
  introSequences,
  movementSpeeds,
  playerRoles,
  talkerLines,
} from "./players.js";

const mount = document.querySelector("#scene");
const connectionStatus = document.querySelector("#connection-status");
const params = new URLSearchParams(window.location.search);
const roleKey = params.get("role");
const selectedRoleKey = playerRoles[roleKey] ? roleKey : "recorder";
const selectedRole = playerRoles[selectedRoleKey];
const isTalker = selectedRoleKey === "talker";
document.querySelector(".scene-role").textContent = selectedRole.name;
document.title = `${selectedRole.name} - Space Encounter`;
const viewfinder = document.querySelector("#recorder-viewfinder");
const recordingIndicator = document.querySelector("#recording-indicator");
const recordingState = document.querySelector("#recording-state");
const isRecorder = selectedRoleKey === "recorder";
const isShooter = selectedRoleKey === "shooter";
const isFighter = selectedRoleKey === "uncontrollable";
const healthMeter = document.querySelector("#monster-health-meter");
const healthValue = document.querySelector("#monster-health-value");
const shooterHud = document.querySelector("#shooter-hud");
const shooterCrosshair = document.querySelector("#shooter-crosshair");
const shooterStatus = document.querySelector("#shooter-status");
const fireButton = document.querySelector("#shooter-fire");
const fighterHud = document.querySelector("#fighter-hud");
const fighterChargeLabel = document.querySelector("#fighter-charge-label");
const fighterChargeMeter = document.querySelector("#fighter-charge-meter");
const talkerHud = document.querySelector("#talker-hud");
const talkerStatus = document.querySelector("#talker-status");
const talkerSpeakButton = document.querySelector("#talker-speak");
const speechBubble = document.querySelector("#speech-bubble");
const roundOutcome = document.querySelector("#round-outcome");
const readyScreen = document.querySelector("#ready-screen");
const lobbyMessage = document.querySelector("#lobby-message");
const lobbyRole = document.querySelector("#lobby-role");
lobbyRole.textContent = `You are ${selectedRole.name}.`;
const roleReadiness = document.querySelector("#role-readiness");
const introScreen = document.querySelector("#intro-screen");
const introLine = document.querySelector("#intro-line");
const endingScreen = document.querySelector("#ending-screen");
const endingLine = document.querySelector("#ending-line");
viewfinder.hidden = !isRecorder;
shooterHud.hidden = !isShooter;
shooterCrosshair.hidden = !isShooter;
fighterHud.hidden = !isFighter;
talkerHud.hidden = !isTalker;
document.querySelector(".scene-controls").textContent = isRecorder
  ? "W A S D to move · Drag to look · Hold left mouse to record"
  : isShooter
    ? "W A S D to move · Drag to aim · Space or FIRE LASER to shoot"
    : isFighter
      ? "W A S D to move · Drag to aim · Click or hold, then release to punch"
      : isTalker
        ? "W A S D to move · Drag to look · Press E or SPEAK to talk"
      : "W A S D to move · Click and drag to look";

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x030611);
scene.fog = new THREE.FogExp2(0x030611, 0.0015);

const camera = new THREE.PerspectiveCamera(74, 1, 0.1, 240);
camera.rotation.order = "YXZ";
scene.add(camera);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;
mount.prepend(renderer.domElement);

const materials = {
  deck: new THREE.MeshStandardMaterial({ color: 0x111b2c, roughness: 0.72, metalness: 0.55 }),
  edge: new THREE.MeshStandardMaterial({ color: 0x123148, emissive: 0x087ca0, emissiveIntensity: 1.5, metalness: 0.7 }),
  grid: new THREE.MeshBasicMaterial({ color: 0x15344a, transparent: true, opacity: 0.72 }),
  suit: new THREE.MeshStandardMaterial({ color: 0xd7e0e6, roughness: 0.68, metalness: 0.14 }),
  suitShade: new THREE.MeshStandardMaterial({ color: 0x798995, roughness: 0.78, metalness: 0.2 }),
  helmet: new THREE.MeshStandardMaterial({ color: 0xb9cbd4, roughness: 0.24, metalness: 0.52 }),
  visor: new THREE.MeshStandardMaterial({ color: 0x10253c, roughness: 0.16, metalness: 0.65, emissive: 0x071d38 }),
  glove: new THREE.MeshStandardMaterial({ color: 0x303d49, roughness: 0.8, metalness: 0.18 }),
  monster: new THREE.MeshStandardMaterial({ color: 0x29212f, roughness: 0.92 }),
  monsterDark: new THREE.MeshStandardMaterial({ color: 0x100e18, roughness: 0.82 }),
  eye: new THREE.MeshStandardMaterial({ color: 0xff4a20, emissive: 0xff2600, emissiveIntensity: 3 }),
  teeth: new THREE.MeshStandardMaterial({ color: 0xe9dbbc, roughness: 0.62 }),
};

scene.add(new THREE.HemisphereLight(0x9ab8e8, 0x131320, 1.45));
const keyLight = new THREE.DirectionalLight(0xd8e7ff, 2.2);
keyLight.position.set(-7, 12, 12);
keyLight.castShadow = true;
scene.add(keyLight);

const monsterLight = new THREE.PointLight(0xff3d1c, 28, 22, 1.8);
monsterLight.position.set(0, 2.3, 6);
scene.add(monsterLight);

function addBox(parent, width, height, depth, material, x, y, z, castShadow = false) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addSpace() {
  addBox(scene, 12, 0.24, 154, materials.deck, 0, -0.14, -58);

  for (const x of [-5.76, 5.76]) {
    addBox(scene, 0.1, 0.09, 154, materials.edge, x, 0.035, -58);
  }
  for (let z = -133; z <= 17; z += 5) {
    addBox(scene, 11.4, 0.012, 0.025, materials.grid, 0, 0.002, z);
  }
  for (const x of [-4, -2, 0, 2, 4]) {
    addBox(scene, 0.018, 0.012, 154, materials.grid, x, 0.002, -58);
  }

  const starPositions = [];
  for (let i = 0; i < 1400; i += 1) {
    starPositions.push(
      THREE.MathUtils.randFloatSpread(380),
      THREE.MathUtils.randFloat(3, 150),
      THREE.MathUtils.randFloat(-220, 180),
    );
  }
  const starsGeometry = new THREE.BufferGeometry();
  starsGeometry.setAttribute("position", new THREE.Float32BufferAttribute(starPositions, 3));
  const stars = new THREE.Points(
    starsGeometry,
    new THREE.PointsMaterial({ color: 0xc5ddff, size: 0.28, sizeAttenuation: true }),
  );
  scene.add(stars);

  for (const [x, y, z, size] of [
    [-38, 21, -47, 8],
    [35, 29, -85, 11],
    [29, 18, 53, 7],
    [-34, 33, 72, 10],
  ]) {
    const asteroid = new THREE.Mesh(
      new THREE.IcosahedronGeometry(size, 1),
      new THREE.MeshStandardMaterial({ color: 0x262b3b, roughness: 1 }),
    );
    asteroid.position.set(x, y, z);
    asteroid.rotation.set(x * 0.013, z * 0.01, y * 0.017);
    scene.add(asteroid);
  }
}

function createEarthTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to create the Earth texture canvas.");

  const ocean = context.createLinearGradient(0, 0, 0, canvas.height);
  ocean.addColorStop(0, "#123a79");
  ocean.addColorStop(0.5, "#1675b8");
  ocean.addColorStop(1, "#071d50");
  context.fillStyle = ocean;
  context.fillRect(0, 0, canvas.width, canvas.height);

  const continents = [
    [[72, 98], [112, 62], [176, 54], [210, 78], [256, 83], [278, 112], [244, 139], [220, 171], [185, 164], [164, 196], [133, 176], [124, 144], [91, 137]],
    [[226, 186], [260, 195], [280, 226], [271, 263], [256, 297], [245, 344], [224, 386], [211, 351], [205, 308], [213, 271], [201, 231]],
    [[325, 78], [354, 53], [391, 58], [408, 81], [393, 107], [361, 111], [340, 99]],
    [[420, 116], [446, 94], [485, 98], [512, 120], [499, 144], [473, 148], [457, 174], [435, 157]],
    [[451, 164], [491, 155], [520, 177], [531, 215], [514, 256], [503, 306], [475, 348], [458, 320], [445, 275], [430, 236], [437, 196]],
    [[505, 113], [554, 91], [616, 82], [674, 96], [727, 91], [776, 109], [837, 102], [890, 129], [868, 158], [814, 164], [784, 191], [737, 183], [698, 205], [657, 188], [621, 199], [592, 174], [551, 179], [523, 152]],
    [[732, 272], [768, 252], [815, 262], [839, 284], [822, 311], [783, 316], [750, 300]],
    [[115, 207], [149, 196], [166, 213], [156, 235], [129, 233]],
  ];

  for (const points of continents) {
    context.beginPath();
    points.forEach(([x, y], index) => {
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.closePath();
    context.fillStyle = "#579255";
    context.fill();
    context.strokeStyle = "#9bbd70";
    context.lineWidth = 3;
    context.stroke();
  }

  context.fillStyle = "#dce9e7";
  context.beginPath();
  context.ellipse(510, 491, 315, 25, 0, 0, Math.PI * 2);
  context.fill();

  context.save();
  context.strokeStyle = "rgba(255, 255, 255, 0.38)";
  context.lineWidth = 9;
  for (const y of [65, 151, 246, 357]) {
    context.beginPath();
    context.moveTo(0, y);
    context.bezierCurveTo(250, y - 28, 380, y + 34, 610, y - 4);
    context.bezierCurveTo(790, y - 30, 900, y + 16, 1024, y - 2);
    context.stroke();
  }
  context.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return texture;
}

function addMetalFists(parent) {
  const fists = new THREE.Group();
  fists.position.set(0, -0.44, -0.95);
  fists.scale.setScalar(0.62);
  parent.add(fists);

  const steel = new THREE.MeshStandardMaterial({
    color: 0xb9c6d0,
    roughness: 0.24,
    metalness: 0.9,
  });
  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x4c5a67, roughness: 0.38, metalness: 0.82 });

  for (const side of [-1, 1]) {
    const fist = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), steel);
    fist.position.set(side * 0.32, 0, 0);
    fists.add(fist);

    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.16, 10), darkSteel);
    cuff.rotation.z = Math.PI / 2;
    cuff.position.set(side * 0.32, -0.1, 0.035);
    fists.add(cuff);
  }
  return fists;
}

function addLaserGun(parent, position) {
  const gun = new THREE.Group();
  gun.position.set(position.x, position.y, position.z);
  parent.add(gun);

  const bodyMaterial = new THREE.MeshStandardMaterial({ color: 0x242c38, roughness: 0.42, metalness: 0.72 });
  const gripMaterial = new THREE.MeshStandardMaterial({ color: 0x111722, roughness: 0.68, metalness: 0.35 });
  const emitterMaterial = new THREE.MeshStandardMaterial({
    color: 0x3996ff,
    emissive: 0x287eff,
    emissiveIntensity: 1.8,
    roughness: 0.28,
    metalness: 0.5,
  });

  addBox(gun, 0.42, 0.14, 0.3, bodyMaterial, 0, 0, 0);
  addBox(gun, 0.15, 0.22, 0.13, gripMaterial, 0.1, -0.15, 0.065);
  addBox(gun, 0.12, 0.05, 0.11, bodyMaterial, 0.13, -0.22, 0.04);

  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.075, 0.32, 12),
    gripMaterial,
  );
  barrel.rotation.x = -Math.PI / 2;
  barrel.position.set(0, 0.005, -0.29);
  gun.add(barrel);

  const emitter = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 8), emitterMaterial);
  emitter.position.set(0, 0.005, -0.47);
  gun.add(emitter);

  addBox(gun, 0.18, 0.07, 0.16, bodyMaterial, 0, 0.105, 0.035);
  return gun;
}

function addProCamcorder(parent) {
  const camcorder = new THREE.Group();
  camcorder.position.set(0.3, 1.18, -0.37);
  parent.add(camcorder);

  const bodyMaterial = new THREE.MeshStandardMaterial({ color: 0x242931, roughness: 0.48, metalness: 0.46 });
  const trimMaterial = new THREE.MeshStandardMaterial({ color: 0x101419, roughness: 0.36, metalness: 0.6 });
  const glassMaterial = new THREE.MeshStandardMaterial({
    color: 0x162c45,
    roughness: 0.14,
    metalness: 0.8,
    emissive: 0x07121e,
  });
  const indicatorMaterial = new THREE.MeshStandardMaterial({
    color: 0x19080b,
    emissive: 0xff101f,
    emissiveIntensity: 0,
  });

  const body = addBox(camcorder, 0.48, 0.25, 0.3, bodyMaterial, 0, 0, 0);
  body.castShadow = true;
  const lensBarrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.115, 0.14, 0.21, 20),
    trimMaterial,
  );
  lensBarrel.rotation.x = -Math.PI / 2;
  lensBarrel.position.set(0, -0.015, -0.22);
  camcorder.add(lensBarrel);

  const lensGlass = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), glassMaterial);
  lensGlass.position.set(0, -0.015, -0.33);
  camcorder.add(lensGlass);

  addBox(camcorder, 0.055, 0.16, 0.06, trimMaterial, -0.14, 0.19, 0.01);
  addBox(camcorder, 0.055, 0.16, 0.06, trimMaterial, 0.14, 0.19, 0.01);
  addBox(camcorder, 0.34, 0.055, 0.06, bodyMaterial, 0, 0.27, 0.01);
  addBox(camcorder, 0.16, 0.12, 0.14, trimMaterial, -0.27, 0.16, 0.035);

  const indicator = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), indicatorMaterial);
  indicator.position.set(0.19, 0.075, -0.158);
  camcorder.add(indicator);
  return indicatorMaterial;
}

function addMicrophone(parent) {
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x202a34, roughness: 0.42, metalness: 0.68 });
  const microphone = new THREE.Group();
  microphone.position.set(0.23, 1.99, -0.29);
  parent.add(microphone);

  const earpiece = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), darkMetal);
  earpiece.position.set(0.015, 0, 0);
  microphone.add(earpiece);

  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.19, 8), darkMetal);
  boom.rotation.z = Math.PI / 2;
  boom.position.set(-0.085, -0.07, -0.025);
  microphone.add(boom);

  const capsule = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), darkMetal);
  capsule.position.set(-0.18, -0.07, -0.025);
  microphone.add(capsule);
}

function addEarth() {
  const earth = new THREE.Group();
  earth.position.set(0, 13, -145);
  scene.add(earth);

  const globe = new THREE.Mesh(
    new THREE.SphereGeometry(12, 48, 32),
    new THREE.MeshStandardMaterial({
      map: createEarthTexture(),
      roughness: 0.92,
      metalness: 0,
    }),
  );
  globe.castShadow = true;
  globe.receiveShadow = true;
  earth.add(globe);

  const atmosphere = new THREE.Mesh(
    new THREE.SphereGeometry(12.45, 40, 28),
    new THREE.MeshBasicMaterial({
      color: 0x4caeff,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0.19,
      depthWrite: false,
    }),
  );
  earth.add(atmosphere);
}

function addAstronaut(x, z, suitColor, isSelected, hasCamcorder, hasLaserGun, hasMetalGloves, hasMicrophone) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  scene.add(group);
  group.visible = !isSelected;
  const limbs = { arms: [], legs: [] };

  const suit = new THREE.MeshStandardMaterial({
    color: suitColor,
    roughness: 0.68,
    metalness: 0.18,
  });
  const accent = new THREE.MeshStandardMaterial({
    color: suitColor,
    emissive: suitColor,
    emissiveIntensity: 0.35,
    roughness: 0.42,
    metalness: 0.28,
  });
  const gloveMaterial = hasMetalGloves
    ? new THREE.MeshStandardMaterial({ color: 0xb9c6d0, roughness: 0.24, metalness: 0.9 })
    : materials.glove;
  const gloveCuffMaterial = hasMetalGloves
    ? new THREE.MeshStandardMaterial({ color: 0x4c5a67, roughness: 0.38, metalness: 0.82 })
    : null;

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.6, 4, 10), suit);
  torso.position.y = 1.18;
  torso.castShadow = true;
  group.add(torso);

  const chestPlate = addBox(group, 0.38, 0.34, 0.055, materials.suitShade, 0, 1.27, -0.31);
  chestPlate.add(new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.09, 0.025), accent));
  chestPlate.children[0].position.set(0, 0.05, -0.04);

  const pack = addBox(group, 0.5, 0.58, 0.23, materials.suitShade, 0, 1.3, 0.32, true);
  pack.add(new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.11, 0.12), accent));
  pack.children[0].position.set(0, 0.12, 0.02);

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.32, 20, 16), materials.helmet);
  helmet.position.set(0, 1.98, 0);
  helmet.castShadow = true;
  group.add(helmet);

  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(0.255, 18, 14, 0, Math.PI, 0.28, 1.2),
    materials.visor,
  );
  visor.position.set(0, 1.97, -0.075);
  visor.rotation.y = Math.PI;
  group.add(visor);

  const visorStripe = addBox(group, 0.07, 0.32, 0.025, accent, 0, 1.97, -0.28);
  visorStripe.rotation.z = 0.15;
  if (hasMicrophone) addMicrophone(group);

  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.46, 3, 8), suit);
    arm.position.set(side * 0.42, 1.15, 0);
    arm.rotation.z = side * -0.12;
    arm.castShadow = true;
    group.add(arm);
    limbs.arms.push(arm);

    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), gloveMaterial);
    glove.position.set(side * 0.45, 0.78, -0.02);
    group.add(glove);
    if (gloveCuffMaterial) {
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.12, 10), gloveCuffMaterial);
      cuff.position.set(side * 0.43, 0.83, -0.02);
      group.add(cuff);
    }

    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.48, 3, 8), materials.suitShade);
    leg.position.set(side * 0.17, 0.43, 0);
    leg.castShadow = true;
    group.add(leg);
    limbs.legs.push(leg);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.36), materials.glove);
    boot.position.set(side * 0.17, 0.12, -0.07);
    group.add(boot);
  }

  if (isSelected) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.72, 0.025, 8, 40),
      new THREE.MeshBasicMaterial({ color: suitColor }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    group.add(ring);
  }
  group.userData.limbs = limbs;
  group.userData.isFighter = hasMetalGloves;
  if (hasCamcorder) {
    group.userData.recordingLight = addProCamcorder(group);
  }
  if (hasLaserGun) {
    addLaserGun(group, { x: 0.34, y: 1.08, z: -0.38 });
  }
  return group;
}

function addMonster() {
  const group = new THREE.Group();
  group.position.set(0, 0, 6);
  group.scale.setScalar(1.4);
  scene.add(group);
  const limbs = { arms: [], legs: [] };

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.44, 0.72, 5, 10), materials.monster);
  torso.position.y = 1.38;
  torso.castShadow = true;
  group.add(torso);

  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.48, 14, 12), materials.monsterDark);
  chest.scale.set(1, 1.18, 0.62);
  chest.position.set(0, 1.42, -0.04);
  group.add(chest);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 14), materials.monster);
  head.scale.set(1.05, 1.15, 0.9);
  head.position.set(0, 2.36, -0.02);
  head.castShadow = true;
  group.add(head);
  group.userData.head = head;

  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.23, 0.26), materials.monsterDark);
  jaw.position.set(0, 2.12, -0.25);
  group.add(jaw);

  for (const side of [-1, 1]) {
    const horn = new THREE.Mesh(
      new THREE.ConeGeometry(0.13, 0.62, 8),
      materials.monsterDark,
    );
    horn.position.set(side * 0.28, 2.82, 0.03);
    horn.rotation.z = side * -0.38;
    group.add(horn);

    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), materials.eye);
    eye.position.set(side * 0.17, 2.4, -0.39);
    group.add(eye);

    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.61, 4, 8), materials.monster);
    arm.position.set(side * 0.57, 1.35, -0.03);
    arm.rotation.z = side * -0.22;
    arm.castShadow = true;
    group.add(arm);
    limbs.arms.push(arm);

    const claw = new THREE.Mesh(
      new THREE.ConeGeometry(0.12, 0.38, 7),
      materials.monsterDark,
    );
    claw.position.set(side * 0.61, 0.85, -0.08);
    claw.rotation.z = Math.PI;
    group.add(claw);

    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.58, 4, 8), materials.monster);
    leg.position.set(side * 0.23, 0.48, 0.02);
    leg.castShadow = true;
    group.add(leg);
    limbs.legs.push(leg);

    for (let tooth = 0; tooth < 3; tooth += 1) {
      const fang = new THREE.Mesh(
        new THREE.ConeGeometry(0.045, 0.16, 6),
        materials.teeth,
      );
      fang.position.set(side * (0.1 + tooth * 0.055), 2.16, -0.395);
      fang.rotation.x = Math.PI;
      group.add(fang);
    }
  }

  group.userData.limbs = limbs;
  return group;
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

function animateFighterViewFists() {
  if (!fighterViewFists) return;
  const startedAt = fighterViewFists.userData.punchStartedAt;
  const progress = startedAt === undefined ? 1 : (performance.now() - startedAt) / 300;
  const punchStrength = progress >= 0 && progress < 1 ? Math.sin(progress * Math.PI) : 0;
  if (progress >= 1) delete fighterViewFists.userData.punchStartedAt;
  fighterViewFists.position.z = -0.95 - punchStrength * 0.2;
  fighterViewFists.rotation.x = -punchStrength * 0.28;
}

addSpace();
addEarth();
const team = [
  ...Object.entries(playerRoles).map(([role, player]) => ({ role, ...player })),
];
const astronauts = new Map(team.map(({ role, x, z, color }) => [
  role,
  addAstronaut(
    x,
    z,
    color,
    role === selectedRoleKey,
    role === "recorder",
    role === "shooter",
    role === "uncontrollable",
    role === "talker",
  ),
]));
if (isShooter) {
  const firstPersonGun = addLaserGun(camera, { x: 0.42, y: -0.37, z: -0.74 });
  firstPersonGun.scale.setScalar(0.62);
}
const fighterViewFists = isFighter ? addMetalFists(camera) : null;
const monster = addMonster();

const laserColors = {
  red: 0xff3348,
  blue: 0x39aaff,
  green: 0x62f28a,
  purple: 0xc36aff,
};
let gamePhase = "lobby";
let nextShotAt = 0;
let shooterStatusUntil = 0;
let fighterChargeStartedAt = null;
let fighterStatusUntil = 0;
let nextPunchAt = 0;
let nextTalkAt = 0;
let talkerStatusUntil = 0;
let activeSpeech = null;
let introTimer = 0;
let endingTimer = 0;
let endingStarted = false;
const readinessRoles = [["monster", "The Monster"], ...Object.entries(playerRoles).map(([role, playerRole]) => [role, playerRole.name])];
const speechBubbleAnchor = new THREE.Vector3();
const keys = new Set();

function updateLobbyScreen(state) {
  gamePhase = state.phase;
  const connectedRoles = new Set(state.connectedRoles);
  astronauts.forEach((astronaut, role) => {
    astronaut.visible = role !== selectedRoleKey && connectedRoles.has(role);
  });
  monster.visible = connectedRoles.has("monster");
  roleReadiness.replaceChildren(...readinessRoles.map(([role, name]) => {
    const item = document.createElement("li");
    const isReady = connectedRoles.has(role);
    item.dataset.ready = String(isReady);
    item.dataset.current = String(role === selectedRoleKey);
    const label = document.createElement("span");
    label.textContent = name;
    const status = document.createElement("span");
    status.className = "readiness-state";
    status.textContent = isReady ? "READY" : "OPTIONAL";
    item.append(label, status);
    return item;
  }));
  lobbyMessage.textContent = state.canStart
    ? "The Monster can start now. Other roles are optional."
    : "Waiting for The Monster to connect. Other roles are optional.";

  if (state.phase === "lobby") {
    window.clearTimeout(introTimer);
    keys.clear();
    setRecording(false);
    introScreen.hidden = true;
    readyScreen.hidden = false;
  } else if (state.phase === "playing" || state.phase === "monster-stopped" || state.phase === "monster-escaped") {
    readyScreen.hidden = true;
    introScreen.hidden = true;
  }
}

function playIntro({ lineDurationMs }) {
  window.clearTimeout(introTimer);
  gamePhase = "intro";
  keys.clear();
  readyScreen.hidden = true;
  introScreen.hidden = false;
  let index = 0;

  function showNextLine() {
    if (index >= introSequences.receiver.length) {
      introLine.textContent = "";
      if (!poseConnection.sendIntroFinished()) introLine.textContent = "Waiting for connection…";
      return;
    }
    introLine.textContent = introSequences.receiver[index];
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
  keys.clear();
  nextPunchAt = 0;
  setRecording(false);
  roundOutcome.hidden = true;
  introScreen.hidden = true;
  endingScreen.hidden = true;
  endingScreen.classList.remove("is-visible");
  readyScreen.hidden = false;
  updateShooterControls();
  updateTalkerControls();
}

function punchDamageForCharge(heldMs) {
  if (heldMs >= 60000) return 50;
  if (heldMs >= 40000) return 40;
  if (heldMs >= 25000) return 30;
  if (heldMs >= 10000) return 20;
  return 10;
}

function updateFighterCharge() {
  if (!isFighter) return;
  const remaining = Math.max(0, Math.ceil((nextPunchAt - Date.now()) / 1000));
  if (remaining > 0) {
    fighterChargeMeter.value = 0;
    fighterChargeLabel.textContent = `RELOADING · ${remaining}s`;
    return;
  }
  if (fighterChargeStartedAt !== null) {
    const heldMs = Math.min(60000, performance.now() - fighterChargeStartedAt);
    fighterChargeMeter.value = heldMs;
    fighterChargeLabel.textContent = `HOLDING · ${Math.floor(heldMs / 1000)}s · ${punchDamageForCharge(heldMs)} HP`;
    return;
  }
  if (performance.now() >= fighterStatusUntil) {
    fighterChargeMeter.value = 0;
    fighterChargeLabel.textContent = "CLICK OR HOLD, THEN RELEASE TO PUNCH";
  }
}

function updateTalkerControls() {
  if (!isTalker) return;
  const remaining = Math.max(0, Math.ceil((nextTalkAt - Date.now()) / 1000));
  talkerSpeakButton.disabled = gamePhase !== "playing" || remaining > 0;
  if (gamePhase === "lobby") {
    talkerStatus.textContent = "WAITING TO START";
  } else if (gamePhase === "intro") {
    talkerStatus.textContent = "GAME STARTING";
  } else if (gamePhase !== "playing") {
    talkerStatus.textContent = "ROUND OVER";
  } else if (remaining > 0) {
    talkerStatus.textContent = `NEXT SPEECH IN ${remaining}s`;
  } else if (Date.now() >= talkerStatusUntil) {
    talkerStatus.textContent = "PRESS E OR SPEAK";
  }
}

function speak() {
  if (!isTalker || gamePhase !== "playing" || Date.now() < nextTalkAt) return;
  const lineId = Math.floor(Math.random() * talkerLines.length);
  if (!poseConnection.sendTalk(lineId)) {
    talkerStatus.textContent = "WAITING FOR WEBSOCKET";
    talkerStatusUntil = Date.now() + 1500;
    return;
  }
  nextTalkAt = Date.now() + 8000;
  talkerStatus.textContent = "SPEECH SENT";
  talkerStatusUntil = Date.now() + 1800;
  updateTalkerControls();
}

function showSpeech(talk) {
  activeSpeech = {
    lineId: talk.lineId,
    position: talk.position,
    expiresAt: performance.now() + talk.durationMs,
  };
  if (isTalker) {
    nextTalkAt = Date.now() + talk.durationMs + talk.cooldownMs;
    talkerStatus.textContent = "SPEECH SENT";
    talkerStatusUntil = Date.now() + 1800;
    updateTalkerControls();
  }
}

function updateSpeechBubble() {
  if (!activeSpeech || performance.now() >= activeSpeech.expiresAt) {
    activeSpeech = null;
    speechBubble.hidden = true;
    return;
  }

  const talker = astronauts.get("talker");
  const x = selectedRoleKey === "talker" ? player.x : talker?.position.x ?? activeSpeech.position.x;
  const z = selectedRoleKey === "talker" ? player.z : talker?.position.z ?? activeSpeech.position.z;
  const anchor = new THREE.Vector3(x, 2.8, z).project(camera);
  const { width, height } = mount.getBoundingClientRect();
  speechBubble.hidden = anchor.z < -1
    || anchor.z > 1
    || Math.abs(anchor.x) > 1
    || Math.abs(anchor.y) > 1;
  if (speechBubble.hidden) return;

  speechBubble.textContent = talkerLines[activeSpeech.lineId].space;
  speechBubble.style.left = `${(anchor.x + 1) * width / 2}px`;
  speechBubble.style.top = `${(1 - anchor.y) * height / 2}px`;
}

function setFighterChargeMessage(message, durationMs = 1800) {
  fighterChargeLabel.textContent = message;
  fighterStatusUntil = performance.now() + durationMs;
}

function releaseFighterCharge() {
  if (!isFighter || fighterChargeStartedAt === null) return;
  const heldMs = Math.min(60000, performance.now() - fighterChargeStartedAt);
  fighterChargeStartedAt = null;
  fighterChargeMeter.value = 0;
  if (!poseConnection.sendPunch(heldMs)) {
    setFighterChargeMessage("WAITING FOR WEBSOCKET");
    return;
  }
  setFighterChargeMessage(`PUNCH · ${punchDamageForCharge(heldMs)} HP`);
}

function cancelFighterCharge() {
  fighterChargeStartedAt = null;
  if (isFighter) {
    fighterChargeMeter.value = 0;
    setFighterChargeMessage("PUNCH CHARGE CANCELLED");
  }
}

function showRoundOutcome(outcome) {
  gamePhase = outcome;
  keys.clear();
  roundOutcome.hidden = false;
  roundOutcome.textContent = outcome === "monster-stopped"
    ? "THE MONSTER WAS STOPPED"
    : "THE MONSTER REACHED THE EXIT";
  updateShooterControls();
}

function updateShooterControls() {
  if (!isShooter) return;
  const remaining = Math.max(0, Math.ceil((nextShotAt - Date.now()) / 1000));
  fireButton.disabled = gamePhase !== "playing" || remaining > 0;
  fireButton.textContent = gamePhase === "lobby"
    ? "WAITING TO START"
    : gamePhase === "intro"
      ? "GAME STARTING"
      : remaining > 0 ? `RELOADING · ${remaining}s` : "FIRE LASER";
  if (gamePhase === "lobby" || gamePhase === "intro") {
    shooterStatus.textContent = "WAITING TO START";
  } else if (gamePhase !== "playing") {
    shooterStatus.textContent = "ROUND OVER";
  } else if (Date.now() >= shooterStatusUntil) {
    shooterStatus.textContent = "SPACE TO FIRE";
  }
}

function showLaserShot(shot) {
  const start = new THREE.Vector3(shot.origin.x, shot.origin.y, shot.origin.z);
  const end = new THREE.Vector3(shot.impact.x, shot.impact.y, shot.impact.z);
  const beamDirection = end.clone().sub(start);
  const beamLength = beamDirection.length();
  if (beamLength <= 0) return;

  const beamMaterial = new THREE.MeshBasicMaterial({
    color: laserColors[shot.color],
    transparent: true,
    opacity: 0.94,
  });
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.025, beamLength, 8),
    beamMaterial,
  );
  beam.position.copy(start).add(end).multiplyScalar(0.5);
  beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), beamDirection.normalize());
  scene.add(beam);

  const impactMaterial = new THREE.MeshBasicMaterial({
    color: laserColors[shot.color],
    transparent: true,
    opacity: 0.9,
  });
  const impactFlash = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), impactMaterial);
  impactFlash.position.copy(end);
  impactFlash.visible = shot.hit;
  scene.add(impactFlash);

  window.setTimeout(() => {
    scene.remove(beam, impactFlash);
    beam.geometry.dispose();
    beamMaterial.dispose();
    impactFlash.geometry.dispose();
    impactMaterial.dispose();
  }, 180);
}

function fireLaser() {
  if (!isShooter || gamePhase !== "playing" || Date.now() < nextShotAt) return;
  if (!poseConnection.sendShot()) {
    shooterStatus.textContent = "WAITING FOR WEBSOCKET";
    shooterStatusUntil = Date.now() + 1500;
    return;
  }

  nextShotAt = Date.now() + 5000;
  shooterStatusUntil = 0;
  updateShooterControls();
}

function playEndingSequence(lines) {
  if (endingStarted) return;
  endingStarted = true;
  window.clearTimeout(introTimer);
  gamePhase = "monster-stopped";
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

const selectedAstronaut = team.find(({ role }) => role === selectedRoleKey) ?? team[0];
const player = {
  x: selectedAstronaut.x,
  z: selectedAstronaut.z,
  yaw: Math.atan2(selectedAstronaut.x, selectedAstronaut.z - 6),
  pitch: 0,
};
camera.position.set(player.x, 1.68, player.z);
camera.rotation.set(player.pitch, player.yaw, 0);
let hasRemoteMonsterPose = false;
const monsterPoseBuffer = [];
const minimumMonsterInterpolationDelayMs = 50;
const maximumMonsterInterpolationDelayMs = 150;
let monsterInterpolationDelayMs = minimumMonsterInterpolationDelayMs;
let lastMonsterRenderAt = null;

function updateRemoteMonsterPose(now) {
  if (monsterPoseBuffer.length === 0) return;

  const latestPose = monsterPoseBuffer.at(-1);
  const elapsedMs = lastMonsterRenderAt === null
    ? 0
    : Math.min(now - lastMonsterRenderAt, 100);
  lastMonsterRenderAt = now;
  const requiredDelay = THREE.MathUtils.clamp(
    now - latestPose.receivedAt + 16,
    minimumMonsterInterpolationDelayMs,
    maximumMonsterInterpolationDelayMs,
  );
  if (requiredDelay > monsterInterpolationDelayMs) {
    monsterInterpolationDelayMs = requiredDelay;
  } else {
    monsterInterpolationDelayMs = Math.max(
      minimumMonsterInterpolationDelayMs,
      monsterInterpolationDelayMs - elapsedMs * 0.2,
    );
  }

  const renderTime = now - monsterInterpolationDelayMs;
  while (monsterPoseBuffer.length > 2 && monsterPoseBuffer[1].receivedAt <= renderTime) {
    monsterPoseBuffer.shift();
  }

  const from = monsterPoseBuffer[0];
  const to = monsterPoseBuffer[1] ?? from;
  const span = to.receivedAt - from.receivedAt;
  const progress = span > 0
    ? THREE.MathUtils.clamp((renderTime - from.receivedAt) / span, 0, 1)
    : 1;
  const yawDelta = Math.atan2(
    Math.sin(to.yaw - from.yaw),
    Math.cos(to.yaw - from.yaw),
  );

  monster.position.set(
    THREE.MathUtils.lerp(from.position.x, to.position.x, progress),
    0,
    THREE.MathUtils.lerp(from.position.z, to.position.z, progress),
  );
  monster.rotation.y = from.yaw + yawDelta * progress;
  monster.userData.head.rotation.x = THREE.MathUtils.lerp(from.pitch, to.pitch, progress);
  monster.userData.isMoving = progress < 0.5 ? from.moving : to.moving;
}

const poseConnection = connectPoseSocket(selectedRoleKey, {
  onLobbyState(state) {
    updateLobbyScreen(state);
  },
  onIntroStart: playIntro,
  onGameStarted() {
    window.clearTimeout(introTimer);
    gamePhase = "playing";
    keys.clear();
    introScreen.hidden = true;
    readyScreen.hidden = true;
    updateShooterControls();
    updateTalkerControls();
  },
  onGameReset: resetToLobby,
  onStartRejected(rejection) {
    lobbyMessage.textContent = rejection.reason === "not-ready"
      ? "The Monster must be connected before the game can start."
      : "The game has already started.";
  },
  onGameState(state) {
    healthMeter.max = state.maxHealth;
    healthMeter.value = state.health;
    healthValue.textContent = `${state.health.toLocaleString()} / ${state.maxHealth.toLocaleString()} HP`;
    gamePhase = state.phase;
    if (gamePhase === "monster-stopped") {
      playEndingSequence(endingSequences.receiver);
      return;
    }
    if (gamePhase === "monster-escaped") {
      showRoundOutcome(gamePhase);
    }
    updateShooterControls();
    updateTalkerControls();
  },
  onMonsterPose(pose) {
    hasRemoteMonsterPose = true;
    monsterPoseBuffer.push({ ...pose, receivedAt: performance.now() });
    if (monsterPoseBuffer.length > 10) monsterPoseBuffer.shift();
  },
  onPlayerPose(pose) {
    if (pose.role === selectedRoleKey) return;
    const astronaut = astronauts.get(pose.role);
    if (!astronaut) return;
    astronaut.position.set(pose.position.x, 0, pose.position.z);
    astronaut.rotation.y = pose.yaw;
    astronaut.userData.isMoving = pose.moving;
    astronaut.userData.isRecording = pose.recording;
    if (astronaut.userData.recordingLight) {
      astronaut.userData.recordingLight.emissiveIntensity = pose.recording ? 3 : 0;
      astronaut.userData.recordingLight.color.set(pose.recording ? 0xff263c : 0x19080b);
    }
  },
  onShotFired(shot) {
    showLaserShot(shot);
    nextShotAt = Date.now() + shot.reloadTimeMs;
    if (isShooter) {
      shooterStatus.textContent = shot.hit
        ? `HIT · -${shot.damage} HP`
        : "SHOT MISSED";
      shooterStatusUntil = Date.now() + 1800;
      updateShooterControls();
    }
  },
  onShotRejected(rejection) {
    if (rejection.reason === "reloading") {
      nextShotAt = Date.now() + rejection.retryAfterMs;
      shooterStatus.textContent = "RELOADING";
    } else if (rejection.reason === "not-ready") {
      nextShotAt = 0;
      shooterStatus.textContent = "WAITING FOR PLAYER SYNC";
    } else {
      shooterStatus.textContent = "ROUND OVER";
    }
    shooterStatusUntil = Date.now() + 1500;
    updateShooterControls();
  },
  onPunchFired(punch) {
    const fighter = astronauts.get("uncontrollable");
    if (fighter) fighter.userData.punchStartedAt = performance.now();
    if (fighterViewFists) fighterViewFists.userData.punchStartedAt = performance.now();
    if (isFighter) nextPunchAt = Date.now() + punch.reloadTimeMs;
  },
  onPunchResult(result) {
    if (!isFighter || result.hit) return;
    nextPunchAt = Date.now() + result.retryAfterMs;
    const status = result.reason === "out-of-range"
      ? "GET CLOSER TO THE MONSTER"
      : result.reason === "reloading"
        ? "PUNCH RELOADING"
        : result.reason === "not-ready"
          ? "WAITING FOR PLAYER SYNC"
          : "ROUND OVER";
    setFighterChargeMessage(status);
  },
  onTalkFired(talk) {
    showSpeech(talk);
  },
  onTalkRejected(rejection) {
    if (!isTalker) return;
    nextTalkAt = Date.now() + rejection.retryAfterMs;
    talkerStatus.textContent = rejection.reason === "cooldown"
      ? "SPEECH COOLDOWN"
      : rejection.reason === "not-ready"
        ? "WAITING FOR PLAYER SYNC"
        : "ROUND OVER";
    talkerStatusUntil = Date.now() + 1800;
    updateTalkerControls();
  },
  onRoundOver(result) {
    if (result.outcome === "monster-stopped") {
      playEndingSequence(endingSequences.receiver);
      return;
    }
    showRoundOutcome(result.outcome);
    updateTalkerControls();
  },
  onStatus(status) {
    const messages = {
      connecting: "Connecting to WebSocket…",
      connected: "WebSocket connected",
      "role-taken": "This role is already taken. Return to role selection.",
      error: "WebSocket error",
      offline: "WebSocket offline · local monster preview",
    };
    connectionStatus.textContent = messages[status] ?? status;
  },
});
const movementSpeed = movementSpeeds.receiver;
let isRecording = false;
let dragging = false;
let previousPointer = null;

function setRecording(value) {
  if (!isRecorder || (value && gamePhase !== "playing")) return;
  isRecording = value;
  recordingIndicator.hidden = !value;
  recordingState.textContent = value ? "REC" : "STANDBY";
  viewfinder.dataset.recording = String(value);
}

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

fireButton.addEventListener("click", fireLaser);
talkerSpeakButton.addEventListener("click", speak);

renderer.domElement.addEventListener("pointerdown", (event) => {
  if (event.button === 0) setRecording(true);
  if (event.button === 0 && isFighter && gamePhase === "playing" && Date.now() >= nextPunchAt) {
    fighterChargeStartedAt = performance.now();
  }
  dragging = true;
  previousPointer = { x: event.clientX, y: event.clientY };
  renderer.domElement.setPointerCapture(event.pointerId);
});

document.addEventListener("pointerup", () => {
  setRecording(false);
  releaseFighterCharge();
  dragging = false;
  previousPointer = null;
});

document.addEventListener("pointercancel", () => {
  setRecording(false);
  cancelFighterCharge();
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
  if (event.code === "KeyE" && isTalker) {
    event.preventDefault();
    if (!event.repeat) speak();
    return;
  }

  if (event.code === "Space" && isShooter) {
    event.preventDefault();
    if (!event.repeat) fireLaser();
    return;
  }

  if (gamePhase !== "playing") return;

  const key = event.key.toLowerCase();
  if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) {
    event.preventDefault();
    keys.add(key);
  }
});

document.addEventListener("keyup", (event) => keys.delete(event.key.toLowerCase()));
window.addEventListener("blur", () => {
  keys.clear();
  setRecording(false);
  cancelFighterCharge();
});
new ResizeObserver(resize).observe(mount);
resize();

const clock = new THREE.Clock();
let lastShooterHudUpdate = 0;
function animate() {
  const delta = Math.min(clock.getDelta(), 0.05);
  const isPlaying = gamePhase === "playing";
  const forward = isPlaying
    ? Number(keys.has("w") || keys.has("arrowup")) - Number(keys.has("s") || keys.has("arrowdown"))
    : 0;
  const strafe = isPlaying
    ? Number(keys.has("d") || keys.has("arrowright")) - Number(keys.has("a") || keys.has("arrowleft"))
    : 0;
  const length = Math.hypot(forward, strafe) || 1;
  player.x += (Math.cos(player.yaw) * strafe - Math.sin(player.yaw) * forward) / length * movementSpeed * delta;
  player.z += (-Math.sin(player.yaw) * strafe - Math.cos(player.yaw) * forward) / length * movementSpeed * delta;
  player.x = THREE.MathUtils.clamp(player.x, -4.85, 4.85);
  player.z = THREE.MathUtils.clamp(player.z, -130.5, 13.2);
  camera.position.set(player.x, 1.68, player.z);

  const time = clock.elapsedTime;
  if (time - lastShooterHudUpdate >= 0.1) {
    updateShooterControls();
    updateFighterCharge();
    updateTalkerControls();
    lastShooterHudUpdate = time;
  }
  if (!hasRemoteMonsterPose) {
    monster.position.z = 6 + Math.min(time * movementSpeeds.monster, 3);
    monster.userData.isMoving = true;
  } else {
    updateRemoteMonsterPose(performance.now());
  }
  monsterLight.position.set(monster.position.x, 2.3, monster.position.z);
  astronauts.forEach((astronaut) => animateWalking(astronaut, delta));
  animateWalking(monster, delta);
  animateFighterViewFists();
  camera.updateMatrixWorld();
  updateSpeechBubble();

  if (isPlaying && time - lastPoseSentAt >= 0.05) {
    poseConnection.sendPlayerPose({
      position: { x: player.x, z: player.z },
      yaw: player.yaw,
      pitch: player.pitch,
      moving: forward !== 0 || strafe !== 0,
      recording: isRecording,
    });
    lastPoseSentAt = time;
  }

  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

let lastPoseSentAt = 0;
animate();
