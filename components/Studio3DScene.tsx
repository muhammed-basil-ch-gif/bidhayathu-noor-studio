"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { ActiveRoomId, RoomId, StudioCounts } from "@/lib/studio-types";

interface Studio3DSceneProps {
  activeRoom: RoomId;
  onSelectRoom: (room: ActiveRoomId) => void;
  counts: StudioCounts;
  scanningRoom?: ActiveRoomId | null;
  justCompletedRoom?: ActiveRoomId | null;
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
  scanningRoom = null,
  justCompletedRoom = null,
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
  const scanningRoomRef = useRef<ActiveRoomId | null>(scanningRoom);
  const justCompletedRoomRef = useRef<ActiveRoomId | null>(justCompletedRoom);
  const completedStartedAtRef = useRef<number>(0);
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

  useEffect(() => {
    scanningRoomRef.current = scanningRoom;
  }, [scanningRoom]);

  useEffect(() => {
    justCompletedRoomRef.current = justCompletedRoom;
    if (justCompletedRoom) {
      completedStartedAtRef.current = performance.now();
    }
  }, [justCompletedRoom]);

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
    const matWallInterior = new THREE.MeshStandardMaterial({
      color: "#252b36",
      roughness: 0.82,
      metalness: 0.05,
    });
    const matGlass = new THREE.MeshStandardMaterial({
      color: "#a8c5d9",
      transparent: true,
      opacity: 0.22,
      roughness: 0.08,
      metalness: 0.15,
      depthWrite: false,
    });
    const matCurtainGlass = new THREE.MeshStandardMaterial({
      color: "#b8d6ea",
      transparent: true,
      opacity: 0.2,
      roughness: 0.08,
      metalness: 0.15,
      depthWrite: false,
    });
    const matBotPearl = new THREE.MeshStandardMaterial({
      color: "#e8edf2",
      roughness: 0.28,
      metalness: 0.25,
    });
    const matBotVisor = new THREE.MeshStandardMaterial({
      color: "#0b1017",
      roughness: 0.12,
      metalness: 0.75,
    });
    const matBotHalo = new THREE.MeshStandardMaterial({
      color: "#d4af73",
      emissive: "#d4af73",
      emissiveIntensity: 0.35,
      roughness: 0.28,
      metalness: 0.78,
    });
    const matBotEyeCyan = new THREE.MeshStandardMaterial({
      color: "#67f7e0",
      emissive: "#10b981",
      emissiveIntensity: 2.2,
      roughness: 0.15,
    });
    const matBotScanCone = new THREE.MeshBasicMaterial({
      color: "#34d399",
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const matBotScanRing = new THREE.MeshBasicMaterial({
      color: "#5eead4",
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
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
    const matRecRedGlow = new THREE.MeshStandardMaterial({
      color: "#ff5c5c",
      emissive: "#ef4444",
      emissiveIntensity: 2.0,
      roughness: 0.2,
    });
    const matLaptopScreenAmber = new THREE.MeshStandardMaterial({
      color: "#ffe4b5",
      emissive: "#f59e0b",
      emissiveIntensity: 0.85,
      roughness: 0.2,
    });
    const matLaptopScreenGold = new THREE.MeshStandardMaterial({
      color: "#fef3c7",
      emissive: "#d4af73",
      emissiveIntensity: 0.8,
      roughness: 0.2,
    });
    const matCeramic = new THREE.MeshStandardMaterial({
      color: "#ede6da",
      roughness: 0.35,
      metalness: 0.05,
    });

    // ─── Shared Character Geometries & Materials (Zero-GLTF, 60fps) ─
    const charGeos = {
      head: new THREE.SphereGeometry(0.132, 12, 10),
      hairCap: new THREE.SphereGeometry(
        0.14,
        12,
        8,
        0,
        Math.PI * 2,
        0,
        Math.PI * 0.56
      ),
      hairBun: new THREE.SphereGeometry(0.054, 8, 8),
      neck: new THREE.CylinderGeometry(0.042, 0.048, 0.07, 8),
      torso: new THREE.CapsuleGeometry(0.138, 0.27, 4, 8),
      pelvis: new THREE.BoxGeometry(0.28, 0.12, 0.17),
      upperArm: new THREE.CapsuleGeometry(0.042, 0.19, 4, 8),
      forearm: new THREE.CapsuleGeometry(0.036, 0.17, 4, 8),
      hand: new THREE.SphereGeometry(0.04, 8, 8),
      legStand: new THREE.CapsuleGeometry(0.052, 0.42, 4, 8),
      thighSeat: new THREE.CapsuleGeometry(0.056, 0.24, 4, 8),
      shinSeat: new THREE.CapsuleGeometry(0.048, 0.34, 4, 8),
      shoe: new THREE.BoxGeometry(0.105, 0.055, 0.18),
      laptopBase: new THREE.BoxGeometry(0.42, 0.022, 0.29),
      laptopLid: new THREE.BoxGeometry(0.42, 0.28, 0.018),
      laptopScreen: new THREE.PlaneGeometry(0.37, 0.23),
    };

    const charMats = {
      skinWarmLight: new THREE.MeshStandardMaterial({ color: "#e5bfa3", roughness: 0.72 }),
      skinMedium: new THREE.MeshStandardMaterial({ color: "#c99674", roughness: 0.72 }),
      skinDeep: new THREE.MeshStandardMaterial({ color: "#8f6145", roughness: 0.72 }),
      hairDark: new THREE.MeshStandardMaterial({ color: "#1d1a18", roughness: 0.8 }),
      hairEspresso: new THREE.MeshStandardMaterial({ color: "#3b281e", roughness: 0.78 }),
      topCharcoal: new THREE.MeshStandardMaterial({ color: "#2b313c", roughness: 0.84 }),
      topCream: new THREE.MeshStandardMaterial({ color: "#ddd3c2", roughness: 0.85 }),
      topOlive: new THREE.MeshStandardMaterial({ color: "#2f5d4b", roughness: 0.84 }),
      topCamel: new THREE.MeshStandardMaterial({ color: "#b37d56", roughness: 0.84 }),
      topSlate: new THREE.MeshStandardMaterial({ color: "#434f61", roughness: 0.84 }),
      pantsDark: new THREE.MeshStandardMaterial({ color: "#1f242d", roughness: 0.88 }),
      pantsCream: new THREE.MeshStandardMaterial({ color: "#cfc5b4", roughness: 0.88 }),
      pantsCamel: new THREE.MeshStandardMaterial({ color: "#8d6c52", roughness: 0.88 }),
      shoeDark: new THREE.MeshStandardMaterial({ color: "#14171c", roughness: 0.65 }),
    };

    interface WorkerRig {
      root: THREE.Group;
      upperBody: THREE.Group;
      headGroup: THREE.Group;
      leftArm: THREE.Group;
      rightArm: THREE.Group;
      leftForearm: THREE.Group;
      rightForearm: THREE.Group;
      baseUpperY: number;
    }

    function createWorkerFigure(opts: {
      pose: "standing" | "seated";
      topMat: THREE.Material;
      pantsMat: THREE.Material;
      skinMat: THREE.Material;
      hairMat: THREE.Material;
      hasBun?: boolean;
      seatHeight?: number;
    }): WorkerRig {
      const root = new THREE.Group();

      if (opts.pose === "standing") {
        for (const sx of [-0.082, 0.082]) {
          const shoe = new THREE.Mesh(charGeos.shoe, charMats.shoeDark);
          shoe.position.set(sx, 0.028, 0.028);
          shoe.castShadow = true;
          root.add(shoe);

          const leg = new THREE.Mesh(charGeos.legStand, opts.pantsMat);
          leg.position.set(sx, 0.3, 0);
          leg.castShadow = true;
          root.add(leg);
        }

        const pelvis = new THREE.Mesh(charGeos.pelvis, opts.pantsMat);
        pelvis.position.set(0, 0.56, 0);
        pelvis.castShadow = true;
        root.add(pelvis);
      } else {
        const seatH = opts.seatHeight ?? 0.5;
        const shinCenterY = -(seatH - 0.25);
        const shoeY = -(seatH - 0.028);

        const pelvis = new THREE.Mesh(charGeos.pelvis, opts.pantsMat);
        pelvis.position.set(0, 0.065, 0);
        pelvis.castShadow = true;
        root.add(pelvis);

        for (const sx of [-0.09, 0.09]) {
          const thigh = new THREE.Mesh(charGeos.thighSeat, opts.pantsMat);
          thigh.rotation.x = Math.PI / 2;
          thigh.position.set(sx, 0.065, 0.16);
          thigh.castShadow = true;
          root.add(thigh);

          const shin = new THREE.Mesh(charGeos.shinSeat, opts.pantsMat);
          shin.position.set(sx, shinCenterY, 0.295);
          shin.castShadow = true;
          root.add(shin);

          const shoe = new THREE.Mesh(charGeos.shoe, charMats.shoeDark);
          shoe.position.set(sx, shoeY, 0.335);
          shoe.castShadow = true;
          root.add(shoe);
        }
      }

      const baseUpperY = opts.pose === "standing" ? 0.61 : 0.11;
      const upperBody = new THREE.Group();
      upperBody.position.set(0, baseUpperY, 0);
      root.add(upperBody);

      const torso = new THREE.Mesh(charGeos.torso, opts.topMat);
      torso.scale.set(1.12, 1, 0.72);
      torso.position.set(0, 0.24, 0);
      torso.castShadow = true;
      upperBody.add(torso);

      const neck = new THREE.Mesh(charGeos.neck, opts.skinMat);
      neck.position.set(0, 0.48, 0);
      upperBody.add(neck);

      const headGroup = new THREE.Group();
      headGroup.position.set(0, 0.52, 0);
      upperBody.add(headGroup);

      const head = new THREE.Mesh(charGeos.head, opts.skinMat);
      head.position.set(0, 0.12, 0);
      head.castShadow = true;
      headGroup.add(head);

      const hair = new THREE.Mesh(charGeos.hairCap, opts.hairMat);
      hair.position.set(0, 0.132, -0.008);
      hair.rotation.x = -0.18;
      headGroup.add(hair);

      if (opts.hasBun) {
        const bun = new THREE.Mesh(charGeos.hairBun, opts.hairMat);
        bun.position.set(0, 0.145, -0.138);
        headGroup.add(bun);
      }

      const buildArm = (side: -1 | 1) => {
        const shoulder = new THREE.Group();
        shoulder.position.set(side * 0.205, 0.39, 0);
        upperBody.add(shoulder);

        const upper = new THREE.Mesh(charGeos.upperArm, opts.topMat);
        upper.position.set(0, -0.115, 0);
        upper.castShadow = true;
        shoulder.add(upper);

        const elbow = new THREE.Group();
        elbow.position.set(0, -0.23, 0);
        shoulder.add(elbow);

        const lower = new THREE.Mesh(charGeos.forearm, opts.topMat);
        lower.position.set(0, -0.105, 0);
        lower.castShadow = true;
        elbow.add(lower);

        const hand = new THREE.Mesh(charGeos.hand, opts.skinMat);
        hand.position.set(0, -0.215, 0);
        elbow.add(hand);

        return { shoulder, elbow };
      };

      const left = buildArm(1);
      const right = buildArm(-1);

      return {
        root,
        upperBody,
        headGroup,
        leftArm: left.shoulder,
        rightArm: right.shoulder,
        leftForearm: left.elbow,
        rightForearm: right.elbow,
        baseUpperY,
      };
    }

    function createLaptop(screenMat: THREE.Material): THREE.Group {
      const laptop = new THREE.Group();
      const base = new THREE.Mesh(charGeos.laptopBase, matCharcoal);
      base.position.set(0, 0.011, 0);
      base.castShadow = true;
      laptop.add(base);

      const lidPivot = new THREE.Group();
      lidPivot.position.set(0, 0.02, -0.14);
      lidPivot.rotation.x = -0.24;
      laptop.add(lidPivot);

      const lid = new THREE.Mesh(charGeos.laptopLid, matCharcoal);
      lid.position.set(0, 0.14, 0);
      lid.castShadow = true;
      lidPivot.add(lid);

      const screen = new THREE.Mesh(charGeos.laptopScreen, screenMat);
      screen.position.set(0, 0.14, 0.011);
      lidPivot.add(screen);

      return laptop;
    }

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

    // ─── Full Architectural Glass Perimeter Curtain Walls ─────
    // Added to studioRoot (outside room groups) so outer glass NEVER blocks room raycasting
    const glassWallHeight = 2.52;
    const glassWallCenterY = 1.48;

    // Sleek low obsidian baseboard curbs around all 4 sides
    const curbBack = new THREE.Mesh(
      new THREE.BoxGeometry(13.4, 0.18, 0.16),
      matCharcoal
    );
    curbBack.position.set(0, 0.12, -3.55);
    studioRoot.add(curbBack);

    const curbFront = new THREE.Mesh(
      new THREE.BoxGeometry(13.4, 0.18, 0.16),
      matCharcoal
    );
    curbFront.position.set(0, 0.12, 3.55);
    studioRoot.add(curbFront);

    const curbLeft = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.18, 7.26),
      matCharcoal
    );
    curbLeft.position.set(-6.6, 0.12, 0);
    studioRoot.add(curbLeft);

    const curbRight = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.18, 7.26),
      matCharcoal
    );
    curbRight.position.set(6.6, 0.12, 0);
    studioRoot.add(curbRight);

    // Transparent perimeter glass curtain panes (lightweight, depthWrite: false)
    const backGlass = new THREE.Mesh(
      new THREE.BoxGeometry(13.18, glassWallHeight, 0.05),
      matCurtainGlass
    );
    backGlass.position.set(0, glassWallCenterY, -3.55);
    backGlass.renderOrder = 2;
    studioRoot.add(backGlass);

    const frontGlass = new THREE.Mesh(
      new THREE.BoxGeometry(13.18, glassWallHeight, 0.05),
      matCurtainGlass
    );
    frontGlass.position.set(0, glassWallCenterY, 3.55);
    frontGlass.renderOrder = 2;
    studioRoot.add(frontGlass);

    const leftGlass = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, glassWallHeight, 7.08),
      matCurtainGlass
    );
    leftGlass.position.set(-6.6, glassWallCenterY, 0);
    leftGlass.renderOrder = 2;
    studioRoot.add(leftGlass);

    const rightGlass = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, glassWallHeight, 7.08),
      matCurtainGlass
    );
    rightGlass.position.set(6.6, glassWallCenterY, 0);
    rightGlass.renderOrder = 2;
    studioRoot.add(rightGlass);

    // Slim dark-obsidian + brushed-gold architectural corner posts
    const cornerPostGeo = new THREE.BoxGeometry(0.14, 2.76, 0.14);
    const cornerGoldInlayGeo = new THREE.BoxGeometry(0.16, 2.72, 0.04);
    for (const cx of [-6.6, 6.6]) {
      for (const cz of [-3.55, 3.55]) {
        const post = new THREE.Mesh(cornerPostGeo, matCharcoal);
        post.position.set(cx, 1.41, cz);
        post.castShadow = true;
        studioRoot.add(post);

        const inlay = new THREE.Mesh(cornerGoldInlayGeo, matGold);
        inlay.position.set(cx, 1.41, cz);
        studioRoot.add(inlay);
      }
    }

    // Top brushed-gold perimeter rim beams
    const topBeamLongGeo = new THREE.BoxGeometry(13.38, 0.075, 0.13);
    for (const bz of [-3.55, 3.55]) {
      const beam = new THREE.Mesh(topBeamLongGeo, matGold);
      beam.position.set(0, 2.77, bz);
      studioRoot.add(beam);
    }
    const topBeamSideGeo = new THREE.BoxGeometry(0.13, 0.075, 7.24);
    for (const bx of [-6.6, 6.6]) {
      const beam = new THREE.Mesh(topBeamSideGeo, matGold);
      beam.position.set(bx, 2.77, 0);
      studioRoot.add(beam);
    }

    // Subtle vertical architectural mullions along back/front and side glass walls
    const mullionSlimGeo = new THREE.BoxGeometry(0.055, 2.58, 0.075);
    for (const mx of [-4.4, -2.2, 0, 2.2, 4.4]) {
      for (const mz of [-3.55, 3.55]) {
        const mullion = new THREE.Mesh(
          mullionSlimGeo,
          Math.abs(mx) === 2.2 ? matGold : matCharcoal
        );
        mullion.position.set(mx, 1.48, mz);
        studioRoot.add(mullion);
      }
    }
    const sideMullionGeo = new THREE.BoxGeometry(0.075, 2.58, 0.055);
    for (const sx of [-6.6, 6.6]) {
      for (const sz of [-1.78, 0, 1.78]) {
        const mullion = new THREE.Mesh(sideMullionGeo, matCharcoal);
        mullion.position.set(sx, 1.48, sz);
        studioRoot.add(mullion);
      }
    }

    // Shared slim vertical support rail geometry for wall-mounted displays
    const displayRailGeo = new THREE.BoxGeometry(0.05, 2.62, 0.05);
    const displayCrossbarGeo = new THREE.BoxGeometry(2.65, 0.05, 0.05);

    // ─── Glass Partitions Separating the 3 Rooms ──────────────
    const partitionXs = [-2.2, 2.2];
    for (const px of partitionXs) {
      const glassPane = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 2.4, 5.2),
        matGlass
      );
      glassPane.position.set(px, 1.25, -0.95);
      glassPane.renderOrder = 1;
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

    // Glowing multi-screen analytics wall mounted on slim vertical support rails
    const wallScreenGroup = new THREE.Group();
    wallScreenGroup.position.set(0, 1.68, -3.38);
    adsRoom.add(wallScreenGroup);

    const adsRailBar = new THREE.Mesh(displayCrossbarGeo, matCharcoal);
    adsRailBar.position.set(0, 0, -0.05);
    wallScreenGroup.add(adsRailBar);

    const screenOffsets = [-1.05, 0, 1.05];
    screenOffsets.forEach((sx, idx) => {
      const vRail = new THREE.Mesh(displayRailGeo, matCharcoal);
      vRail.position.set(sx, -0.25, -0.07);
      wallScreenGroup.add(vRail);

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

    // Sleek open laptop & coffee mug on Ads desk (top surface y = 0.87)
    const adsLaptop = createLaptop(matLaptopScreenAmber);
    adsLaptop.position.set(0, 0.87, 0.45);
    adsRoom.add(adsLaptop);

    const mugGroup = new THREE.Group();
    mugGroup.position.set(0.4, 0.87, 0.56);
    const mugCup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.044, 0.095, 10),
      matCeramic
    );
    mugCup.position.y = 0.048;
    mugCup.castShadow = true;
    mugGroup.add(mugCup);
    const mugHandle = new THREE.Mesh(
      new THREE.TorusGeometry(0.028, 0.008, 6, 12),
      matCeramic
    );
    mugHandle.position.set(0.048, 0.05, 0);
    mugGroup.add(mugHandle);
    adsRoom.add(mugGroup);

    // Seated Ads Analyst in the existing desk chair (seat top y = 0.57, rug top y = 0.09)
    const adsAnalyst = createWorkerFigure({
      pose: "seated",
      topMat: charMats.topCharcoal,
      pantsMat: charMats.pantsDark,
      skinMat: charMats.skinMedium,
      hairMat: charMats.hairDark,
      seatHeight: 0.48,
    });
    adsAnalyst.root.position.set(0, 0.57, 1.24);
    adsAnalyst.root.rotation.y = Math.PI;
    adsRoom.add(adsAnalyst.root);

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

    // Subtle pulsing red REC indicator LED on the tripod camera
    const recLed = new THREE.Mesh(
      new THREE.SphereGeometry(0.028, 10, 10),
      matRecRedGlow
    );
    recLed.position.set(tripodHub.x + 0.13, tripodHub.y + 0.21, tripodHub.z - 0.24);
    viralRoom.add(recLed);

    // Standing Content Creator recording a Reel in front of camera & ring light
    const viralCreator = createWorkerFigure({
      pose: "standing",
      topMat: charMats.topOlive,
      pantsMat: charMats.pantsCream,
      skinMat: charMats.skinMedium,
      hairMat: charMats.hairDark,
    });
    viralCreator.root.position.set(-0.18, 0.07, -1.25);
    viralCreator.root.rotation.y = 0.14;
    viralRoom.add(viralCreator.root);

    // Glowing moodboard frames mounted on slim metal support rails along back glass
    const frameXs = [-1.05, 0, 1.05];
    frameXs.forEach((fx, idx) => {
      const rail = new THREE.Mesh(displayRailGeo, matCharcoal);
      rail.position.set(fx, 1.43, -3.44);
      viralRoom.add(rail);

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

    // Keyboard & mouse on editing desk
    const editKeyboard = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.02, 0.44),
      matCharcoal
    );
    editKeyboard.position.set(1.18, 0.855, -0.38);
    viralRoom.add(editKeyboard);

    const editMouse = new THREE.Mesh(
      new THREE.BoxGeometry(0.09, 0.02, 0.06),
      matCharcoal
    );
    editMouse.position.set(1.18, 0.855, -0.05);
    viralRoom.add(editMouse);

    // Minimal desk chair for Video Editor facing editing desk (+X)
    const editChairSeat = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.08, 0.56),
      matCharcoal
    );
    editChairSeat.position.set(0.58, 0.52, -0.35);
    editChairSeat.castShadow = true;
    viralRoom.add(editChairSeat);

    const editChairBack = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.64, 0.54),
      matCharcoal
    );
    editChairBack.position.set(0.32, 0.84, -0.35);
    editChairBack.castShadow = true;
    viralRoom.add(editChairBack);

    const editChairStem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 0.44, 8),
      matGold
    );
    editChairStem.position.set(0.58, 0.28, -0.35);
    viralRoom.add(editChairStem);

    // Seated Video Editor facing the glowing monitor (+X)
    const viralEditor = createWorkerFigure({
      pose: "seated",
      topMat: charMats.topCamel,
      pantsMat: charMats.pantsDark,
      skinMat: charMats.skinWarmLight,
      hairMat: charMats.hairEspresso,
      hasBun: true,
      seatHeight: 0.49,
    });
    viralEditor.root.position.set(0.62, 0.56, -0.35);
    viralEditor.root.rotation.y = Math.PI / 2;
    viralRoom.add(viralEditor.root);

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

    // 4 minimalist conference chairs (with sleek backs & gold stems)
    const chairCoords: [number, number, number][] = [
      [-0.75, -0.32, -0.22],
      [0.35, -0.32, -0.22],
      [-0.75, 1.42, 0.22],
      [0.35, 1.42, 0.22],
    ];
    chairCoords.forEach(([cx, cz, backOffsetZ]) => {
      const seat = new THREE.Mesh(
        new THREE.BoxGeometry(0.52, 0.08, 0.5),
        matFabric
      );
      seat.position.set(cx, 0.48, cz);
      seat.castShadow = true;
      controlRoom.add(seat);

      const back = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.52, 0.07),
        matFabric
      );
      back.position.set(cx, 0.74, cz + backOffsetZ);
      back.castShadow = true;
      controlRoom.add(back);

      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.032, 0.41, 8),
        matGold
      );
      stem.position.set(cx, 0.27, cz);
      controlRoom.add(stem);
    });

    // Small open laptops/tablets on glass conference table (top y = 0.845)
    const stratLaptopA = createLaptop(matLaptopScreenGold);
    stratLaptopA.scale.setScalar(0.88);
    stratLaptopA.position.set(-0.74, 0.845, 0.82);
    controlRoom.add(stratLaptopA);

    const stratLaptopB = createLaptop(matLaptopScreenAmber);
    stratLaptopB.scale.setScalar(0.88);
    stratLaptopB.position.set(0.34, 0.845, 0.82);
    controlRoom.add(stratLaptopB);

    // 2 Seated Strategists at conference table (seat top y = 0.52, floor top y = 0.07)
    const strategistA = createWorkerFigure({
      pose: "seated",
      topMat: charMats.topCream,
      pantsMat: charMats.pantsDark,
      skinMat: charMats.skinDeep,
      hairMat: charMats.hairDark,
      seatHeight: 0.45,
    });
    strategistA.root.position.set(-0.75, 0.52, 1.36);
    strategistA.root.rotation.y = Math.PI;
    controlRoom.add(strategistA.root);

    const strategistB = createWorkerFigure({
      pose: "seated",
      topMat: charMats.topSlate,
      pantsMat: charMats.pantsDark,
      skinMat: charMats.skinWarmLight,
      hairMat: charMats.hairEspresso,
      hasBun: true,
      seatHeight: 0.45,
    });
    strategistB.root.position.set(0.35, 0.52, 1.36);
    strategistB.root.rotation.y = Math.PI;
    controlRoom.add(strategistB.root);

    // Standing Strategy Lead beside glowing wall board (without blocking the board)
    const strategyLead = createWorkerFigure({
      pose: "standing",
      topMat: charMats.topCharcoal,
      pantsMat: charMats.pantsCamel,
      skinMat: charMats.skinMedium,
      hairMat: charMats.hairDark,
    });
    strategyLead.root.position.set(-1.55, 0.07, -2.05);
    strategyLead.root.rotation.y = 0.42;
    controlRoom.add(strategyLead.root);

    // Glowing holographic strategy board mounted on slim vertical metal support rails
    for (const rx of [-1.15, 0.45]) {
      const rail = new THREE.Mesh(displayRailGeo, matCharcoal);
      rail.position.set(rx, 1.43, -3.44);
      controlRoom.add(rail);
    }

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

    // Vertical activity LED strip on server/auto-pilot rack
    const serverActivityDots: THREE.Mesh[] = [];
    const activityDotGeo = new THREE.BoxGeometry(0.045, 0.045, 0.04);
    for (let i = 0; i < 6; i++) {
      const dotMat = new THREE.MeshStandardMaterial({
        color: i % 2 === 0 ? "#5eead4" : "#fde68a",
        emissive: i % 2 === 0 ? "#10b981" : "#d4af73",
        emissiveIntensity: 1.4,
        roughness: 0.2,
      });
      const dot = new THREE.Mesh(activityDotGeo, dotMat);
      dot.position.set(1.74, 1.66 - i * 0.2, -2.33);
      controlRoom.add(dot);
      serverActivityDots.push(dot);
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

    // ═══════════════════════════════════════════════════════════
    // AUTONOMOUS FLYING AI INSPECTOR ROBOT (Patrols All 3 Rooms)
    // ═══════════════════════════════════════════════════════════
    const inspectorBotRoot = new THREE.Group();
    inspectorBotRoot.position.set(-4.4, 2.15, 0.45);
    studioRoot.add(inspectorBotRoot);

    const botChassisGroup = new THREE.Group();
    inspectorBotRoot.add(botChassisGroup);

    // Smooth pearl rounded upper chassis + obsidian lower dome
    const botCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.21, 14, 12),
      matBotPearl
    );
    botCore.scale.set(1.05, 0.88, 1.08);
    botCore.castShadow = true;
    botChassisGroup.add(botCore);

    const botLowerCap = new THREE.Mesh(
      new THREE.SphereGeometry(
        0.214,
        14,
        8,
        0,
        Math.PI * 2,
        Math.PI * 0.54,
        Math.PI * 0.46
      ),
      matCharcoal
    );
    botLowerCap.scale.set(1.05, 0.88, 1.08);
    botChassisGroup.add(botLowerCap);

    // Dedicated brushed-gold halo ring around chassis (shifts color during live scan)
    const botHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.255, 0.017, 8, 24),
      matBotHalo
    );
    botHalo.rotation.x = Math.PI / 2;
    botChassisGroup.add(botHalo);

    // Sleek dark visor face (+Z front) with glowing emerald-cyan LED eyes
    const botVisor = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.105, 0.06),
      matBotVisor
    );
    botVisor.position.set(0, 0.025, 0.2);
    botChassisGroup.add(botVisor);

    const botEyeGeo = new THREE.SphereGeometry(0.024, 8, 8);
    for (const ex of [-0.062, 0.062]) {
      const eye = new THREE.Mesh(botEyeGeo, matBotEyeCyan);
      eye.position.set(ex, 0.028, 0.232);
      botChassisGroup.add(eye);
    }

    // Tiny side stabilizer wing pods
    const wingPodGeo = new THREE.CapsuleGeometry(0.032, 0.13, 4, 8);
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(wingPodGeo, matGold);
      wing.rotation.x = Math.PI / 2;
      wing.rotation.z = side * 0.22;
      wing.position.set(side * 0.275, -0.01, -0.03);
      botChassisGroup.add(wing);
    }

    // Subtle underside hover-glow ring
    const botHoverRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.13, 0.014, 8, 20),
      matBotEyeCyan
    );
    botHoverRing.rotation.x = Math.PI / 2;
    botHoverRing.position.y = -0.21;
    botChassisGroup.add(botHoverRing);

    // Soft downward inspection scan cone & pulsing scan ring
    const botScanCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.38, 0.92, 18, 1, true),
      matBotScanCone
    );
    botScanCone.position.y = -0.68;
    inspectorBotRoot.add(botScanCone);

    const botScanRing = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.27, 24),
      matBotScanRing
    );
    botScanRing.rotation.x = -Math.PI / 2;
    botScanRing.position.y = -0.45;
    inspectorBotRoot.add(botScanRing);

    // Pre-allocated vectors & colors for zero-GC patrol + live scan animation
    const botPrevPos = new THREE.Vector3(-4.4, 2.15, 0.45);
    const botCurrPos = new THREE.Vector3(-4.4, 2.15, 0.45);
    const botTargetPos = new THREE.Vector3(-4.4, 2.15, 0.45);
    const botPosAds = new THREE.Vector3(-4.4, 2.14, 0.42);
    const botPosViral = new THREE.Vector3(-0.15, 2.18, 0.08);
    const botPosControl = new THREE.Vector3(4.35, 2.16, 0.12);
    const botArcAdsViral = new THREE.Vector3(-2.2, 2.98, 0.3);
    const botArcViralControl = new THREE.Vector3(2.2, 2.98, 0.2);
    const botArcReturnMid = new THREE.Vector3(0, 3.08, 2.25);

    const botColorDefaultEye = new THREE.Color("#10b981");
    const botColorDefaultHalo = new THREE.Color("#d4af73");
    const botColorScanAds = new THREE.Color("#f59e0b");
    const botColorScanViral = new THREE.Color("#2dd4bf");
    const botColorScanControl = new THREE.Color("#e5c589");
    const botColorComplete = new THREE.Color("#22c55e");
    const getRoomHoverPos = (rid: ActiveRoomId) =>
      rid === "ads" ? botPosAds : rid === "viral" ? botPosViral : botPosControl;
    const getRoomScanColor = (rid: ActiveRoomId) =>
      rid === "ads"
        ? botColorScanAds
        : rid === "viral"
          ? botColorScanViral
          : botColorScanControl;

    const smoothstep01 = (u: number) => u * u * (3 - 2 * u);
    const evalQuadBezier = (
      out: THREE.Vector3,
      p0: THREE.Vector3,
      p1: THREE.Vector3,
      p2: THREE.Vector3,
      u: number
    ) => {
      const inv = 1 - u;
      out.set(
        inv * inv * p0.x + 2 * inv * u * p1.x + u * u * p2.x,
        inv * inv * p0.y + 2 * inv * u * p1.y + u * u * p2.y,
        inv * inv * p0.z + 2 * inv * u * p1.z + u * u * p2.z
      );
    };
    const lerpAngle = (curr: number, target: number, alpha: number) => {
      let diff = ((target - curr + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (diff < -Math.PI) diff += Math.PI * 2;
      return curr + diff * alpha;
    };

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
    let elapsedTime = 0;
    const projVec = new THREE.Vector3();

    const animate = () => {
      if (isDisposed) return;
      rafId = window.requestAnimationFrame(animate);
      if (document.hidden) {
        clock.getDelta();
        return;
      }

      const dt = Math.min(clock.getDelta(), 0.05);
      elapsedTime += dt;
      const t = elapsedTime;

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

      // Subtle server console & activity LED strip blink
      serverLeds.forEach((led, idx) => {
        const s = 0.75 + 0.25 * Math.sin(t * 3.0 + idx * 1.4);
        led.scale.x = s;
      });
      serverActivityDots.forEach((dot, idx) => {
        const mat = dot.material as THREE.MeshStandardMaterial;
        const wave = 0.5 + 0.5 * Math.sin(t * 4.2 - idx * 0.85);
        mat.emissiveIntensity = 0.25 + wave * 1.75;
      });

      // ─── Character Animations (Lightweight Procedural 60fps) ──
      // 1. Room 1 — Seated Ads Analyst (breathing, alternating typing, glancing up at analytics wall)
      adsAnalyst.upperBody.position.y =
        adsAnalyst.baseUpperY + Math.sin(t * 2.0) * 0.012;
      adsAnalyst.leftArm.rotation.x = -0.52 + Math.sin(t * 6.5) * 0.04;
      adsAnalyst.rightArm.rotation.x = -0.52 + Math.sin(t * 6.5 + Math.PI) * 0.04;
      adsAnalyst.leftArm.rotation.z = -0.14;
      adsAnalyst.rightArm.rotation.z = 0.14;
      adsAnalyst.leftForearm.rotation.x = -0.92 + Math.sin(t * 7.2) * 0.09;
      adsAnalyst.rightForearm.rotation.x =
        -0.92 + Math.sin(t * 7.2 + Math.PI) * 0.09;
      const glanceCycle = Math.max(0, Math.sin(t * 0.55));
      adsAnalyst.headGroup.rotation.x = 0.14 - glanceCycle * 0.34;
      adsAnalyst.headGroup.rotation.y = Math.sin(t * 0.42) * 0.24 * glanceCycle;

      // 2a. Room 2 — Standing Content Creator (presenter hand gestures, sway, nods + REC pulse)
      const recPulse = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(t * 4.0));
      matRecRedGlow.emissiveIntensity = 0.35 + recPulse * 2.2;
      viralCreator.upperBody.position.y =
        viralCreator.baseUpperY + Math.sin(t * 2.2) * 0.014;
      viralCreator.upperBody.rotation.z = Math.sin(t * 1.1) * 0.035;
      viralCreator.upperBody.rotation.y = Math.sin(t * 0.75) * 0.08;
      viralCreator.leftArm.rotation.x = -0.45 - Math.sin(t * 2.1) * 0.22;
      viralCreator.leftArm.rotation.z = 0.18 + Math.sin(t * 1.7) * 0.09;
      viralCreator.leftForearm.rotation.x = -0.75 - Math.sin(t * 2.4) * 0.18;
      viralCreator.rightArm.rotation.x = -0.38 - Math.sin(t * 1.9 + 1.4) * 0.2;
      viralCreator.rightArm.rotation.z = -0.18 - Math.sin(t * 1.6 + 1.0) * 0.08;
      viralCreator.rightForearm.rotation.x =
        -0.68 - Math.sin(t * 2.2 + 1.4) * 0.18;
      viralCreator.headGroup.rotation.x = Math.sin(t * 2.3) * 0.08;
      viralCreator.headGroup.rotation.y = Math.sin(t * 0.9) * 0.14;

      // 2b. Room 2 — Seated Video Editor (keyboard/mouse motion, analytical head tilt)
      viralEditor.upperBody.position.y =
        viralEditor.baseUpperY + Math.sin(t * 1.9 + 0.8) * 0.01;
      viralEditor.leftArm.rotation.x = -0.54 + Math.sin(t * 5.2) * 0.03;
      viralEditor.leftArm.rotation.z = -0.12;
      viralEditor.leftForearm.rotation.x = -0.9 + Math.sin(t * 6.0) * 0.06;
      viralEditor.rightArm.rotation.x = -0.52;
      viralEditor.rightArm.rotation.z = 0.16 + Math.sin(t * 1.6) * 0.05;
      viralEditor.rightForearm.rotation.x = -0.92;
      viralEditor.rightForearm.rotation.y = Math.sin(t * 1.6) * 0.1;
      viralEditor.headGroup.rotation.z = Math.sin(t * 0.65) * 0.09;
      viralEditor.headGroup.rotation.x = 0.04 + Math.sin(t * 1.3) * 0.05;

      // 3a. Room 3 — Seated Strategists (subtle typing, nodding, glancing at each other & board)
      strategistA.upperBody.position.y =
        strategistA.baseUpperY + Math.sin(t * 1.85 + 0.4) * 0.01;
      strategistA.leftArm.rotation.x = -0.5 + Math.sin(t * 5.5) * 0.03;
      strategistA.rightArm.rotation.x = -0.5 + Math.sin(t * 5.5 + 2.5) * 0.03;
      strategistA.leftArm.rotation.z = -0.12;
      strategistA.rightArm.rotation.z = 0.12;
      strategistA.leftForearm.rotation.x = -0.88 + Math.sin(t * 6.2) * 0.06;
      strategistA.rightForearm.rotation.x =
        -0.88 + Math.sin(t * 6.2 + 2.5) * 0.06;
      strategistA.headGroup.rotation.x = 0.05 + Math.sin(t * 1.9) * 0.07;
      strategistA.headGroup.rotation.y = -0.06 + Math.sin(t * 0.52) * 0.28;

      strategistB.upperBody.position.y =
        strategistB.baseUpperY + Math.sin(t * 1.95 + 1.6) * 0.01;
      strategistB.leftArm.rotation.x = -0.48 + Math.sin(t * 4.8 + 1.0) * 0.03;
      strategistB.rightArm.rotation.x = -0.48 + Math.sin(t * 4.8 + 3.5) * 0.03;
      strategistB.leftArm.rotation.z = -0.12;
      strategistB.rightArm.rotation.z = 0.12;
      strategistB.leftForearm.rotation.x = -0.86 + Math.sin(t * 5.4 + 1.0) * 0.06;
      strategistB.rightForearm.rotation.x =
        -0.86 + Math.sin(t * 5.4 + 3.5) * 0.06;
      strategistB.headGroup.rotation.x = 0.03 + Math.sin(t * 1.6 + 1.1) * 0.07;
      strategistB.headGroup.rotation.y = 0.12 + Math.sin(t * 0.48 + 1.2) * 0.28;

      // 3b. Room 3 — Standing Strategy Lead (presenting gestures toward board & seated team)
      strategyLead.upperBody.position.y =
        strategyLead.baseUpperY + Math.sin(t * 2.0 + 0.5) * 0.012;
      strategyLead.upperBody.rotation.z = Math.sin(t * 0.9) * 0.03;
      strategyLead.upperBody.rotation.y = Math.sin(t * 0.6) * 0.1;
      strategyLead.rightArm.rotation.x = -0.58 - Math.sin(t * 1.5) * 0.22;
      strategyLead.rightArm.rotation.z = -0.22 - Math.sin(t * 1.2) * 0.1;
      strategyLead.rightForearm.rotation.x = -0.62 - Math.sin(t * 1.8) * 0.16;
      strategyLead.leftArm.rotation.x = -0.24 - Math.sin(t * 1.3 + 1.8) * 0.12;
      strategyLead.leftArm.rotation.z = 0.12;
      strategyLead.leftForearm.rotation.x = -0.55 - Math.sin(t * 1.5 + 1.8) * 0.1;
      strategyLead.headGroup.rotation.y = Math.sin(t * 0.65) * 0.22;
      strategyLead.headGroup.rotation.x = Math.sin(t * 1.4) * 0.05;

      // ─── Autonomous Flying AI Inspector Robot (Live Scan + Patrol) ─
      const activeScanRoom = scanningRoomRef.current;
      const completedRoom = justCompletedRoomRef.current;
      const fastFlightLerp = 1 - Math.exp(-5.5 * dt);
      const steadyLerp = 1 - Math.exp(-4.0 * dt);
      const trackPatrolLerp = 1 - Math.exp(-9.0 * dt);

      let isInspecting = false;
      let isActiveScanning = false;
      let isCelebrating = false;
      let inspectLocalT = 0;
      let targetYaw = 0;
      let extraBobY = 0;

      if (activeScanRoom) {
        // Override patrol: immediately fly briskly & safely above partitions to target room
        const dest = getRoomHoverPos(activeScanRoom);
        const dx = dest.x - botCurrPos.x;
        const dz = dest.z - botCurrPos.z;
        const horizDist = Math.hypot(dx, dz);

        if (horizDist > 0.24) {
          // Elevate smoothly above 2.55m glass partitions while crossing between rooms
          const needsClearance = Math.abs(dx) > 0.85;
          const desiredY = needsClearance ? 3.04 : dest.y;
          botTargetPos.set(dest.x, desiredY, dest.z);
          botCurrPos.lerp(botTargetPos, fastFlightLerp);
        } else {
          // Actively scanning inside target room with subtle orbit sweep
          isActiveScanning = true;
          isInspecting = true;
          inspectLocalT = t;
          botTargetPos.set(
            dest.x + Math.sin(t * 1.15) * 0.28,
            dest.y,
            dest.z + Math.cos(t * 0.95) * 0.2
          );
          botCurrPos.lerp(botTargetPos, steadyLerp);
          targetYaw = Math.sin(t * 1.3) * 1.85;
        }
      } else if (completedRoom) {
        // Unmistakable bright green completion flash + happy upward hover-bob (~2.8s)
        isCelebrating = true;
        const dest = getRoomHoverPos(completedRoom);
        botCurrPos.lerp(dest, fastFlightLerp);
        const elapsedDone = Math.max(
          0,
          (performance.now() - completedStartedAtRef.current) / 1000
        );
        const bounce = Math.sin(Math.min(elapsedDone * 5.0, Math.PI * 2)) * 0.28;
        extraBobY = Math.max(0, bounce) + Math.exp(-elapsedDone * 1.1) * 0.16;
        targetYaw = botChassisGroup.rotation.y + 0.14;
      } else {
        // Guaranteed smooth return to normal 19.2s patrol loop across all 3 rooms
        const cycle = t % 19.2;
        if (cycle < 3.0) {
          isInspecting = true;
          inspectLocalT = cycle;
          botTargetPos.copy(botPosAds);
          targetYaw = Math.sin((cycle / 3.0) * Math.PI) * 2.6 - 0.35;
        } else if (cycle < 5.8) {
          const u = smoothstep01((cycle - 3.0) / 2.8);
          evalQuadBezier(botTargetPos, botPosAds, botArcAdsViral, botPosViral, u);
        } else if (cycle < 8.8) {
          isInspecting = true;
          inspectLocalT = cycle - 5.8;
          botTargetPos.copy(botPosViral);
          targetYaw = 2.65 - Math.sin((inspectLocalT / 3.0) * Math.PI) * 1.4;
        } else if (cycle < 11.6) {
          const u = smoothstep01((cycle - 8.8) / 2.8);
          evalQuadBezier(
            botTargetPos,
            botPosViral,
            botArcViralControl,
            botPosControl,
            u
          );
        } else if (cycle < 14.6) {
          isInspecting = true;
          inspectLocalT = cycle - 11.6;
          botTargetPos.copy(botPosControl);
          targetYaw = -0.3 + Math.sin((inspectLocalT / 3.0) * Math.PI) * 2.4;
        } else {
          const u = smoothstep01((cycle - 14.6) / 4.6);
          evalQuadBezier(
            botTargetPos,
            botPosControl,
            botArcReturnMid,
            botPosAds,
            u
          );
        }

        // Smooth blend from current position back onto patrol curve (clearing partitions)
        const jumpDist = botCurrPos.distanceTo(botTargetPos);
        if (jumpDist > 0.3) {
          const needsClearance = Math.abs(botTargetPos.x - botCurrPos.x) > 0.85;
          if (needsClearance) botTargetPos.y = Math.max(botTargetPos.y, 3.0);
          botCurrPos.lerp(botTargetPos, steadyLerp);
        } else {
          botCurrPos.lerp(botTargetPos, trackPatrolLerp);
        }
      }

      // Gentle hover sine-wave bob
      const hoverBob =
        Math.sin(t * 3.1) * (isInspecting ? 0.065 : 0.03) + extraBobY;
      inspectorBotRoot.position.set(
        botCurrPos.x,
        botCurrPos.y + hoverBob,
        botCurrPos.z
      );

      // Compute velocity for flight yaw & natural chassis banking/pitch
      const velX = botCurrPos.x - botPrevPos.x;
      const velZ = botCurrPos.z - botPrevPos.z;
      const horizSpeed = Math.hypot(velX, velZ);
      botPrevPos.copy(botCurrPos);

      if (!isInspecting && !isCelebrating && horizSpeed > 0.002) {
        targetYaw = Math.atan2(velX, velZ);
      }

      botChassisGroup.rotation.y = lerpAngle(
        botChassisGroup.rotation.y,
        targetYaw,
        isCelebrating ? 0.18 : 0.11
      );

      const targetPitch = isCelebrating
        ? -0.16
        : isInspecting
          ? 0.16
          : Math.min(horizSpeed * 5.0, 0.32);
      const targetRoll = isInspecting
        ? Math.sin(t * 2.2) * 0.045
        : Math.max(-0.26, Math.min(0.26, -velX * 2.8));
      botChassisGroup.rotation.x +=
        (targetPitch - botChassisGroup.rotation.x) * 0.12;
      botChassisGroup.rotation.z +=
        (targetRoll - botChassisGroup.rotation.z) * 0.12;

      // Dynamic color accents (eyes, halo, underside glow, scan cone & radar ring)
      const desiredEyeColor = isCelebrating
        ? botColorComplete
        : activeScanRoom
          ? getRoomScanColor(activeScanRoom)
          : botColorDefaultEye;
      const desiredHaloColor = isCelebrating
        ? botColorComplete
        : activeScanRoom
          ? getRoomScanColor(activeScanRoom)
          : botColorDefaultHalo;

      const colorLerp = isCelebrating ? 0.35 : 0.14;
      matBotEyeCyan.emissive.lerp(desiredEyeColor, colorLerp);
      matBotEyeCyan.color.lerp(desiredEyeColor, colorLerp);
      matBotEyeCyan.emissiveIntensity +=
        ((isCelebrating ? 3.6 : activeScanRoom ? 2.8 : 2.2) -
          matBotEyeCyan.emissiveIntensity) *
        0.18;

      matBotHalo.emissive.lerp(desiredHaloColor, colorLerp);
      matBotHalo.color.lerp(desiredHaloColor, colorLerp);
      matBotHalo.emissiveIntensity +=
        ((isCelebrating ? 2.8 : activeScanRoom ? 1.65 : 0.35) -
          matBotHalo.emissiveIntensity) *
        0.16;

      matBotScanCone.color.lerp(desiredEyeColor, 0.18);
      matBotScanRing.color.lerp(desiredEyeColor, 0.25);

      // Hover glow & inspection scan cone/ring pulse
      const hoverPulse =
        0.85 +
        0.15 * Math.sin(t * (isCelebrating ? 9.0 : activeScanRoom ? 7.5 : 5.0));
      botHoverRing.scale.set(
        isCelebrating ? hoverPulse * 1.25 : hoverPulse,
        isCelebrating ? hoverPulse * 1.25 : hoverPulse,
        1
      );

      if (isActiveScanning) {
        const scanWave = (t * 1.15) % 1;
        matBotScanCone.opacity = 0.18 + Math.sin(t * 3.5) * 0.04;
        matBotScanRing.opacity = (1 - scanWave) * 0.85;
        botScanRing.position.y = -0.24 - scanWave * 1.05;
        const rScale = 0.65 + scanWave * 1.45;
        botScanRing.scale.set(rScale, rScale, 1);
      } else if (isCelebrating) {
        // Hide scan cone immediately; expand bright unmistakable emerald pulse ring
        matBotScanCone.opacity = 0;
        const doneElapsed =
          (performance.now() - completedStartedAtRef.current) / 1000;
        const ringWave = (doneElapsed * 1.1) % 1;
        matBotScanRing.opacity = (1 - ringWave) * 0.96;
        botScanRing.position.y = -0.18;
        const rScale = 0.95 + ringWave * 2.55;
        botScanRing.scale.set(rScale, rScale, 1);
      } else if (isInspecting) {
        const scanWave = (inspectLocalT * 0.9) % 1;
        const fade = Math.sin((inspectLocalT / 3.0) * Math.PI);
        matBotScanCone.opacity = 0.14 * fade;
        matBotScanRing.opacity = (1 - scanWave) * 0.65 * fade;
        botScanRing.position.y = -0.25 - scanWave * 0.95;
        const rScale = 0.65 + scanWave * 1.15;
        botScanRing.scale.set(rScale, rScale, 1);
      } else {
        matBotScanCone.opacity *= 0.78;
        matBotScanRing.opacity *= 0.78;
      }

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

      const disposedGeos = new Set<THREE.BufferGeometry>();
      const disposedMats = new Set<THREE.Material>();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          if (obj.geometry && !disposedGeos.has(obj.geometry)) {
            disposedGeos.add(obj.geometry);
            obj.geometry.dispose();
          }
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => {
              if (m && !disposedMats.has(m)) {
                disposedMats.add(m);
                m.dispose();
              }
            });
          } else if (obj.material && !disposedMats.has(obj.material)) {
            disposedMats.add(obj.material);
            obj.material.dispose();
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
