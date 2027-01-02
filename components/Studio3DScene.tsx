"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { ActiveRoomId, RoomId, StudioCounts } from "@/lib/studio-types";

interface Studio3DSceneProps {
  activeRoom: RoomId;
  onSelectRoom: (room: ActiveRoomId) => void;
  counts: StudioCounts;
  onWebGLUnavailable?: () => void;
}

interface CameraPreset {
  pos: [number, number, number];
  target: [number, number, number];
}

const ROOM_PRESETS: Record<RoomId, CameraPreset> = {
  overview: { pos: [0, 10.6, 12.6], target: [0, 0.4, 0.1] },
  ads: { pos: [-4.4, 4.9, 6.2], target: [-4.4, 0.9, -0.1] },
  viral: { pos: [0, 4.9, 6.3], target: [0, 0.9, -0.1] },
  control: { pos: [4.4, 4.9, 6.2], target: [4.4, 0.9, -0.1] },
};

const ROOM_LABEL_ANCHORS: Record<ActiveRoomId, THREE.Vector3> = {
  ads: new THREE.Vector3(-4.4, 3.15, -0.2),
  viral: new THREE.Vector3(0, 3.15, -0.2),
  control: new THREE.Vector3(4.4, 3.15, -0.2),
};

function tagRoom(obj: THREE.Object3D, roomId: ActiveRoomId) {
  obj.userData.roomId = roomId;
  obj.traverse((child) => {
    child.userData.roomId = roomId;
  });
}

function findRoomId(obj: THREE.Object3D | null): ActiveRoomId | null {
  let curr: THREE.Object3D | null = obj;
  while (curr) {
    const id = curr.userData?.roomId;
    if (id === "ads" || id === "viral" || id === "control") {
      return id;
    }
    curr = curr.parent;
  }
  return null;
}

export default function Studio3DScene({
  activeRoom,
  onSelectRoom,
  counts,
  onWebGLUnavailable,
}: Studio3DSceneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const labelRefs = useRef<Record<ActiveRoomId, HTMLButtonElement | null>>({
    ads: null,
    viral: null,
    control: null,
  });

  // Mutable refs so the Three.js loop reads latest React state without re-creating the scene
  const activeRoomRef = useRef<RoomId>(activeRoom);
  const onSelectRoomRef = useRef(onSelectRoom);
  const onWebGLUnavailableRef = useRef(onWebGLUnavailable);
  const tweenTargetPosRef = useRef<THREE.Vector3 | null>(null);
  const tweenTargetLookRef = useRef<THREE.Vector3 | null>(null);
  const highlightMeshesRef = useRef<Record<ActiveRoomId, THREE.Mesh | null>>({
    ads: null,
    viral: null,
    control: null,
  });

  useEffect(() => {
    onSelectRoomRef.current = onSelectRoom;
  }, [onSelectRoom]);

  useEffect(() => {
    onWebGLUnavailableRef.current = onWebGLUnavailable;
  }, [onWebGLUnavailable]);

  // Trigger smooth camera tween whenever activeRoom changes
  useEffect(() => {
    activeRoomRef.current = activeRoom;
    const container = containerRef.current;
    const isPortrait =
      container && container.clientHeight > 0
        ? container.clientWidth / container.clientHeight < 0.85
        : false;

    const preset = ROOM_PRESETS[activeRoom];
    const [px, py, pz] = preset.pos;
    const [tx, ty, tz] = preset.target;

    // Pull overview slightly back on narrow portrait phones so all 3 rooms stay framed
    const zoomScale = activeRoom === "overview" && isPortrait ? 1.38 : 1;
    tweenTargetPosRef.current = new THREE.Vector3(
      px * zoomScale,
      py * zoomScale,
      pz * zoomScale
    );
    tweenTargetLookRef.current = new THREE.Vector3(tx, ty, tz);
  }, [activeRoom]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Quick WebGL support check
    let renderer: THREE.WebGLRenderer;
    try {
      const testCanvas = document.createElement("canvas");
      const gl =
        testCanvas.getContext("webgl2") || testCanvas.getContext("webgl");
      if (!gl) {
        onWebGLUnavailableRef.current?.();
        return;
      }

      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
      });
    } catch {
      onWebGLUnavailableRef.current?.();
      return;
    }

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.setAttribute(
      "aria-label",
      "Interactive 3D architectural studio floorplan"
    );

    container.appendChild(renderer.domElement);

    // Scene & Atmosphere (Obsidian-Slate Architectural Luxury)
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#090c11");
    scene.fog = new THREE.FogExp2("#090c11", 0.022);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    const isPortraitInit = width / height < 0.85;
    const initPreset = ROOM_PRESETS[activeRoomRef.current];
    const initScale =
      activeRoomRef.current === "overview" && isPortraitInit ? 1.38 : 1;
    camera.position.set(
      initPreset.pos[0] * initScale,
      initPreset.pos[1] * initScale,
      initPreset.pos[2] * initScale
    );

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...initPreset.target);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minPolarAngle = 0.22;
    controls.maxPolarAngle = Math.PI / 2.22; // Never clip under the floor
    controls.minDistance = 4.2;
    controls.maxDistance = 24;
    controls.enablePan = true;
    controls.panSpeed = 0.65;
    controls.rotateSpeed = 0.72;
    controls.zoomSpeed = 0.85;
    controls.update();

    // Stop camera tween immediately if user manually grabs the view
    const handleControlStart = () => {
      tweenTargetPosRef.current = null;
      tweenTargetLookRef.current = null;
    };
    controls.addEventListener("start", handleControlStart);

    // ─── Lighting Rig ─────────────────────────────────────────
    const hemiLight = new THREE.HemisphereLight("#f5efe6", "#161b24", 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight("#fff4e0", 1.35);
    keyLight.position.set(9, 14, 10);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 36;
    const d = 10;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight("#7aa2c4", 0.45);
    rimLight.position.set(-10, 8, -8);
    scene.add(rimLight);

    // ─── Shared Architectural Materials ───────────────────────
    const matPlinth = new THREE.MeshStandardMaterial({
      color: "#12161f",
      roughness: 0.78,
      metalness: 0.15,
    });
    const matGold = new THREE.MeshStandardMaterial({
      color: "#d4af73",
      roughness: 0.32,
      metalness: 0.82,
    });
    const matWalnut = new THREE.MeshStandardMaterial({
      color: "#5c402d",
      roughness: 0.62,
      metalness: 0.08,
    });
    const matWalnutDark = new THREE.MeshStandardMaterial({
      color: "#3d2a1e",
      roughness: 0.55,
      metalness: 0.1,
    });
    const matCreamFloor = new THREE.MeshStandardMaterial({
      color: "#dfd5c5",
      roughness: 0.72,
      metalness: 0.04,
    });
    const matWallExterior = new THREE.MeshStandardMaterial({
      color: "#1c222d",
      roughness: 0.85,
      metalness: 0.08,
    });
    const matWallInterior = new THREE.MeshStandardMaterial({
      color: "#252b36",
      roughness: 0.82,
      metalness: 0.05,
    });
    const matGlass = new THREE.MeshStandardMaterial({
      color: "#a8c5d9",
      transparent: true,
      opacity: 0.22,
      roughness: 0.1,
      metalness: 0.2,
    });
    const matCharcoal = new THREE.MeshStandardMaterial({
      color: "#181c23",
      roughness: 0.48,
      metalness: 0.35,
    });
    const matFabric = new THREE.MeshStandardMaterial({
      color: "#333a47",
      roughness: 0.9,
      metalness: 0.02,
    });
    const matAmberGlow = new THREE.MeshStandardMaterial({
      color: "#f5b855",
      emissive: "#f59e0b",
      emissiveIntensity: 1.45,
      roughness: 0.25,
    });
    const matEmeraldGlow = new THREE.MeshStandardMaterial({
      color: "#5eead4",
      emissive: "#10b981",
      emissiveIntensity: 1.35,
      roughness: 0.25,
    });
    const matGoldGlow = new THREE.MeshStandardMaterial({
      color: "#fde68a",
      emissive: "#d4af73",
      emissiveIntensity: 1.3,
      roughness: 0.25,
    });
    const matSoftWhiteGlow = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      emissive: "#e6fff5",
      emissiveIntensity: 1.7,
      roughness: 0.2,
    });

    // ─── Studio Plinth & Outer Architectural Shell ────────────
    const studioRoot = new THREE.Group();
    scene.add(studioRoot);

    // Subtle ground grid ring / platform
    const groundDisk = new THREE.Mesh(
      new THREE.CylinderGeometry(13.5, 14, 0.12, 48),
      new THREE.MeshStandardMaterial({
        color: "#0c1017",
        roughness: 0.95,
        metalness: 0.05,
      })
    );
    groundDisk.position.y = -0.42;
    groundDisk.receiveShadow = true;
    studioRoot.add(groundDisk);

    // Main architectural base slab (13.4 x 7.4)
    const baseSlab = new THREE.Mesh(
      new THREE.BoxGeometry(13.6, 0.42, 7.6),
      matPlinth
    );
    baseSlab.position.y = -0.18;
    baseSlab.receiveShadow = true;
    studioRoot.add(baseSlab);

    // Brushed gold perimeter trim
    const goldTrim = new THREE.Mesh(
      new THREE.BoxGeometry(13.72, 0.06, 7.72),
      matGold
    );
    goldTrim.position.y = -0.35;
    studioRoot.add(goldTrim);

    // Shared back wall (cutaway height 2.8)
    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(13.4, 2.8, 0.22),
      matWallExterior
    );
    backWall.position.set(0, 1.4, -3.55);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    studioRoot.add(backWall);

    // Back wall top gold cap rail
    const backCap = new THREE.Mesh(
      new THREE.BoxGeometry(13.48, 0.05, 0.28),
      matGold
    );
    backCap.position.set(0, 2.82, -3.55);
    studioRoot.add(backCap);

    // Left outer wall (stepped cutaway)
    const leftWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 2.8, 7.2),
      matWallExterior
    );
    leftWall.position.set(-6.6, 1.4, -0.05);
    leftWall.castShadow = true;
    leftWall.receiveShadow = true;
    studioRoot.add(leftWall);

    // Right outer wall
    const rightWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 2.8, 7.2),
      matWallExterior
    );
    rightWall.position.set(6.6, 1.4, -0.05);
    rightWall.castShadow = true;
    rightWall.receiveShadow = true;
    studioRoot.add(rightWall);

    // Front low architectural sill walls (gives cutaway interior clarity)
    const frontSill = new THREE.Mesh(
      new THREE.BoxGeometry(13.4, 0.22, 0.16),
      matWallInterior
    );
    frontSill.position.set(0, 0.14, 3.55);
    studioRoot.add(frontSill);

    // ─── Glass Partitions Separating the 3 Rooms ──────────────
    const partitionXs = [-2.2, 2.2];
    for (const px of partitionXs) {
      const glassPane = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 2.4, 5.2),
        matGlass
      );
      glassPane.position.set(px, 1.25, -0.95);
      studioRoot.add(glassPane);

      // Brushed gold vertical mullions
      for (const mz of [-3.45, -0.95, 1.6]) {
        const mullion = new THREE.Mesh(
          new THREE.BoxGeometry(0.09, 2.55, 0.09),
          matGold
        );
        mullion.position.set(px, 1.3, mz);
        studioRoot.add(mullion);
      }

      // Top rail
      const topRail = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.08, 5.2),
        matGold
      );
      topRail.position.set(px, 2.55, -0.95);
      studioRoot.add(topRail);
    }

    // Helper to create a subtle selection highlight frame on each room floor
    function createRoomHighlight(
      roomId: ActiveRoomId,
      cx: number,
      w: number,
      dLen: number,
      colorHex: string
    ) {
      const highlightMat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
      });
      const ringGeo = new THREE.RingGeometry(1, 1.06, 4);
      ringGeo.rotateZ(Math.PI / 4);
      ringGeo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(ringGeo, highlightMat);
      mesh.scale.set(w * 0.68, 1, dLen * 0.68);
      mesh.position.set(cx, 0.075, 0.0);
      studioRoot.add(mesh);
      highlightMeshesRef.current[roomId] = mesh;
    }

    // ═══════════════════════════════════════════════════════════
    // ROOM 1 — ADS SPY WAR ROOM (Left: x = -4.4)
    // ═══════════════════════════════════════════════════════════
    const adsRoom = new THREE.Group();
    adsRoom.position.set(-4.4, 0, 0);
    studioRoot.add(adsRoom);

    // Warm walnut floor
    const adsFloor = new THREE.Mesh(
      new THREE.BoxGeometry(4.24, 0.06, 6.95),
      matWalnut
    );
    adsFloor.position.set(0, 0.04, 0);
    adsFloor.receiveShadow = true;
    adsRoom.add(adsFloor);

    // Accent dark rug
    const adsRug = new THREE.Mesh(
      new THREE.BoxGeometry(2.8, 0.02, 3.2),
      matFabric
    );
    adsRug.position.set(0, 0.08, 0.4);
    adsRug.receiveShadow = true;
    adsRoom.add(adsRug);

    // Sleek executive desk
    const adsDeskTop = new THREE.Mesh(
      new THREE.BoxGeometry(2.5, 0.1, 1.15),
      matWalnutDark
    );
    adsDeskTop.position.set(0, 0.82, 0.3);
    adsDeskTop.castShadow = true;
    adsDeskTop.receiveShadow = true;
    adsRoom.add(adsDeskTop);

    for (const lx of [-1.1, 1.1]) {
      for (const lz of [-0.42, 0.42]) {
        const leg = new THREE.Mesh(
          new THREE.CylinderGeometry(0.035, 0.035, 0.78, 8),
          matGold
        );
        leg.position.set(lx, 0.42, 0.3 + lz);
        adsRoom.add(leg);
      }
    }

    // Ergonomic minimal chair
    const adsChairSeat = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.1, 0.65),
      matCharcoal
    );
    adsChairSeat.position.set(0, 0.52, 1.32);
    adsChairSeat.castShadow = true;
    adsRoom.add(adsChairSeat);

    const adsChairBack = new THREE.Mesh(
      new THREE.BoxGeometry(0.66, 0.72, 0.1),
      matCharcoal
    );
    adsChairBack.position.set(0, 0.9, 1.62);
    adsChairBack.castShadow = true;
    adsRoom.add(adsChairBack);

    const adsChairStem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.045, 0.44, 8),
      matGold
    );
    adsChairStem.position.set(0, 0.28, 1.32);
    adsRoom.add(adsChairStem);

    // Glowing multi-screen analytics wall on back wall
    const wallScreenGroup = new THREE.Group();
    wallScreenGroup.position.set(0, 1.68, -3.38);
    adsRoom.add(wallScreenGroup);

    const screenOffsets = [-1.05, 0, 1.05];
    screenOffsets.forEach((sx, idx) => {
      const bezel = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.78, 0.06),
        matCharcoal
      );
      bezel.position.set(sx, 0, 0);
      wallScreenGroup.add(bezel);

      // Glowing analytics bars inside each screen
      const barHeights = idx === 1 ? [0.22, 0.42, 0.31, 0.52] : [0.35, 0.2, 0.44];
      barHeights.forEach((bh, bIdx) => {
        const bar = new THREE.Mesh(
          new THREE.BoxGeometry(0.11, bh, 0.03),
          bIdx % 2 === 0 ? matAmberGlow : matGoldGlow
        );
        const startX = -((barHeights.length - 1) * 0.18) / 2;
        bar.position.set(sx + startX + bIdx * 0.18, -0.28 + bh / 2, 0.04);
        wallScreenGroup.add(bar);
      });
    });

    // Warm amber desk lamp
    const lampBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.16, 0.04, 14),
      matGold
    );
    lampBase.position.set(-0.92, 0.89, 0.12);
    adsRoom.add(lampBase);

    const lampStem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 0.48, 8),
      matGold
    );
    lampStem.position.set(-0.92, 1.13, 0.12);
    adsRoom.add(lampStem);

    const lampShade = new THREE.Mesh(
      new THREE.ConeGeometry(0.2, 0.22, 16),
      matAmberGlow
    );
    lampShade.position.set(-0.88, 1.38, 0.15);
    adsRoom.add(lampShade);

    const adsLampLight = new THREE.PointLight("#f5a623", 2.2, 5.5, 2);
    adsLampLight.position.set(-0.85, 1.55, 0.2);
    adsRoom.add(adsLampLight);

    // Animated pulse indicator showing live ads signal
    const adsPulseRing = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.3, 24),
      new THREE.MeshBasicMaterial({
        color: "#f59e0b",
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
      })
    );
    adsPulseRing.rotation.x = -Math.PI / 2;
    adsPulseRing.position.set(0.72, 0.88, 0.25);
    adsRoom.add(adsPulseRing);

    const adsPulseOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 14, 14),
      matAmberGlow
    );
    adsPulseOrb.position.set(0.72, 1.05, 0.25);
    adsRoom.add(adsPulseOrb);

    // Invisible hit box for reliable tapping
    const adsHitBox = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 2.7, 6.9),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    adsHitBox.position.set(0, 1.35, 0);
    adsRoom.add(adsHitBox);
    tagRoom(adsRoom, "ads");
    createRoomHighlight("ads", -4.4, 4.1, 6.8, "#f59e0b");

    // ═══════════════════════════════════════════════════════════
    // ROOM 2 — VIRAL CONTENT STUDIO (Center: x = 0)
    // ═══════════════════════════════════════════════════════════
    const viralRoom = new THREE.Group();
    viralRoom.position.set(0, 0, 0);
    studioRoot.add(viralRoom);

    // Warm cream studio limestone floor
    const viralFloor = new THREE.Mesh(
      new THREE.BoxGeometry(4.24, 0.06, 6.95),
      matCreamFloor
    );
    viralFloor.position.set(0, 0.04, 0);
    viralFloor.receiveShadow = true;
    viralRoom.add(viralFloor);

    // Softbox ring light on tripod
    const ringStand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.04, 1.55, 8),
      matCharcoal
    );
    ringStand.position.set(-1.1, 0.84, -0.4);
    viralRoom.add(ringStand);

    const ringLightMesh = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.055, 12, 28),
      matSoftWhiteGlow
    );
    ringLightMesh.position.set(-1.1, 1.82, -0.4);
    ringLightMesh.rotation.y = 0.45;
    viralRoom.add(ringLightMesh);

    // Camera on tripod
    const tripodHub = new THREE.Vector3(0.1, 1.25, 0.85);
    const legAngles = [0, (2 * Math.PI) / 3, (4 * Math.PI) / 3];
    legAngles.forEach((ang) => {
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.02, 1.32, 6),
        matCharcoal
      );
      leg.position.set(
        tripodHub.x + Math.cos(ang) * 0.24,
        0.64,
        tripodHub.z + Math.sin(ang) * 0.24
      );
      leg.rotation.z = Math.cos(ang) * 0.24;
      leg.rotation.x = -Math.sin(ang) * 0.24;
      viralRoom.add(leg);
    });

    const camBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.26, 0.46),
      matCharcoal
    );
    camBody.position.set(tripodHub.x, tripodHub.y + 0.12, tripodHub.z);
    camBody.castShadow = true;
    viralRoom.add(camBody);

    const camLens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.11, 0.26, 14),
      matGold
    );
    camLens.rotation.x = Math.PI / 2;
    camLens.position.set(tripodHub.x, tripodHub.y + 0.12, tripodHub.z - 0.3);
    viralRoom.add(camLens);

    // Glowing moodboard frames on back wall
    const frameXs = [-1.05, 0, 1.05];
    frameXs.forEach((fx, idx) => {
      const outer = new THREE.Mesh(
        new THREE.BoxGeometry(0.84, 1.1, 0.06),
        matGold
      );
      outer.position.set(fx, 1.65, -3.38);
      viralRoom.add(outer);

      const art = new THREE.Mesh(
        new THREE.BoxGeometry(0.72, 0.96, 0.04),
        idx === 1 ? matEmeraldGlow : matWallInterior
      );
      art.position.set(fx, 1.65, -3.35);
      viralRoom.add(art);
    });

    // Editing desk along right side of viral room
    const editDesk = new THREE.Mesh(
      new THREE.BoxGeometry(0.92, 0.09, 2.05),
      matWalnut
    );
    editDesk.position.set(1.38, 0.8, -0.35);
    editDesk.castShadow = true;
    viralRoom.add(editDesk);

    const editMonitor = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.46, 0.95),
      matCharcoal
    );
    editMonitor.position.set(1.62, 1.16, -0.35);
    viralRoom.add(editMonitor);

    const editScreen = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.38, 0.86),
      matEmeraldGlow
    );
    editScreen.position.set(1.58, 1.16, -0.35);
    viralRoom.add(editScreen);

    // Potted architectural plant
    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.2, 0.48, 14),
      new THREE.MeshStandardMaterial({ color: "#b58b68", roughness: 0.78 })
    );
    pot.position.set(-1.45, 0.3, 2.2);
    pot.castShadow = true;
    viralRoom.add(pot);

    const foliageMat = new THREE.MeshStandardMaterial({
      color: "#1c5e47",
      roughness: 0.72,
    });
    for (let i = 0; i < 4; i++) {
      const leaf = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.24 - i * 0.025, 0),
        foliageMat
      );
      leaf.position.set(
        -1.45 + Math.cos(i * 1.6) * 0.14,
        0.72 + i * 0.14,
        2.2 + Math.sin(i * 1.6) * 0.14
      );
      leaf.castShadow = true;
      viralRoom.add(leaf);
    }

    // Soft emerald accent light
    const viralAccentLight = new THREE.PointLight("#34d399", 2.0, 6, 2);
    viralAccentLight.position.set(0, 2.1, -1.5);
    viralRoom.add(viralAccentLight);

    const viralHitBox = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 2.7, 6.9),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    viralHitBox.position.set(0, 1.35, 0);
    viralRoom.add(viralHitBox);
    tagRoom(viralRoom, "viral");
    createRoomHighlight("viral", 0, 4.1, 6.8, "#10b981");

    // ═══════════════════════════════════════════════════════════
    // ROOM 3 — STRATEGY & AUTO-PILOT CONTROL ROOM (Right: x = +4.4)
    // ═══════════════════════════════════════════════════════════
    const controlRoom = new THREE.Group();
    controlRoom.position.set(4.4, 0, 0);
    studioRoot.add(controlRoom);

    // Warm walnut floor with dark architectural inset
    const controlFloor = new THREE.Mesh(
      new THREE.BoxGeometry(4.24, 0.06, 6.95),
      matWalnut
    );
    controlFloor.position.set(0, 0.04, 0);
    controlFloor.receiveShadow = true;
    controlRoom.add(controlFloor);

    // Glass conference table
    const tableFrame = new THREE.Mesh(
      new THREE.BoxGeometry(2.15, 0.06, 1.25),
      matGold
    );
    tableFrame.position.set(-0.2, 0.78, 0.55);
    controlRoom.add(tableFrame);

    const tableGlass = new THREE.Mesh(
      new THREE.BoxGeometry(2.08, 0.05, 1.18),
      matGlass
    );
    tableGlass.position.set(-0.2, 0.82, 0.55);
    controlRoom.add(tableGlass);

    for (const tx of [-1.15, 0.75]) {
      for (const tz of [-0.02, 1.12]) {
        const tLeg = new THREE.Mesh(
          new THREE.CylinderGeometry(0.032, 0.032, 0.74, 8),
          matGold
        );
        tLeg.position.set(tx, 0.4, tz);
        controlRoom.add(tLeg);
      }
    }

    // 4 minimalist conference chairs
    const chairCoords: [number, number][] = [
      [-0.75, -0.32],
      [0.35, -0.32],
      [-0.75, 1.42],
      [0.35, 1.42],
    ];
    chairCoords.forEach(([cx, cz]) => {
      const seat = new THREE.Mesh(
        new THREE.BoxGeometry(0.52, 0.08, 0.5),
        matFabric
      );
      seat.position.set(cx, 0.48, cz);
      controlRoom.add(seat);
    });

    // Glowing holographic strategy board on back wall
    const holoFrame = new THREE.Mesh(
      new THREE.BoxGeometry(2.3, 1.15, 0.08),
      matCharcoal
    );
    holoFrame.position.set(-0.35, 1.68, -3.38);
    controlRoom.add(holoFrame);

    const holoScreen = new THREE.Mesh(
      new THREE.BoxGeometry(2.14, 0.98, 0.04),
      new THREE.MeshStandardMaterial({
        color: "#1b2433",
        emissive: "#d4af73",
        emissiveIntensity: 0.42,
        roughness: 0.2,
      })
    );
    holoScreen.position.set(-0.35, 1.68, -3.34);
    controlRoom.add(holoScreen);

    // Holographic gold node line
    const holoBar = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.06, 0.05),
      matGoldGlow
    );
    holoBar.position.set(-0.35, 1.72, -3.3);
    controlRoom.add(holoBar);

    // Sunday Auto-Pilot server console in back-right corner
    const serverRack = new THREE.Mesh(
      new THREE.BoxGeometry(0.75, 1.9, 0.72),
      matCharcoal
    );
    serverRack.position.set(1.45, 1.0, -2.7);
    serverRack.castShadow = true;
    controlRoom.add(serverRack);

    const serverLeds: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const led = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.05, 0.04),
        i % 2 === 0 ? matEmeraldGlow : matGoldGlow
      );
      led.position.set(1.45, 1.55 - i * 0.28, -2.33);
      controlRoom.add(led);
      serverLeds.push(led);
    }

    // Warm gold architectural accent light
    const controlGoldLight = new THREE.PointLight("#e7c37c", 2.1, 6, 2);
    controlGoldLight.position.set(-0.2, 2.25, 0.2);
    controlRoom.add(controlGoldLight);

    const controlHitBox = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 2.7, 6.9),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    controlHitBox.position.set(0, 1.35, 0);
    controlRoom.add(controlHitBox);
    tagRoom(controlRoom, "control");
    createRoomHighlight("control", 4.4, 4.1, 6.8, "#d4af73");

    // ─── Raycasting (Tap vs Drag Discrimination) ──────────────
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let pointerDownInfo: { x: number; y: number; time: number } | null = null;
    let hoveredRoom: ActiveRoomId | null = null;

    const getIntersectedRoom = (clientX: number, clientY: number): ActiveRoomId | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(
        [adsRoom, viralRoom, controlRoom],
        true
      );
      for (const hit of hits) {
        const room = findRoomId(hit.object);
        if (room) return room;
      }
      return null;
    };

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownInfo = {
        x: e.clientX,
        y: e.clientY,
        time: performance.now(),
      };
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const room = getIntersectedRoom(e.clientX, e.clientY);
      hoveredRoom = room;
      renderer.domElement.style.cursor = room ? "pointer" : "grab";
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (!pointerDownInfo) return;
      const dist = Math.hypot(
        e.clientX - pointerDownInfo.x,
        e.clientY - pointerDownInfo.y
      );
      const elapsed = performance.now() - pointerDownInfo.time;
      pointerDownInfo = null;

      // Distinguish tap/click from drag/orbit
      if (dist < 8 && elapsed < 450) {
        const room = getIntersectedRoom(e.clientX, e.clientY);
        if (room) {
          onSelectRoomRef.current(room);
        }
      }
    };

    renderer.domElement.addEventListener("pointerdown", handlePointerDown);
    renderer.domElement.addEventListener("pointermove", handlePointerMove);
    renderer.domElement.addEventListener("pointerup", handlePointerUp);

    // ─── Resize Observer ──────────────────────────────────────
    const handleResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h);
    };

    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    // ─── Animation Loop (60fps, pauses when tab hidden) ───────
    let rafId = 0;
    let isDisposed = false;
    const clock = new THREE.Clock();
    const projVec = new THREE.Vector3();

    const animate = () => {
      if (isDisposed) return;
      rafId = window.requestAnimationFrame(animate);
      if (document.hidden) return;

      const t = clock.getElapsedTime();

      // Smooth camera lerp tween
      if (tweenTargetPosRef.current && tweenTargetLookRef.current) {
        camera.position.lerp(tweenTargetPosRef.current, 0.085);
        controls.target.lerp(tweenTargetLookRef.current, 0.095);

        if (
          camera.position.distanceTo(tweenTargetPosRef.current) < 0.04 &&
          controls.target.distanceTo(tweenTargetLookRef.current) < 0.04
        ) {
          camera.position.copy(tweenTargetPosRef.current);
          controls.target.copy(tweenTargetLookRef.current);
          tweenTargetPosRef.current = null;
          tweenTargetLookRef.current = null;
        }
      }

      controls.update();

      // Subtle living animations
      const pulse = 1 + Math.sin(t * 2.6) * 0.24;
      adsPulseRing.scale.set(pulse, pulse, 1);
      const ringMat = adsPulseRing.material as THREE.MeshBasicMaterial;
      ringMat.opacity = 0.45 + Math.sin(t * 2.6) * 0.3;
      adsPulseOrb.position.y = 1.04 + Math.sin(t * 2.2) * 0.04;

      // Subtle server console blink
      serverLeds.forEach((led, idx) => {
        const s = 0.75 + 0.25 * Math.sin(t * 3.0 + idx * 1.4);
        led.scale.x = s;
      });

      // Floor highlight state per room
      (["ads", "viral", "control"] as ActiveRoomId[]).forEach((rid) => {
        const mesh = highlightMeshesRef.current[rid];
        if (!mesh) return;
        const mat = mesh.material as THREE.MeshBasicMaterial;
        const isSelected = activeRoomRef.current === rid;
        const isHovered = hoveredRoom === rid;
        const targetOpacity = isSelected ? 0.52 : isHovered ? 0.26 : 0;
        mat.opacity += (targetOpacity - mat.opacity) * 0.14;
      });

      // Project floating 3D room pins without triggering React re-renders
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      (["ads", "viral", "control"] as ActiveRoomId[]).forEach((rid) => {
        const el = labelRefs.current[rid];
        if (!el) return;
        projVec.copy(ROOM_LABEL_ANCHORS[rid]).project(camera);
        if (projVec.z > 1) {
          el.style.opacity = "0";
          el.style.pointerEvents = "none";
          return;
        }
        const x = (projVec.x * 0.5 + 0.5) * cw;
        const y = (-projVec.y * 0.5 + 0.5) * ch;
        el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
        el.style.opacity = activeRoomRef.current === "overview" ? "1" : activeRoomRef.current === rid ? "1" : "0.55";
        el.style.pointerEvents = "auto";
      });

      renderer.render(scene, camera);
    };

    animate();

    // ─── Cleanup & GPU Resource Disposal ──────────────────────
    return () => {
      isDisposed = true;
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener("start", handleControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener("pointerdown", handlePointerDown);
      renderer.domElement.removeEventListener("pointermove", handlePointerMove);
      renderer.domElement.removeEventListener("pointerup", handlePointerUp);

      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material?.dispose();
          }
        }
      });

      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full select-none overflow-hidden bg-[#090c11]"
    >
      {/* 3D-projected room indicator pills */}
      <button
        ref={(el) => {
          labelRefs.current.ads = el;
        }}
        type="button"
        onClick={() => onSelectRoom("ads")}
        className={`absolute left-0 top-0 z-10 inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium backdrop-blur-md shadow-lg transition-colors will-change-transform ${
          activeRoom === "ads"
            ? "border-amber-300/70 bg-amber-500/25 text-amber-100"
            : "border-amber-200/25 bg-[#10141c]/80 text-stone-200 hover:border-amber-300/50"
        }`}
        style={{ opacity: 0 }}
      >
        <span className="h-2 w-2 rounded-full bg-amber-400 shadow-[0_0_8px_#f59e0b]" />
        <span>Ads War Room</span>
        <span className="rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
          {counts.ads}
        </span>
      </button>

      <button
        ref={(el) => {
          labelRefs.current.viral = el;
        }}
        type="button"
        onClick={() => onSelectRoom("viral")}
        className={`absolute left-0 top-0 z-10 inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium backdrop-blur-md shadow-lg transition-colors will-change-transform ${
          activeRoom === "viral"
            ? "border-emerald-300/70 bg-emerald-500/25 text-emerald-100"
            : "border-emerald-200/25 bg-[#10141c]/80 text-stone-200 hover:border-emerald-300/50"
        }`}
        style={{ opacity: 0 }}
      >
        <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#10b981]" />
        <span>Viral Studio</span>
        <span className="rounded-full bg-emerald-400/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
          {counts.content}
        </span>
      </button>

      <button
        ref={(el) => {
          labelRefs.current.control = el;
        }}
        type="button"
        onClick={() => onSelectRoom("control")}
        className={`absolute left-0 top-0 z-10 inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium backdrop-blur-md shadow-lg transition-colors will-change-transform ${
          activeRoom === "control"
            ? "border-amber-200/80 bg-[#d4af73]/25 text-amber-50"
            : "border-amber-200/25 bg-[#10141c]/80 text-stone-200 hover:border-amber-200/50"
        }`}
        style={{ opacity: 0 }}
      >
        <span className="h-2 w-2 rounded-full bg-[#d4af73] shadow-[0_0_8px_#d4af73]" />
        <span>Control Room</span>
        <span className="rounded-full bg-[#d4af73]/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-100">
          {counts.activeConfig}
        </span>
      </button>
    </div>
  );
}
