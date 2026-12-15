import * as THREE from "https://esm.sh/three@0.170.0";
import { connectPoseSocket } from "./network.js";
import { playerRoles } from "./players.js";

const mount = document.querySelector("#scene");
const connectionStatus = document.querySelector("#connection-status");
const params = new URLSearchParams(window.location.search);
const roleKey = params.get("role");
const selectedRoleKey = playerRoles[roleKey] ? roleKey : "recorder";
const selectedRole = playerRoles[selectedRoleKey];
document.querySelector(".scene-role").textContent = selectedRole.name;
document.title = `${selectedRole.name} - Space Encounter`;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x030611);
scene.fog = new THREE.FogExp2(0x030611, 0.0015);

const camera = new THREE.PerspectiveCamera(74, 1, 0.1, 240);
camera.rotation.order = "YXZ";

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

function addAstronaut(x, z, suitColor, isSelected) {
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

  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.46, 3, 8), suit);
    arm.position.set(side * 0.42, 1.15, 0);
    arm.rotation.z = side * -0.12;
    arm.castShadow = true;
    group.add(arm);
    limbs.arms.push(arm);

    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), materials.glove);
    glove.position.set(side * 0.45, 0.78, -0.02);
    group.add(glove);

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
  return group;
}

function addMonster() {
  const group = new THREE.Group();
  group.position.set(0, 0, 6);
  group.rotation.y = Math.PI;
  group.scale.setScalar(1.4);
  scene.add(group);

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

  return group;
}

function animateWalking(group, delta) {
  const limbs = group.userData.limbs;
  const phase = (group.userData.walkPhase ?? 0) + delta * 8;
  const stride = group.userData.isMoving ? 0.3 : 0;
  group.userData.walkPhase = phase;

  limbs.legs.forEach((leg, index) => {
    leg.rotation.x = Math.sin(phase + index * Math.PI) * stride;
  });
  limbs.arms.forEach((arm, index) => {
    arm.rotation.x = Math.sin(phase + index * Math.PI + Math.PI) * stride * 0.6;
  });
}

addSpace();
const team = [
  ...Object.entries(playerRoles).map(([role, player]) => ({ role, ...player })),
];
const astronauts = new Map(team.map(({ role, x, z, color }) => [
  role,
  addAstronaut(x, z, color, role === selectedRoleKey),
]));
const monster = addMonster();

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
const poseConnection = connectPoseSocket(selectedRoleKey, {
  onMonsterPose(pose) {
    hasRemoteMonsterPose = true;
    monster.position.set(pose.position.x, 0, pose.position.z);
    monster.rotation.y = pose.yaw + Math.PI;
    monster.userData.head.rotation.x = pose.pitch;
  },
  onPlayerPose(pose) {
    if (pose.role === selectedRoleKey) return;
    const astronaut = astronauts.get(pose.role);
    if (!astronaut) return;
    astronaut.position.set(pose.position.x, 0, pose.position.z);
    astronaut.rotation.y = pose.yaw;
    astronaut.userData.isMoving = pose.moving;
  },
  onStatus(status) {
    const messages = {
      connecting: "Connecting to WebSocket…",
      connected: "WebSocket connected",
      error: "WebSocket error",
      offline: "WebSocket offline · local monster preview",
    };
    connectionStatus.textContent = messages[status] ?? status;
  },
});
const keys = new Set();
const movementSpeed = 0.82;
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
  const key = event.key.toLowerCase();
  if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) {
    event.preventDefault();
    keys.add(key);
  }
});

document.addEventListener("keyup", (event) => keys.delete(event.key.toLowerCase()));
window.addEventListener("blur", () => keys.clear());
new ResizeObserver(resize).observe(mount);
resize();

const clock = new THREE.Clock();
function animate() {
  const delta = Math.min(clock.getDelta(), 0.05);
  const forward = Number(keys.has("w") || keys.has("arrowup")) - Number(keys.has("s") || keys.has("arrowdown"));
  const strafe = Number(keys.has("d") || keys.has("arrowright")) - Number(keys.has("a") || keys.has("arrowleft"));
  const length = Math.hypot(forward, strafe) || 1;
  player.x += (Math.cos(player.yaw) * strafe - Math.sin(player.yaw) * forward) / length * movementSpeed * delta;
  player.z += (-Math.sin(player.yaw) * strafe - Math.cos(player.yaw) * forward) / length * movementSpeed * delta;
  player.x = THREE.MathUtils.clamp(player.x, -4.85, 4.85);
  player.z = THREE.MathUtils.clamp(player.z, -130.5, 13.2);
  camera.position.set(player.x, 1.68, player.z);

  const time = clock.elapsedTime;
  if (!hasRemoteMonsterPose) {
    monster.position.z = 6 + Math.min(time * 0.12, 3);
  }
  monsterLight.position.set(monster.position.x, 2.3, monster.position.z);
  astronauts.forEach((astronaut) => animateWalking(astronaut, delta));
  monster.children.forEach((part) => {
    if (part.geometry?.type === "CapsuleGeometry" && part.position.y < 0.7) {
      part.rotation.x = Math.sin(time * 1.5) * 0.11;
    }
  });

  if (time - lastPoseSentAt >= 0.05) {
    poseConnection.sendPlayerPose({
      position: { x: player.x, z: player.z },
      yaw: player.yaw,
      pitch: player.pitch,
      moving: forward !== 0 || strafe !== 0,
    });
    lastPoseSentAt = time;
  }

  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

let lastPoseSentAt = 0;
animate();
