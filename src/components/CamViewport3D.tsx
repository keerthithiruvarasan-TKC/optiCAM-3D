'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  Box,
  Crosshair,
  Eye,
  Layers,
  Lock,
  Pause,
  Play,
  RotateCcw,
  SquareMousePointer,
} from 'lucide-react';
import { ParsedPartMesh } from '@/lib/cam/cadParsers';
import {
  ClampingZone,
  MachiningArea,
  OperationResult,
  StockDimensions,
  ToolDefinition,
} from '@/lib/cam/types';
import {
  buildComponentCadSolidGroup,
  buildFixtureClamping3DGroup,
  buildStepGradeTool3DGroup,
  CadDisplayStyle,
  camToThreeVec,
} from '@/lib/client/cadSceneBuilder';
import { OcctParsedMesh } from '@/lib/client/occtLoader';

export type ViewportDrawMode = 'none' | 'area' | 'clamp';

export function buildToolMeshFromDefinition(
  tool: ToolDefinition,
  stepMesh?: OcctParsedMesh
): THREE.Group {
  return buildStepGradeTool3DGroup(tool, stepMesh);
}

interface CamViewport3DProps {
  stock: StockDimensions;
  partMesh?: ParsedPartMesh | null;
  clampingZones?: ClampingZone[];
  areas: MachiningArea[];
  operations: OperationResult[];
  tools: ToolDefinition[];
  selectedAreaId: string | null;
  onSelectArea: (areaId: string) => void;
  stepMeshes: Record<string, OcctParsedMesh>;
  drawMode: ViewportDrawMode;
  onSetDrawMode: (mode: ViewportDrawMode) => void;
  onCreateAreaFromDraw: (rect: {
    x: number;
    y: number;
    width: number;
    length: number;
  }) => void;
  onCreateClampFromDraw: (rect: {
    x: number;
    y: number;
    width: number;
    length: number;
  }) => void;
}

interface TimelineSample {
  x: number;
  y: number;
  z: number;
  op: OperationResult;
  segType: string;
  cumTimeSec: number;
}

export function CamViewport3D({
  stock,
  partMesh,
  clampingZones = [],
  areas,
  operations,
  tools,
  selectedAreaId,
  onSelectArea,
  stepMeshes,
  drawMode,
  onSetDrawMode,
  onCreateAreaFromDraw,
  onCreateClampFromDraw,
}: CamViewport3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const dynamicGroupRef = useRef<THREE.Group | null>(null);
  const toolAnchorRef = useRef<THREE.Group | null>(null);
  const stockTopPlaneRef = useRef<THREE.Mesh | null>(null);
  const clickableMeshesRef = useRef<THREE.Object3D[]>([]);
  const dragPreviewMeshRef = useRef<THREE.Mesh | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [speedMult, setSpeedMult] = useState<number>(8);
  const [progress, setProgress] = useState(0);

  const [cadStyle, setCadStyle] = useState<CadDisplayStyle>('shaded_edges');
  const [showRawBlank, setShowRawBlank] = useState(true);
  const [showClamps, setShowClamps] = useState(true);
  const [showToolpaths, setShowToolpaths] = useState(true);
  const [showRapids, setShowRapids] = useState(false);

  const progressRef = useRef(0);
  const isPlayingRef = useRef(false);
  const speedMultRef = useRef(8);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);
  useEffect(() => {
    speedMultRef.current = speedMult;
  }, [speedMult]);

  const timeline = useMemo(() => {
    const samples: TimelineSample[] = [];
    let cumTime = 0;

    for (const op of operations) {
      for (const seg of op.segments) {
        const feed = Math.max(100, seg.feedMmMin || 1000);
        for (let i = 0; i < seg.points.length; i++) {
          const [px, py, pz] = seg.points[i];
          if (i > 0) {
            const [qx, qy, qz] = seg.points[i - 1];
            const dist = Math.hypot(px - qx, py - qy, pz - qz);
            cumTime += (dist / feed) * 60;
          }
          samples.push({
            x: px,
            y: py,
            z: pz,
            op,
            segType: seg.type,
            cumTimeSec: cumTime,
          });
        }
      }
    }
    return {
      samples,
      totalSimSec: Math.max(0.1, cumTime),
    };
  }, [operations]);

  const timelineRef = useRef(timeline);
  useEffect(() => {
    timelineRef.current = timeline;
  }, [timeline]);

  const currentSample = useMemo(() => {
    if (timeline.samples.length === 0) return null;
    const targetTime = progress * timeline.totalSimSec;
    let chosen = timeline.samples[0];
    for (let i = 0; i < timeline.samples.length; i++) {
      if (timeline.samples[i].cumTimeSec >= targetTime) {
        chosen = timeline.samples[i];
        break;
      }
      chosen = timeline.samples[i];
    }
    return chosen;
  }, [progress, timeline]);

  // Initialize CAD PBR WebGL Studio Scene
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    // Sleek dark-slate CAD studio backdrop
    scene.background = new THREE.Color(0x0b1220);
    sceneRef.current = scene;

    const span = Math.max(stock.lengthX, stock.widthY, stock.thicknessZ, 60);
    const camera = new THREE.PerspectiveCamera(
      40,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.5,
      4000
    );
    camera.position.set(span * 0.95, span * 0.85, span * 1.05);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.appendChild(renderer.domElement);

    // PBR Studio Image-Based Lighting (RoomEnvironment) for lifelike metal reflections!
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, -stock.thicknessZ / 2, 0);
    controls.update();
    controlsRef.current = controls;

    // Key & rim directional studio lights
    scene.add(new THREE.AmbientLight(0xe2e8f0, 0.35));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.25);
    keyLight.position.set(180, 260, 150);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.5);
    rimLight.position.set(-160, 100, -140);
    scene.add(rimLight);

    // Precision CAD Machine Table Grid
    const gridSpan = Math.max(320, Math.ceil((span * 2.4) / 20) * 20);
    const grid = new THREE.GridHelper(gridSpan, Math.round(gridSpan / 10), 0x1e293b, 0x111827);
    grid.position.y = -stock.thicknessZ - 14;
    scene.add(grid);

    // Work Offset G54 Datum Triad at Top Center / Corner
    const axes = new THREE.AxesHelper(Math.max(20, span * 0.18));
    axes.position.set(-stock.lengthX / 2, 0.2, stock.widthY / 2);
    scene.add(axes);

    const dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);
    dynamicGroupRef.current = dynamicGroup;

    const toolAnchor = new THREE.Group();
    scene.add(toolAnchor);
    toolAnchorRef.current = toolAnchor;

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    let lastFrame = performance.now();
    let rafId = 0;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.1, (now - lastFrame) / 1000);
      lastFrame = now;

      const tl = timelineRef.current;
      if (isPlayingRef.current && tl.samples.length > 1) {
        const nextP =
          progressRef.current + (dt * speedMultRef.current) / Math.max(0.5, tl.totalSimSec);
        if (nextP >= 1) {
          progressRef.current = 1;
          setProgress(1);
          setIsPlaying(false);
        } else {
          progressRef.current = nextP;
          setProgress(nextP);
        }
      }

      if (toolAnchorRef.current) {
        if (tl.samples.length > 0) {
          const targetSec = progressRef.current * tl.totalSimSec;
          let idx = 0;
          for (let i = 0; i < tl.samples.length - 1; i++) {
            if (tl.samples[i + 1].cumTimeSec >= targetSec) {
              idx = i;
              break;
            }
            idx = i;
          }
          const s0 = tl.samples[idx];
          const s1 = tl.samples[Math.min(tl.samples.length - 1, idx + 1)];
          const spanSec = Math.max(0.0001, s1.cumTimeSec - s0.cumTimeSec);
          const alpha = Math.max(0, Math.min(1, (targetSec - s0.cumTimeSec) / spanSec));
          const ix = s0.x + (s1.x - s0.x) * alpha;
          const iy = s0.y + (s1.y - s0.y) * alpha;
          const iz = s0.z + (s1.z - s0.z) * alpha;
          toolAnchorRef.current.position.copy(camToThreeVec(ix, iy, iz));
        } else {
          // Park spindle cleanly above G54 datum when no machining areas exist yet
          toolAnchorRef.current.position.set(0, 14, 0);
        }
        const spinRate = isPlayingRef.current ? 20 : 1.6;
        toolAnchorRef.current.rotation.y += dt * spinRate;
      }

      controls.update();
      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.dispose();
      envTexture.dispose();
      pmremGenerator.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [stock.lengthX, stock.widthY, stock.thicknessZ]);

  // Rebuild 3D CAD Component Solid, 3D Fixture Clamps, Area Boundaries & Toolpaths
  useEffect(() => {
    const group = dynamicGroupRef.current;
    if (!group) return;

    while (group.children.length > 0) {
      group.remove(group.children[0]);
    }
    clickableMeshesRef.current = [];
    stockTopPlaneRef.current = null;

    // 1. Exact 3D Component CAD Solid + Optional Ghosted Raw Stock Blank
    const componentSolid = buildComponentCadSolidGroup({
      stock,
      partMesh,
      areas,
      style: cadStyle,
      showRawBlankGhost: showRawBlank,
    });
    group.add(componentSolid);

    // 2. Realistic 3D Workholding Hardware (Vise Jaws / Strap Clamps / 3-Jaw Chuck / Zero-Point)
    if (showClamps && clampingZones.length > 0) {
      const fixtureGroup = buildFixtureClamping3DGroup(clampingZones, stock);
      group.add(fixtureGroup);
    }

    // Invisible top-plane raycast target for Draw-Area and Draw-Clamp modes
    const planeGeo = new THREE.PlaneGeometry(stock.lengthX * 1.6, stock.widthY * 1.6);
    planeGeo.rotateX(-Math.PI / 2);
    const topPlane = new THREE.Mesh(
      planeGeo,
      new THREE.MeshBasicMaterial({ visible: false })
    );
    topPlane.position.set(0, 0.1, 0);
    group.add(topPlane);
    stockTopPlaneRef.current = topPlane;

    // 3. Subtle CAD Boundary Outlines for Machining Areas (clickable without hiding the 3D metal solid!)
    for (const area of areas) {
      if (!area.enabled) continue;
      const depth = Math.max(0.3, area.zTop - area.zBottom);
      const isSelected = area.id === selectedAreaId;
      const opResult = operations.find((o) => o.areaId === area.id);

      let geo: THREE.BufferGeometry;
      if (area.shape === 'circle') {
        geo = new THREE.CylinderGeometry(area.width / 2, area.width / 2, depth, 28);
      } else {
        geo = new THREE.BoxGeometry(
          Math.max(1, area.width),
          depth,
          Math.max(1, area.length)
        );
      }

      // Almost invisible raycast hit volume + crisp wireframe boundary when selected or overloaded
      const hitMesh = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          color: 0x22d3ee,
          transparent: true,
          opacity: isSelected ? 0.12 : 0.01,
          depthWrite: false,
        })
      );
      hitMesh.position.copy(camToThreeVec(area.x, area.y, (area.zTop + area.zBottom) / 2));
      hitMesh.userData = { areaId: area.id };
      group.add(hitMesh);
      clickableMeshesRef.current.push(hitMesh);

      if (isSelected || opResult?.status === 'overload') {
        const wireColor = opResult?.status === 'overload' ? 0xef4444 : 0x22d3ee;
        const wire = new THREE.LineSegments(
          new THREE.EdgesGeometry(geo),
          new THREE.LineBasicMaterial({ color: wireColor })
        );
        wire.position.copy(hitMesh.position);
        group.add(wire);
      }
    }

    // 4. 3D Toolpaths
    if (showToolpaths) {
      for (const op of operations) {
        const isSelectedOp = op.areaId === selectedAreaId;
        for (const seg of op.segments) {
          if (seg.type === 'rapid' && !showRapids) continue;
          if (seg.points.length < 2) continue;

          const pts = seg.points.map(([x, y, z]) => camToThreeVec(x, y, z + 0.15));
          const geo = new THREE.BufferGeometry().setFromPoints(pts);

          let color = 0x06b6d4;
          let opacity = isSelectedOp ? 0.96 : 0.35;
          if (seg.type === 'rapid') {
            color = 0xf43f5e;
            opacity = isSelectedOp ? 0.6 : 0.18;
          } else if (seg.type === 'ramp') {
            color = 0xf59e0b;
          } else if (seg.type === 'link') {
            color = 0xa855f7;
            opacity = isSelectedOp ? 0.75 : 0.25;
          } else if (op.cycle === 'trochoidal_hem' || op.cycle === 'high_feed') {
            color = isSelectedOp ? 0x34d399 : 0x10b981;
          }

          group.add(
            new THREE.Line(
              geo,
              new THREE.LineBasicMaterial({ color, transparent: true, opacity })
            )
          );
        }
      }
    }
  }, [
    stock,
    partMesh,
    clampingZones,
    areas,
    operations,
    selectedAreaId,
    cadStyle,
    showRawBlank,
    showClamps,
    showToolpaths,
    showRapids,
  ]);

  // Swap 3D STEP-Grade Tool Model
  const activeTool = useMemo(() => {
    const activeOpId = currentSample?.op.toolId;
    const selectedArea = areas.find((a) => a.id === selectedAreaId);
    const targetToolId =
      (isPlaying && activeOpId) || selectedArea?.assignedToolId || tools[0]?.id;
    return tools.find((t) => t.id === targetToolId) ?? tools[0];
  }, [currentSample, areas, selectedAreaId, isPlaying, tools]);

  useEffect(() => {
    const anchor = toolAnchorRef.current;
    if (!anchor || !activeTool) return;
    while (anchor.children.length > 0) {
      anchor.remove(anchor.children[0]);
    }
    const toolModel = buildStepGradeTool3DGroup(
      activeTool,
      stepMeshes[activeTool.id]
    );
    anchor.add(toolModel);

    if (!isPlaying) {
      if (timeline.samples.length > 0) {
        const firstMatch =
          timeline.samples.find((s) => s.op.areaId === selectedAreaId) ??
          timeline.samples[0];
        anchor.position.copy(camToThreeVec(firstMatch.x, firstMatch.y, firstMatch.z));
      } else {
        anchor.position.set(0, 14, 0);
      }
    }
  }, [activeTool, stepMeshes, selectedAreaId, isPlaying, timeline]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (controls) {
      controls.enabled = drawMode === 'none';
    }
  }, [drawMode]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let dragStart: THREE.Vector3 | null = null;

    const getPointerNDC = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      const camera = cameraRef.current;
      if (!camera) return;
      getPointerNDC(e);
      raycaster.setFromCamera(pointer, camera);

      if (drawMode !== 'none' && stockTopPlaneRef.current) {
        const hits = raycaster.intersectObject(stockTopPlaneRef.current, false);
        if (hits.length > 0) {
          dragStart = hits[0].point.clone();
        }
        return;
      }

      const hits = raycaster.intersectObjects(clickableMeshesRef.current, false);
      if (hits.length > 0 && hits[0].object.userData?.areaId) {
        onSelectArea(hits[0].object.userData.areaId as string);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (
        drawMode === 'none' ||
        !dragStart ||
        !cameraRef.current ||
        !stockTopPlaneRef.current ||
        !sceneRef.current
      )
        return;
      getPointerNDC(e);
      raycaster.setFromCamera(pointer, cameraRef.current);
      const hits = raycaster.intersectObject(stockTopPlaneRef.current, false);
      if (hits.length > 0) {
        const pt = hits[0].point;
        const w = Math.max(4, Math.abs(pt.x - dragStart.x));
        const l = Math.max(4, Math.abs(pt.z - dragStart.z));
        const cx = (pt.x + dragStart.x) / 2;
        const cz = (pt.z + dragStart.z) / 2;

        if (!dragPreviewMeshRef.current) {
          const geo = new THREE.BoxGeometry(1, 2, 1);
          const mat = new THREE.MeshBasicMaterial({
            color: drawMode === 'clamp' ? 0xf59e0b : 0x10b981,
            transparent: true,
            opacity: 0.5,
          });
          dragPreviewMeshRef.current = new THREE.Mesh(geo, mat);
          sceneRef.current.add(dragPreviewMeshRef.current);
        }
        dragPreviewMeshRef.current.scale.set(w, 1, l);
        dragPreviewMeshRef.current.position.set(cx, 0.5, cz);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (
        drawMode === 'none' ||
        !dragStart ||
        !cameraRef.current ||
        !stockTopPlaneRef.current
      )
        return;
      getPointerNDC(e);
      raycaster.setFromCamera(pointer, cameraRef.current);
      const hits = raycaster.intersectObject(stockTopPlaneRef.current, false);

      if (dragPreviewMeshRef.current && sceneRef.current) {
        sceneRef.current.remove(dragPreviewMeshRef.current);
        dragPreviewMeshRef.current = null;
      }

      if (hits.length > 0) {
        const pt = hits[0].point;
        const width = Math.max(8, Math.round(Math.abs(pt.x - dragStart.x)));
        const length = Math.max(8, Math.round(Math.abs(pt.z - dragStart.z)));
        const camX = Math.round((pt.x + dragStart.x) / 2);
        const camY = Math.round(-(pt.z + dragStart.z) / 2);
        if (drawMode === 'clamp') {
          onCreateClampFromDraw({ x: camX, y: camY, width, length });
        } else {
          onCreateAreaFromDraw({ x: camX, y: camY, width, length });
        }
      }
      dragStart = null;
    };

    container.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      container.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [drawMode, onCreateAreaFromDraw, onCreateClampFromDraw, onSelectArea]);

  const setCameraPreset = (preset: 'iso' | 'top' | 'front' | 'side') => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const span = Math.max(stock.lengthX, stock.widthY, stock.thicknessZ, 60);
    ctrl.target.set(0, -stock.thicknessZ / 2, 0);
    if (preset === 'iso') cam.position.set(span * 0.95, span * 0.85, span * 1.05);
    else if (preset === 'top') cam.position.set(0, span * 1.55, 0.1);
    else if (preset === 'front') cam.position.set(0, 18, span * 1.45);
    else cam.position.set(span * 1.45, 18, 0);
    ctrl.update();
  };

  const handleScrub = (val: number) => {
    progressRef.current = val;
    setProgress(val);
    setIsPlaying(false);
  };

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden rounded-xl border border-slate-800 bg-[#0b1220]">
      {/* Top Floating CAD Studio Toolbar */}
      <div className="pointer-events-none absolute left-3 right-3 top-3 z-10 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900/90 p-1 backdrop-blur">
          {(['iso', 'top', 'front', 'side'] as const).map((v) => (
            <button
              key={v}
              onClick={() => setCameraPreset(v)}
              className="rounded px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-300 hover:bg-slate-800 hover:text-cyan-300 transition"
            >
              {v}
            </button>
          ))}
          <div className="mx-0.5 h-4 w-px bg-slate-700" />
          <select
            value={cadStyle}
            onChange={(e) => setCadStyle(e.target.value as CadDisplayStyle)}
            className="rounded bg-slate-950 px-1.5 py-1 text-[10px] font-semibold text-cyan-300 border border-slate-700 focus:outline-none"
            title="3D CAD Solid Shading Style"
          >
            <option value="shaded_edges">CAD Shaded + Edges</option>
            <option value="shaded">Shaded Smooth</option>
            <option value="xray">X-Ray Translucent</option>
            <option value="wireframe">B-Rep Wireframe</option>
          </select>
          <button
            onClick={() => setShowRawBlank((s) => !s)}
            className={`flex items-center gap-1 rounded px-2 py-1 text-[10px] font-semibold transition ${
              showRawBlank ? 'bg-slate-800 text-cyan-300' : 'text-slate-500 hover:text-slate-300'
            }`}
            title="Toggle Ghosted Raw Stock Blank Envelope"
          >
            <Box className="h-3 w-3" /> Blank
          </button>
          <button
            onClick={() => setShowClamps((c) => !c)}
            className={`flex items-center gap-1 rounded px-2 py-1 text-[10px] font-semibold transition ${
              showClamps ? 'bg-slate-800 text-amber-300' : 'text-slate-500 hover:text-slate-300'
            }`}
          >
            <Lock className="h-3 w-3" /> Clamps
          </button>
          <button
            onClick={() => setShowToolpaths((t) => !t)}
            className={`flex items-center gap-1 rounded px-2 py-1 text-[10px] font-semibold transition ${
              showToolpaths ? 'bg-slate-800 text-emerald-300' : 'text-slate-500 hover:text-slate-300'
            }`}
          >
            <Layers className="h-3 w-3" /> Paths
          </button>
          <button
            onClick={() => setShowRapids((r) => !r)}
            className={`flex items-center gap-1 rounded px-2 py-1 text-[10px] font-semibold transition ${
              showRapids ? 'bg-slate-800 text-rose-300' : 'text-slate-500 hover:text-slate-300'
            }`}
          >
            <Eye className="h-3 w-3" /> Rapids
          </button>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            onClick={() => onSetDrawMode(drawMode === 'clamp' ? 'none' : 'clamp')}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold shadow-lg transition ${
              drawMode === 'clamp'
                ? 'border-amber-400 bg-amber-500 text-slate-950 animate-pulse'
                : 'border-slate-700/80 bg-slate-900/90 text-amber-300 hover:border-amber-500/60'
            }`}
            title="Click & drag on 3D component to place a strap/toe clamp"
          >
            <Lock className="h-3 w-3" />
            <span>{drawMode === 'clamp' ? 'Drag Clamp...' : 'Draw Clamp'}</span>
          </button>

          <button
            onClick={() => onSetDrawMode(drawMode === 'area' ? 'none' : 'area')}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold shadow-lg transition ${
              drawMode === 'area'
                ? 'border-emerald-400 bg-emerald-500 text-slate-950 animate-pulse'
                : 'border-slate-700/80 bg-slate-900/90 text-slate-200 hover:border-cyan-500/60'
            }`}
            title="Click & drag on 3D component to define a machining area"
          >
            <SquareMousePointer className="h-3.5 w-3.5" />
            <span>{drawMode === 'area' ? 'Drag Area...' : 'Draw Area'}</span>
          </button>
        </div>
      </div>

      {/* Live CNC Telemetry HUD */}
      <div className="pointer-events-none absolute right-3 top-14 z-10 w-56 rounded-lg border border-slate-800/90 bg-slate-950/85 p-2.5 font-mono text-[11px] backdrop-blur">
        <div className="mb-1 flex items-center justify-between border-b border-slate-800 pb-1">
          <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-cyan-400">
            <Crosshair className="h-3 w-3" /> {activeTool?.toolNumber ?? 'T01'} 3D STEP
          </span>
          <span className="text-[10px] text-slate-400">
            {currentSample?.op.controllerCycleCode ?? 'READY'}
          </span>
        </div>
        <div className="truncate text-[10px] text-slate-200 font-sans font-semibold mb-1">
          {activeTool?.name ?? 'Active Tool'}
        </div>
        <div className="grid grid-cols-3 gap-1 text-slate-300 tabular-nums text-[10px]">
          <div>X {(currentSample?.x ?? 0).toFixed(1)}</div>
          <div>Y {(currentSample?.y ?? 0).toFixed(1)}</div>
          <div>Z {(currentSample?.z ?? 14).toFixed(1)}</div>
        </div>
        <div className="mt-1.5 grid grid-cols-2 gap-x-2 gap-y-0.5 border-t border-slate-800/80 pt-1.5 text-[10px] tabular-nums">
          <div className="text-slate-400">
            RPM:{' '}
            <span className="text-slate-100 font-semibold">
              {currentSample?.op.rpm ?? 0}
            </span>
          </div>
          <div className="text-slate-400">
            Feed:{' '}
            <span className="text-slate-100 font-semibold">
              {currentSample?.op.feedMmMin ?? 0}
            </span>
          </div>
          <div className="text-slate-400">
            Power:{' '}
            <span className="text-cyan-300 font-semibold">
              {currentSample?.op.motorPowerKw.toFixed(2) ?? '0.00'} kW
            </span>
          </div>
          <div className="text-slate-400">
            Torque:{' '}
            <span className="text-amber-300 font-semibold">
              {currentSample?.op.torqueNm.toFixed(1) ?? '0.0'} Nm
            </span>
          </div>
        </div>
      </div>

      {/* Three.js Canvas Mount */}
      <div
        ref={containerRef}
        className={`h-full w-full flex-1 ${
          drawMode !== 'none' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
        }`}
      />

      {/* Bottom Simulation Playback Bar */}
      <div className="flex items-center gap-3 border-t border-slate-800 bg-slate-900/95 px-3 py-2">
        <button
          onClick={() => {
            if (progress >= 0.999) {
              progressRef.current = 0;
              setProgress(0);
            }
            setIsPlaying((p) => !p);
          }}
          className="flex h-7 w-7 items-center justify-center rounded-md bg-cyan-500 text-slate-950 hover:bg-cyan-400 transition"
          title={isPlaying ? 'Pause Simulation' : 'Play 3D Toolpath Simulation'}
        >
          {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </button>
        <button
          onClick={() => {
            setIsPlaying(false);
            progressRef.current = 0;
            setProgress(0);
          }}
          className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-700 bg-slate-800 text-slate-300 hover:text-white transition"
          title="Reset Simulation"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        <input
          type="range"
          min={0}
          max={1}
          step={0.002}
          value={progress}
          onChange={(e) => handleScrub(Number(e.target.value))}
          className="h-1.5 flex-1 cursor-pointer accent-cyan-400"
        />

        <span className="font-mono text-[11px] text-slate-300 tabular-nums w-12 text-right">
          {Math.round(progress * 100)}%
        </span>

        <div className="flex items-center gap-1 rounded border border-slate-700 bg-slate-950 p-0.5">
          {[1, 8, 25, 60].map((sp) => (
            <button
              key={sp}
              onClick={() => setSpeedMult(sp)}
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold transition ${
                speedMult === sp
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {sp}×
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
