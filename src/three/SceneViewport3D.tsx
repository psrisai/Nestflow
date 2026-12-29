import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { LightingPreset, RoomSpec, SceneConfig, SceneObject3D } from '../types';
import { buildProceduralFurnitureGroup } from './furnitureFactory';
import { createProceduralTexturePack, type ProceduralTexturePack } from './textures';

export type CameraViewMode = 'perspective' | 'top' | 'isometric' | 'eye';

export interface SceneViewportHandle {
  setCameraView: (mode: CameraViewMode, focusRoom?: RoomSpec | null) => void;
  captureScreenshot: () => string | null;
}

interface SceneViewport3DProps {
  rooms: RoomSpec[];
  objects: SceneObject3D[];
  sceneConfig: SceneConfig;
  activeRoomId: string | 'all';
  selectedObjectId: string | null;
  cameraView?: CameraViewMode;
  onSelectObject: (id: string | null) => void;
  onMoveObject: (id: string, position: [number, number, number]) => void;
  onRotateObject?: (id: string, deltaDeg: number) => void;
  onDeleteObject?: (id: string) => void;
}

const LIGHTING_CONFIGS: Record<
  LightingPreset,
  {
    bg: string;
    fog: string;
    keyColor: number;
    keyIntensity: number;
    keyPos: [number, number, number];
    hemiSky: number;
    hemiGround: number;
    hemiIntensity: number;
    exposure: number;
  }
> = {
  morning: {
    bg: '#E2DDD3',
    fog: '#E2DDD3',
    keyColor: 0xfff2dc,
    keyIntensity: 1.4,
    keyPos: [13, 18, 11],
    hemiSky: 0xd6e6f5,
    hemiGround: 0x8c7f6c,
    hemiIntensity: 0.68,
    exposure: 1.0,
  },
  golden: {
    bg: '#E8DFD1',
    fog: '#E8DFD1',
    keyColor: 0xffc684,
    keyIntensity: 1.75,
    keyPos: [16, 9, 12],
    hemiSky: 0xf5d6b8,
    hemiGround: 0x6f5946,
    hemiIntensity: 0.72,
    exposure: 1.08,
  },
  evening: {
    bg: '#1E242E',
    fog: '#1E242E',
    keyColor: 0xffcf88,
    keyIntensity: 1.25,
    keyPos: [8, 14, 6],
    hemiSky: 0x4b5c78,
    hemiGround: 0x403326,
    hemiIntensity: 0.65,
    exposure: 1.05,
  },
  studio: {
    bg: '#F3F2EE',
    fog: '#F3F2EE',
    keyColor: 0xffffff,
    keyIntensity: 1.4,
    keyPos: [10, 20, 14],
    hemiSky: 0xeef3f8,
    hemiGround: 0xbab4aa,
    hemiIntensity: 0.92,
    exposure: 1.1,
  },
};

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function disposeHierarchy(root: THREE.Object3D) {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => m.dispose());
      } else {
        mesh.material.dispose();
      }
    }
  });
}

function buildWallWithOpening(
  wallLength: number,
  wallHeight: number,
  thickness: number,
  wallMat: THREE.Material,
  opening?: RoomSpec['openings'][number]
): THREE.Group {
  const g = new THREE.Group();
  const capMat = new THREE.MeshStandardMaterial({
    color: '#B8B0A2',
    roughness: 0.75,
    metalness: 0.02,
  });
  const topCap = new THREE.Mesh(
    new THREE.BoxGeometry(wallLength + 0.01, 0.04, thickness + 0.015),
    capMat
  );
  topCap.position.y = wallHeight + 0.02;
  g.add(topCap);

  if (!opening) {
    const full = new THREE.Mesh(new THREE.BoxGeometry(wallLength, wallHeight, thickness), wallMat);
    full.position.y = wallHeight / 2;
    full.castShadow = true;
    full.receiveShadow = true;
    g.add(full);
    return g;
  }

  const openW = Math.min(opening.width, wallLength * 0.7);
  const openH = Math.min(opening.height, wallHeight - 0.2);
  const sillH = opening.type === 'window' ? Math.max(0.55, (wallHeight - openH) * 0.5) : 0;
  const centerOffset = THREE.MathUtils.clamp(
    opening.offset * wallLength,
    -(wallLength / 2 - openW / 2 - 0.25),
    wallLength / 2 - openW / 2 - 0.25
  );

  const leftEdge = -wallLength / 2;
  const openLeft = centerOffset - openW / 2;
  const openRight = centerOffset + openW / 2;
  const rightEdge = wallLength / 2;

  const leftW = openLeft - leftEdge;
  if (leftW > 0.05) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(leftW, wallHeight, thickness), wallMat);
    m.position.set(leftEdge + leftW / 2, wallHeight / 2, 0);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }

  const rightW = rightEdge - openRight;
  if (rightW > 0.05) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(rightW, wallHeight, thickness), wallMat);
    m.position.set(openRight + rightW / 2, wallHeight / 2, 0);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }

  const topH = wallHeight - (sillH + openH);
  if (topH > 0.05) {
    const header = new THREE.Mesh(new THREE.BoxGeometry(openW, topH, thickness), wallMat);
    header.position.set(centerOffset, sillH + openH + topH / 2, 0);
    header.castShadow = true;
    g.add(header);
  }

  if (sillH > 0.05) {
    const sill = new THREE.Mesh(new THREE.BoxGeometry(openW, sillH, thickness), wallMat);
    sill.position.set(centerOffset, sillH / 2, 0);
    sill.castShadow = true;
    g.add(sill);
  }

  // Architectural window/door frame & glazing
  const frameMat = new THREE.MeshStandardMaterial({
    color: opening.type === 'door' ? '#6D4C34' : '#2C3138',
    roughness: 0.42,
    metalness: opening.type === 'window' ? 0.4 : 0.05,
  });
  const jambL = new THREE.Mesh(new THREE.BoxGeometry(0.06, openH, thickness + 0.04), frameMat);
  jambL.position.set(openLeft + 0.03, sillH + openH / 2, 0);
  g.add(jambL);

  const jambR = new THREE.Mesh(new THREE.BoxGeometry(0.06, openH, thickness + 0.04), frameMat);
  jambR.position.set(openRight - 0.03, sillH + openH / 2, 0);
  g.add(jambR);

  if (opening.type === 'window') {
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#BBD6E8',
      transparent: true,
      opacity: 0.34,
      roughness: 0.1,
      metalness: 0.2,
      depthWrite: false,
    });
    const glass = new THREE.Mesh(new THREE.BoxGeometry(openW - 0.1, openH - 0.06, 0.03), glassMat);
    glass.position.set(centerOffset, sillH + openH / 2, 0);
    g.add(glass);
  } else {
    // Slightly ajar wooden architectural door panel
    const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(openW - 0.12, openH - 0.04, 0.05), frameMat);
    doorPanel.position.set(openLeft + (openW - 0.12) / 2, openH / 2, 0.18);
    doorPanel.rotation.y = -0.35;
    g.add(doorPanel);
  }

  return g;
}

export const SceneViewport3D = forwardRef<SceneViewportHandle, SceneViewport3DProps>(
  function SceneViewport3D(
    {
      rooms,
      objects,
      sceneConfig,
      activeRoomId,
      selectedObjectId,
      cameraView,
      onSelectObject,
      onMoveObject,
      onRotateObject,
      onDeleteObject,
    },
    ref
  ) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const [webglError, setWebglError] = useState<string | null>(null);

    // Keep latest callbacks/props in refs so WebGLRenderer mounts strictly once
    const callbacksRef = useRef({
      onSelectObject,
      onMoveObject,
      onRotateObject,
      onDeleteObject,
    });
    callbacksRef.current = { onSelectObject, onMoveObject, onRotateObject, onDeleteObject };

    const selectedIdRef = useRef<string | null>(selectedObjectId);
    selectedIdRef.current = selectedObjectId;

    const objectsRef = useRef<SceneObject3D[]>(objects);
    objectsRef.current = objects;

    const engineRef = useRef<{
      renderer: THREE.WebGLRenderer;
      scene: THREE.Scene;
      camera: THREE.PerspectiveCamera;
      controls: OrbitControls;
      keyLight: THREE.DirectionalLight;
      hemiLight: THREE.HemisphereLight;
      fillLight: THREE.DirectionalLight;
      warmPointLight: THREE.PointLight;
      gridHelper: THREE.GridHelper;
      roomsGroup: THREE.Group;
      objectsGroup: THREE.Group;
      selectionRing: THREE.Mesh;
      textures: ProceduralTexturePack;
      isSoftwareGl: boolean;
      requestRender: () => void;
      transitionTo: (pos: THREE.Vector3, target: THREE.Vector3) => void;
    } | null>(null);

    useImperativeHandle(ref, () => ({
      setCameraView(mode: CameraViewMode, focusRoom?: RoomSpec | null) {
        const eng = engineRef.current;
        if (!eng) return;

        const cx = focusRoom ? focusRoom.offsetX : -1.6;
        const cz = focusRoom ? focusRoom.offsetZ : -1.4;
        const span = focusRoom ? Math.max(focusRoom.width, focusRoom.depth) : 14.8;

        const target = new THREE.Vector3(cx, 0.35, cz);
        let pos: THREE.Vector3;

        if (mode === 'top') {
          pos = new THREE.Vector3(cx, span * 1.48, cz + 0.01);
        } else if (mode === 'isometric') {
          pos = new THREE.Vector3(cx + span * 0.92, span * 0.92, cz + span * 0.92);
        } else if (mode === 'eye') {
          pos = new THREE.Vector3(cx + span * 0.42, 1.65, cz + span * 0.48);
          target.set(cx, 1.05, cz - 0.6);
        } else {
          pos = new THREE.Vector3(cx + span * 0.88, span * 0.82, cz + span * 1.08);
        }
        eng.transitionTo(pos, target);
      },
      captureScreenshot() {
        const eng = engineRef.current;
        if (!eng) return null;
        eng.renderer.render(eng.scene, eng.camera);
        return eng.renderer.domElement.toDataURL('image/png');
      },
    }));

    // 1. Mount Three.js WebGLRenderer, Scene, RoomEnvironment, OrbitControls ONCE
    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const isSoftwareGl = detectSoftwareWebGL();
      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
          preserveDrawingBuffer: false,
        });
      } catch {
        setWebglError('WebGL rendering context could not be initialized in this browser.');
        return;
      }

      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.1;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      const width = Math.max(container.clientWidth, 320);
      const height = Math.max(container.clientHeight, 260);
      renderer.setSize(width, height);
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#E2DDD3');
      scene.fog = new THREE.Fog('#E2DDD3', 32, 75);

      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTex;
      pmremGenerator.dispose();

      const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 160);
      camera.position.set(11.6, 11.4, 14.4);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.set(-1.6, 0.35, -1.4);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.07;
      controls.maxPolarAngle = Math.PI / 2 - 0.03;
      controls.minDistance = 2.2;
      controls.maxDistance = 42;
      controls.update();

      // Balanced 3-point warm/cool architectural lighting rig
      const hemiLight = new THREE.HemisphereLight(0xd9e8f5, 0x9c8e7a, 0.85);
      hemiLight.position.set(0, 20, 0);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight(0xfff5e4, 1.55);
      keyLight.position.set(12, 18, 10);
      keyLight.castShadow = !isSoftwareGl;
      keyLight.shadow.mapSize.width = 1024;
      keyLight.shadow.mapSize.height = 1024;
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 48;
      const d = 14;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
      scene.add(keyLight);

      const fillLight = new THREE.DirectionalLight(0xd2e2f7, 0.45);
      fillLight.position.set(-12, 9, -8);
      scene.add(fillLight);

      const warmPointLight = new THREE.PointLight(0xffcb80, 1.2, 16, 1.5);
      warmPointLight.position.set(-1.8, 2.5, 0.2);
      scene.add(warmPointLight);

      // Architectural ground apron + subtle reference grid
      const groundMat = new THREE.MeshStandardMaterial({
        color: '#E3DFD6',
        roughness: 0.92,
        metalness: 0.0,
      });
      const groundPlaneMesh = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), groundMat);
      groundPlaneMesh.rotation.x = -Math.PI / 2;
      groundPlaneMesh.position.y = -0.04;
      groundPlaneMesh.receiveShadow = true;
      scene.add(groundPlaneMesh);

      const gridHelper = new THREE.GridHelper(32, 32, '#C8C3B7', '#DCD8CE');
      gridHelper.position.y = -0.02;
      scene.add(gridHelper);

      const roomsGroup = new THREE.Group();
      const objectsGroup = new THREE.Group();
      scene.add(roomsGroup);
      scene.add(objectsGroup);

      // Selection indicator ring on floor
      const selectionRing = new THREE.Mesh(
        new THREE.RingGeometry(0.75, 0.88, 36),
        new THREE.MeshBasicMaterial({
          color: '#1E3A5F',
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
        })
      );
      selectionRing.rotation.x = -Math.PI / 2;
      selectionRing.position.y = 0.04;
      selectionRing.visible = false;
      scene.add(selectionRing);

      const maxAniso = isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
      const textures = createProceduralTexturePack(maxAniso);

      // On-demand render scheduler with software-WebGL fenceSync pacing
      let frameId = 0;
      let renderBusy = false;
      let renderDirty = false;
      let disposed = false;

      let camAnimTargetPos: THREE.Vector3 | null = null;
      let camAnimTargetLook: THREE.Vector3 | null = null;
      let lastAnimTime = performance.now();

      function afterDraw(cb: () => void) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (typeof gl.fenceSync === 'function') {
          const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          const poll = () => {
            if (disposed) return;
            const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
            if (status === gl.UNSIGNALED) {
              frameId = window.setTimeout(poll, 5);
            } else {
              if (sync) gl.deleteSync(sync);
              frameId = window.setTimeout(cb, 65);
            }
          };
          frameId = window.setTimeout(poll, 5);
        } else {
          frameId = window.setTimeout(cb, 65);
        }
      }

      function requestRender() {
        if (disposed) return;
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        renderBusy = true;
        frameId = requestAnimationFrame(() => {
          if (disposed) return;
          renderDirty = false;

          const now = performance.now();
          const dt = Math.min(0.08, (now - lastAnimTime) / 1000);
          lastAnimTime = now;

          let animating = false;
          if (camAnimTargetPos && camAnimTargetLook) {
            if (isSoftwareGl) {
              camera.position.copy(camAnimTargetPos);
              controls.target.copy(camAnimTargetLook);
              camAnimTargetPos = null;
              camAnimTargetLook = null;
            } else {
              const alpha = 1 - Math.exp(-7 * dt);
              camera.position.lerp(camAnimTargetPos, alpha);
              controls.target.lerp(camAnimTargetLook, alpha);
              if (
                camera.position.distanceTo(camAnimTargetPos) < 0.04 &&
                controls.target.distanceTo(camAnimTargetLook) < 0.04
              ) {
                camera.position.copy(camAnimTargetPos);
                controls.target.copy(camAnimTargetLook);
                camAnimTargetPos = null;
                camAnimTargetLook = null;
              } else {
                animating = true;
              }
            }
          }

          controls.update();
          renderer.render(scene, camera);

          const done = () => {
            renderBusy = false;
            if (animating || renderDirty) {
              requestRender();
            }
          };
          if (isSoftwareGl) afterDraw(done);
          else done();
        });
      }

      function transitionTo(pos: THREE.Vector3, target: THREE.Vector3) {
        camAnimTargetPos = pos.clone();
        camAnimTargetLook = target.clone();
        lastAnimTime = performance.now();
        requestRender();
      }

      controls.addEventListener('start', () => {
        camAnimTargetPos = null;
        camAnimTargetLook = null;
      });
      controls.addEventListener('change', () => {
        requestRender();
      });

      // Raycasting selection & ground-plane dragging (zero-allocation scratch vectors)
      const raycaster = new THREE.Raycaster();
      const pointerNdc = new THREE.Vector2();
      const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      const dragHit = new THREE.Vector3();
      const dragOffset = new THREE.Vector3();

      let draggingObjId: string | null = null;
      let draggingMesh: THREE.Object3D | null = null;
      let pointerDownX = 0;
      let pointerDownY = 0;
      let didDragMove = false;

      function setNdc(e: PointerEvent) {
        const rect = renderer.domElement.getBoundingClientRect();
        pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      }

      function findSelectableRoot(obj: THREE.Object3D | null): THREE.Object3D | null {
        let curr: THREE.Object3D | null = obj;
        while (curr) {
          if (curr.userData?.isSelectable && curr.userData?.objectId) return curr;
          curr = curr.parent;
        }
        return null;
      }

      const onPointerDown = (e: PointerEvent) => {
        if (e.button !== 0) return;
        pointerDownX = e.clientX;
        pointerDownY = e.clientY;
        didDragMove = false;
        setNdc(e);
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObjects(objectsGroup.children, true);
        const validHit = hits.find((h) => !h.object.userData?.ignoreRaycast);
        if (validHit) {
          const root = findSelectableRoot(validHit.object);
          if (root) {
            const hitId = String(root.userData.objectId);
            callbacksRef.current.onSelectObject(hitId);
            if (raycaster.ray.intersectPlane(dragPlane, dragHit)) {
              draggingObjId = hitId;
              draggingMesh = root;
              dragOffset.set(root.position.x - dragHit.x, 0, root.position.z - dragHit.z);
              controls.enabled = false;
            }
          }
        }
      };

      const onPointerMove = (e: PointerEvent) => {
        if (!draggingObjId || !draggingMesh) return;
        const dist = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
        if (dist < 4) return;
        didDragMove = true;
        setNdc(e);
        raycaster.setFromCamera(pointerNdc, camera);
        if (raycaster.ray.intersectPlane(dragPlane, dragHit)) {
          const nx = THREE.MathUtils.clamp(dragHit.x + dragOffset.x, -16, 16);
          const nz = THREE.MathUtils.clamp(dragHit.z + dragOffset.z, -16, 16);
          draggingMesh.position.x = nx;
          draggingMesh.position.z = nz;
          selectionRing.position.x = nx;
          selectionRing.position.z = nz;
          requestRender();
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        const dist = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
        if (draggingObjId && draggingMesh) {
          if (didDragMove) {
            callbacksRef.current.onMoveObject(draggingObjId, [
              Number(draggingMesh.position.x.toFixed(2)),
              Number(draggingMesh.position.y.toFixed(2)),
              Number(draggingMesh.position.z.toFixed(2)),
            ]);
          }
          draggingObjId = null;
          draggingMesh = null;
          controls.enabled = true;
        } else if (dist < 5 && e.button === 0) {
          setNdc(e);
          raycaster.setFromCamera(pointerNdc, camera);
          const hits = raycaster.intersectObjects(objectsGroup.children, true);
          const validHit = hits.find((h) => !h.object.userData?.ignoreRaycast);
          if (!validHit) {
            callbacksRef.current.onSelectObject(null);
          }
        }
      };

      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);

      const onKeyDown = (e: KeyboardEvent) => {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        const activeId = selectedIdRef.current;
        if (!activeId) return;
        const current = objectsRef.current.find((o) => o.id === activeId);
        if (!current) return;

        const step = e.shiftKey ? 0.4 : 0.15;
        if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
          e.preventDefault();
          callbacksRef.current.onMoveObject(activeId, [
            Number((current.position[0] - step).toFixed(2)),
            current.position[1],
            current.position[2],
          ]);
        } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
          e.preventDefault();
          callbacksRef.current.onMoveObject(activeId, [
            Number((current.position[0] + step).toFixed(2)),
            current.position[1],
            current.position[2],
          ]);
        } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
          e.preventDefault();
          callbacksRef.current.onMoveObject(activeId, [
            current.position[0],
            current.position[1],
            Number((current.position[2] - step).toFixed(2)),
          ]);
        } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
          e.preventDefault();
          callbacksRef.current.onMoveObject(activeId, [
            current.position[0],
            current.position[1],
            Number((current.position[2] + step).toFixed(2)),
          ]);
        } else if (e.key === 'r' || e.key === 'R') {
          callbacksRef.current.onRotateObject?.(activeId, 15);
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
          callbacksRef.current.onDeleteObject?.(activeId);
        } else if (e.key === 'Escape') {
          callbacksRef.current.onSelectObject(null);
        }
      };
      window.addEventListener('keydown', onKeyDown);

      const onContextLost = (e: Event) => {
        e.preventDefault();
        setWebglError('WebGL context temporarily lost. Refresh or switch views to restore.');
      };
      const onContextRestored = () => {
        setWebglError(null);
        requestRender();
      };
      renderer.domElement.addEventListener('webglcontextlost', onContextLost);
      renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

      const resizeObserver = new ResizeObserver(() => {
        if (!container || disposed) return;
        const w = Math.max(container.clientWidth, 240);
        const h = Math.max(container.clientHeight, 220);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      });
      resizeObserver.observe(container);

      engineRef.current = {
        renderer,
        scene,
        camera,
        controls,
        keyLight,
        hemiLight,
        fillLight,
        warmPointLight,
        gridHelper,
        roomsGroup,
        objectsGroup,
        selectionRing,
        textures,
        isSoftwareGl,
        requestRender,
        transitionTo,
      };

      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }
      requestRender();

      return () => {
        disposed = true;
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        resizeObserver.disconnect();
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('keydown', onKeyDown);
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
        renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
        controls.dispose();
        disposeHierarchy(roomsGroup);
        disposeHierarchy(objectsGroup);
        textures.dispose();
        envTex.dispose();
        groundPlaneMesh.geometry.dispose();
        groundMat.dispose();
        renderer.dispose();
        engineRef.current = null;
      };
    }, []);

    // 2. Sync Rooms Geometry & Architectural Walls
    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;

      disposeHierarchy(eng.roomsGroup);
      eng.roomsGroup.clear();

      const visibleRooms =
        activeRoomId === 'all' ? rooms : rooms.filter((r) => r.id === activeRoomId);

      const wallThick = 0.14;

      visibleRooms.forEach((room) => {
        const roomContainer = new THREE.Group();
        roomContainer.position.set(room.offsetX, 0, room.offsetZ);

        // Floor slab with procedural PBR material
        const floorPack = eng.textures.floors[room.floorMaterial] || eng.textures.floors.travertine;
        const floorMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: floorPack.map,
          bumpMap: floorPack.bumpMap,
          bumpScale: 0.015,
          roughness: room.floorMaterial === 'marble' ? 0.28 : room.floorMaterial === 'teak' ? 0.54 : 0.65,
          metalness: 0.04,
        });
        const floorMesh = new THREE.Mesh(
          new THREE.BoxGeometry(room.width, 0.06, room.depth),
          floorMat
        );
        floorMesh.position.y = -0.02;
        floorMesh.receiveShadow = true;
        roomContainer.add(floorMesh);

        // Architectural baseboard trim
        const wallMat = new THREE.MeshStandardMaterial({
          color: room.wallColor || '#F2EFE9',
          bumpMap: eng.textures.wallBump,
          bumpScale: 0.008,
          roughness: 0.84,
          metalness: 0.01,
        });

        const isBalcony = room.category === 'Balcony';
        const fullWallH = isBalcony ? 1.05 : room.height;
        const frontWallH = isBalcony ? 1.05 : sceneConfig.wallCutaway ? 0.42 : room.height;

        if (isBalcony) {
          // Glass architectural balcony railing on south/east/west edges
          const glassRailMat = new THREE.MeshStandardMaterial({
            color: '#C7DDE8',
            transparent: true,
            opacity: 0.32,
            roughness: 0.1,
            metalness: 0.25,
            depthWrite: false,
          });
          const railCapMat = new THREE.MeshStandardMaterial({
            color: '#2A2D33',
            roughness: 0.35,
            metalness: 0.65,
          });
          const southRail = new THREE.Mesh(
            new THREE.BoxGeometry(room.width, 1.02, 0.04),
            glassRailMat
          );
          southRail.position.set(0, 0.52, room.depth / 2);
          roomContainer.add(southRail);

          const topRail = new THREE.Mesh(
            new THREE.BoxGeometry(room.width + 0.06, 0.05, 0.07),
            railCapMat
          );
          topRail.position.set(0, 1.05, room.depth / 2);
          roomContainer.add(topRail);

          [-room.width / 2, room.width / 2].forEach((rx) => {
            const sideGlass = new THREE.Mesh(
              new THREE.BoxGeometry(0.04, 1.02, room.depth),
              glassRailMat
            );
            sideGlass.position.set(rx, 0.52, 0);
            roomContainer.add(sideGlass);
          });
        } else {
          // North wall (back — full height)
          const northOpening = room.openings.find((o) => o.wall === 'north');
          const northWall = buildWallWithOpening(room.width, fullWallH, wallThick, wallMat, northOpening);
          northWall.position.set(0, 0, -room.depth / 2);
          roomContainer.add(northWall);

          // West wall (left — full height)
          const westOpening = room.openings.find((o) => o.wall === 'west');
          const westWall = buildWallWithOpening(room.depth, fullWallH, wallThick, wallMat, westOpening);
          westWall.rotation.y = Math.PI / 2;
          westWall.position.set(-room.width / 2, 0, 0);
          roomContainer.add(westWall);

          // East wall (cutaway or full)
          const eastOpening = room.openings.find((o) => o.wall === 'east');
          const eastWall = buildWallWithOpening(
            room.depth,
            frontWallH,
            wallThick,
            wallMat,
            sceneConfig.wallCutaway ? undefined : eastOpening
          );
          eastWall.rotation.y = Math.PI / 2;
          eastWall.position.set(room.width / 2, 0, 0);
          roomContainer.add(eastWall);

          // South wall (front — cutaway so interior is always crystal clear)
          const southOpening = room.openings.find((o) => o.wall === 'south');
          const southWall = buildWallWithOpening(
            room.width,
            frontWallH,
            wallThick,
            wallMat,
            sceneConfig.wallCutaway ? undefined : southOpening
          );
          southWall.position.set(0, 0, room.depth / 2);
          roomContainer.add(southWall);
        }

        eng.roomsGroup.add(roomContainer);
      });

      eng.requestRender();
    }, [rooms, activeRoomId, sceneConfig.wallCutaway]);

    // 3. Sync 3D Furniture & Decor Objects + Selection Ring
    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;

      disposeHierarchy(eng.objectsGroup);
      eng.objectsGroup.clear();

      const visibleObjects =
        activeRoomId === 'all' ? objects : objects.filter((o) => o.roomId === activeRoomId);

      let selectedObj: SceneObject3D | undefined;

      visibleObjects.forEach((item) => {
        const meshGroup = buildProceduralFurnitureGroup(item, eng.textures.contactShadow);
        meshGroup.position.set(item.position[0], item.position[1], item.position[2]);
        meshGroup.rotation.y = THREE.MathUtils.degToRad(item.rotationY);
        meshGroup.scale.set(item.scale[0], item.scale[1], item.scale[2]);
        eng.objectsGroup.add(meshGroup);

        if (item.id === selectedObjectId) {
          selectedObj = item;
        }
      });

      if (selectedObj) {
        const radius =
          Math.max(
            selectedObj.dimensions.width * selectedObj.scale[0],
            selectedObj.dimensions.depth * selectedObj.scale[2]
          ) * 0.62;
        eng.selectionRing.scale.set(radius, radius, 1);
        eng.selectionRing.position.set(selectedObj.position[0], 0.045, selectedObj.position[2]);
        eng.selectionRing.visible = true;
      } else {
        eng.selectionRing.visible = false;
      }

      eng.requestRender();
    }, [objects, activeRoomId, selectedObjectId]);

    // 4. Sync Lighting Preset, Ambient Intensity & Grid
    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;

      const cfg = LIGHTING_CONFIGS[sceneConfig.lightingPreset] || LIGHTING_CONFIGS.morning;
      eng.scene.background = new THREE.Color(cfg.bg);
      eng.scene.fog = new THREE.Fog(cfg.fog, 26, 65);
      eng.renderer.toneMappingExposure = cfg.exposure;

      const mult = THREE.MathUtils.clamp(sceneConfig.ambientIntensity || 0.72, 0.25, 1.5);
      eng.keyLight.color.setHex(cfg.keyColor);
      eng.keyLight.intensity = cfg.keyIntensity * (0.7 + mult * 0.45);
      eng.keyLight.position.set(...cfg.keyPos);

      eng.hemiLight.color.setHex(cfg.hemiSky);
      eng.hemiLight.groundColor.setHex(cfg.hemiGround);
      eng.hemiLight.intensity = cfg.hemiIntensity * (0.65 + mult * 0.5);

      eng.warmPointLight.intensity = sceneConfig.lightingPreset === 'evening' ? 2.4 : 0.85;
      eng.gridHelper.visible = sceneConfig.showGrid;
      eng.requestRender();
    }, [sceneConfig.lightingPreset, sceneConfig.ambientIntensity, sceneConfig.showGrid]);

    if (webglError) {
      return (
        <div
          data-testid="studio-3d-fallback"
          className="flex h-full w-full flex-col items-center justify-center bg-[#ECEAE4] p-8 text-center"
        >
          <p className="font-display text-lg font-semibold text-[#141518]">3D Viewport Unavailable</p>
          <p className="mt-2 max-w-md text-sm text-[#5F6168]">{webglError}</p>
        </div>
      );
    }

    return (
      <div
        ref={mountRef}
        data-testid="studio-3d-canvas"
        data-object-count={objects.length}
        data-room-count={rooms.length}
        data-lighting={sceneConfig.lightingPreset}
        data-camera-view={cameraView || 'perspective'}
        className="h-full w-full cursor-grab active:cursor-grabbing"
        aria-label="Interactive 3D architectural spatial studio canvas"
      />
    );
  }
);
