'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Box,
  Crosshair,
  Eye,
  Pause,
  Play,
  RotateCcw,
  SquareMousePointer,
} from 'lucide-react';
import {
  MachiningArea,
  OperationResult,
  StockDimensions,
  ToolDefinition,
} from '@/lib/cam/types';
import { OcctParsedMesh } from '@/lib/client/occtLoader';

interface CamViewport3DProps {
  stock: StockDimensions;
  areas: MachiningArea[];
  operations: OperationResult[];
  tools: ToolDefinition[];
  selectedAreaId: string | null;
  onSelectArea: (areaId: string) => void;
  stepMeshes: Record<string, OcctParsedMesh>;
  drawMode: boolean;
  onToggleDrawMode: () => void;
  onCreateAreaFromDraw: (rect: {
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

// Note: CAM coords are X (length), Y (width), Z (up, 0 = stock top, negative = depth).
// In Three.js: +X = CAM X, +Y = CAM Z (up), +Z = -CAM Y (so top view aligns X right, Y up).
function camToThree(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, z, -y);
}

function buildToolMeshFromDefinition(
  tool: ToolDefinition,
  stepMesh?: OcctParsedMesh
): THREE.Group {
  const group = new THREE.Group();

  // If user imported a real STEP B-Rep via OpenCASCADE WASM, render that exact 3D mesh!
  if (stepMesh && stepMesh.positions.length > 0) {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(stepMesh.positions, 3));
    if (stepMesh.normals && stepMesh.normals.length === stepMesh.positions.length) {
      geom.setAttribute('normal', new THREE.BufferAttribute(stepMesh.normals, 3));
    } else {
      geom.computeVertexNormals();
    }
    if (stepMesh.indices) {
      geom.setIndex(new THREE.BufferAttribute(stepMesh.indices, 1));
    }
    const mat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.75,
      roughness: 0.25,
    });
    const mesh = new THREE.Mesh(geom, mat);
    // Align STEP principal axis to +Y (Three.js spindle up) with tip at Y=0
    const { min, max } = stepMesh.boundingBox;
    const cx = (min[0] + max[0]) / 2;
    const cy = (min[1] + max[1]) / 2;
    const cz = (min[2] + max[2]) / 2;
    if (stepMesh.axis === 'Z') {
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(-cx, -min[2], cy);
    } else if (stepMesh.axis === 'X') {
      mesh.rotation.z = Math.PI / 2;
      mesh.position.set(cy, -min[0], -cz);
    } else {
      mesh.position.set(-cx, -min[1], -cz);
    }
    group.add(mesh);
  } else {
    // Build smooth revolved solid carbide cutter + flutes from tool.profile
    const pts = (tool.profile.length > 1
      ? tool.profile
      : [
          { z: 0, r: tool.diameterMm / 2 },
          { z: tool.fluteLengthMm, r: tool.diameterMm / 2 },
          { z: tool.overallLengthMm, r: tool.shankDiameterMm / 2 },
        ]
    ).map((p) => new THREE.Vector2(Math.max(0.05, p.r), p.z));

    const cutterGeom = new THREE.LatheGeometry(pts, 28);
    const cutterMat = new THREE.MeshStandardMaterial({
      color: tool.category === 'high_feed' ? 0xf59e0b : 0x38bdf8,
      metalness: 0.82,
      roughness: 0.22,
    });
    const cutterMesh = new THREE.Mesh(cutterGeom, cutterMat);
    group.add(cutterMesh);

    // Visual helical/flute ribs on cutting zone for rotation visibility
    const fluteH = Math.max(2, tool.fluteLengthMm || 6);
    const rCut = Math.max(0.3, tool.diameterMm / 2);
    const fluteGeo = new THREE.BoxGeometry(rCut * 2.04, fluteH, Math.max(0.25, rCut * 0.22));
    const fluteMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      metalness: 0.5,
      roughness: 0.4,
    });
    const fluteBar = new THREE.Mesh(fluteGeo, fluteMat);
    fluteBar.position.y = fluteH / 2 + 0.3;
    group.add(fluteBar);
  }

  // HSK-A63 Hydraulic Chuck / Holder Collar above OAL
  const oal = Math.max(25, tool.overallLengthMm || 55);
  const holderPts = [
    new THREE.Vector2(Math.max(5, tool.shankDiameterMm / 2 + 2), oal - 8),
    new THREE.Vector2(16, oal + 2),
    new THREE.Vector2(16, oal + 22),
    new THREE.Vector2(31.5, oal + 24),
    new THREE.Vector2(31.5, oal + 40),
    new THREE.Vector2(22, oal + 44),
  ];
  const holderGeom = new THREE.LatheGeometry(holderPts, 28);
  const holderMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.85,
    roughness: 0.3,
  });
  const holderMesh = new THREE.Mesh(holderGeom, holderMat);
  group.add(holderMesh);

  return group;
}

export function CamViewport3D({
  stock,
  areas,
  operations,
  tools,
  selectedAreaId,
  onSelectArea,
  stepMeshes,
  drawMode,
  onToggleDrawMode,
  onCreateAreaFromDraw,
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
  const [progress, setProgress] = useState(0); // 0..1
  const [showStock, setShowStock] = useState(true);
  const [showRapids, setShowRapids] = useState(true);

  const progressRef = useRef(0);
  const isPlayingRef = useRef(false);
  const speedMultRef = useRef(8);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);
  useEffect(() => {
    speedMultRef.current = speedMult;
  }, [speedMult]);

  // Flatten all operation segments into a smooth simulation timeline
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

  // Current interpolated sample for HUD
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

  // Initialize Three.js WebGL scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x060b16);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      42,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.5,
      3000
    );
    camera.position.set(145, 130, 155);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, -4, 0);
    controls.update();
    controlsRef.current = controls;

    // Industrial CAD lighting
    scene.add(new THREE.AmbientLight(0xdbeafe, 0.75));
    const dir1 = new THREE.DirectionalLight(0xffffff, 1.35);
    dir1.position.set(160, 240, 140);
    scene.add(dir1);
    const dir2 = new THREE.DirectionalLight(0x38bdf8, 0.55);
    dir2.position.set(-140, 90, -140);
    scene.add(dir2);

    // Reference machine table grid at bottom of stock
    const grid = new THREE.GridHelper(320, 32, 0x1e293b, 0x0f172a);
    grid.position.y = -stock.thicknessZ - 0.1;
    scene.add(grid);

    const axes = new THREE.AxesHelper(30);
    axes.position.set(-stock.lengthX / 2 - 12, -stock.thicknessZ, stock.widthY / 2 + 12);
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

      // Update animated tool position & spindle spin
      if (toolAnchorRef.current && tl.samples.length > 0) {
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
        const span = Math.max(0.0001, s1.cumTimeSec - s0.cumTimeSec);
        const alpha = Math.max(0, Math.min(1, (targetSec - s0.cumTimeSec) / span));
        const ix = s0.x + (s1.x - s0.x) * alpha;
        const iy = s0.y + (s1.y - s0.y) * alpha;
        const iz = s0.z + (s1.z - s0.z) * alpha;

        toolAnchorRef.current.position.copy(camToThree(ix, iy, iz));
        // Spin tool visually
        const spinRate = isPlayingRef.current ? 18 : 2.5;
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
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [stock.lengthX, stock.widthY, stock.thicknessZ]);

  // Rebuild Stock, Machining Areas, and Toolpaths whenever state changes
  useEffect(() => {
    const group = dynamicGroupRef.current;
    if (!group) return;

    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
    }
    clickableMeshesRef.current = [];
    stockTopPlaneRef.current = null;

    // 1. Stock Billet
    if (showStock) {
      const stockGeo = new THREE.BoxGeometry(
        stock.lengthX,
        stock.thicknessZ,
        stock.widthY
      );
      const stockMat = new THREE.MeshPhysicalMaterial({
        color: 0x334155,
        metalness: 0.45,
        roughness: 0.45,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      });
      const stockMesh = new THREE.Mesh(stockGeo, stockMat);
      stockMesh.position.set(0, -stock.thicknessZ / 2, 0);
      group.add(stockMesh);

      const edges = new THREE.EdgesGeometry(stockGeo);
      const lineMat = new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.7 });
      const wireframe = new THREE.LineSegments(edges, lineMat);
      wireframe.position.copy(stockMesh.position);
      group.add(wireframe);
    }

    // Invisible top-plane raycast target for Draw-Area mode
    const planeGeo = new THREE.PlaneGeometry(stock.lengthX, stock.widthY);
    planeGeo.rotateX(-Math.PI / 2);
    const planeMat = new THREE.MeshBasicMaterial({ visible: false });
    const topPlane = new THREE.Mesh(planeGeo, planeMat);
    topPlane.position.set(0, 0.05, 0);
    group.add(topPlane);
    stockTopPlaneRef.current = topPlane;

    // 2. Machining Areas as 3D highlighted regions
    for (const area of areas) {
      if (!area.enabled) continue;
      const depth = Math.max(0.25, area.zTop - area.zBottom);
      const isSelected = area.id === selectedAreaId;
      const opResult = operations.find((o) => o.areaId === area.id);

      const baseColor =
        opResult?.status === 'overload'
          ? 0xef4444
          : opResult?.status === 'warning'
            ? 0xf59e0b
            : isSelected
              ? 0x22d3ee
              : 0x3b82f6;

      let geo: THREE.BufferGeometry;
      if (area.shape === 'circle') {
        geo = new THREE.CylinderGeometry(area.width / 2, area.width / 2, depth, 24);
      } else {
        geo = new THREE.BoxGeometry(
          Math.max(1, area.width),
          depth,
          Math.max(1, area.length)
        );
      }

      const mat = new THREE.MeshBasicMaterial({
        color: baseColor,
        transparent: true,
        opacity: isSelected ? 0.28 : 0.1,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      const centerZ = (area.zTop + area.zBottom) / 2;
      mesh.position.copy(camToThree(area.x, area.y, centerZ));
      mesh.userData = { areaId: area.id };
      group.add(mesh);
      clickableMeshesRef.current.push(mesh);

      if (isSelected) {
        const edgeGeo = new THREE.EdgesGeometry(geo);
        const edgeMat = new THREE.LineBasicMaterial({ color: 0x22d3ee });
        const edgeWire = new THREE.LineSegments(edgeGeo, edgeMat);
        edgeWire.position.copy(mesh.position);
        group.add(edgeWire);
      }
    }

    // 3. 3D Toolpaths
    for (const op of operations) {
      const isSelectedOp = op.areaId === selectedAreaId;
      for (const seg of op.segments) {
        if (seg.type === 'rapid' && !showRapids) continue;
        if (seg.points.length < 2) continue;

        const pts = seg.points.map(([x, y, z]) => camToThree(x, y, z));
        const geo = new THREE.BufferGeometry().setFromPoints(pts);

        let color = 0x06b6d4;
        let opacity = isSelectedOp ? 0.95 : 0.38;
        if (seg.type === 'rapid') {
          color = 0xf43f5e;
          opacity = isSelectedOp ? 0.55 : 0.15;
        } else if (seg.type === 'ramp') {
          color = 0xf59e0b;
        } else if (seg.type === 'link') {
          color = 0xa855f7;
          opacity = isSelectedOp ? 0.75 : 0.25;
        } else if (op.cycle === 'trochoidal_hem' || op.cycle === 'high_feed') {
          color = isSelectedOp ? 0x10b981 : 0x059669;
        }

        const mat = new THREE.LineBasicMaterial({
          color,
          transparent: true,
          opacity,
        });
        const line = new THREE.Line(geo, mat);
        group.add(line);
      }
    }
  }, [stock, areas, operations, selectedAreaId, showStock, showRapids]);

  // Swap 3D Tool Mesh whenever active operation / selected tool changes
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
    const toolModel = buildToolMeshFromDefinition(
      activeTool,
      stepMeshes[activeTool.id]
    );
    anchor.add(toolModel);

    // Position tool at selected operation's start if idle
    if (!isPlaying && timeline.samples.length > 0) {
      const firstMatch =
        timeline.samples.find((s) => s.op.areaId === selectedAreaId) ??
        timeline.samples[0];
      anchor.position.copy(camToThree(firstMatch.x, firstMatch.y, firstMatch.z));
    }
  }, [activeTool, stepMeshes, selectedAreaId, isPlaying, timeline]);

  // Disable OrbitControls during Draw-Area drag mode & handle raycast click/drag
  useEffect(() => {
    const controls = controlsRef.current;
    if (controls) {
      controls.enabled = !drawMode;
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

      if (drawMode && stockTopPlaneRef.current) {
        const hits = raycaster.intersectObject(stockTopPlaneRef.current, false);
        if (hits.length > 0) {
          dragStart = hits[0].point.clone();
        }
        return;
      }

      // Click-to-select machining area
      const hits = raycaster.intersectObjects(clickableMeshesRef.current, false);
      if (hits.length > 0 && hits[0].object.userData?.areaId) {
        onSelectArea(hits[0].object.userData.areaId as string);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!drawMode || !dragStart || !cameraRef.current || !stockTopPlaneRef.current || !sceneRef.current) return;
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
          const geo = new THREE.BoxGeometry(1, 1.5, 1);
          const mat = new THREE.MeshBasicMaterial({
            color: 0x10b981,
            transparent: true,
            opacity: 0.45,
          });
          dragPreviewMeshRef.current = new THREE.Mesh(geo, mat);
          sceneRef.current.add(dragPreviewMeshRef.current);
        }
        dragPreviewMeshRef.current.scale.set(w, 1, l);
        dragPreviewMeshRef.current.position.set(cx, 0.2, cz);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!drawMode || !dragStart || !cameraRef.current || !stockTopPlaneRef.current) return;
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
        onCreateAreaFromDraw({ x: camX, y: camY, width, length });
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
  }, [drawMode, onCreateAreaFromDraw, onSelectArea]);

  const setCameraPreset = (preset: 'iso' | 'top' | 'front' | 'side') => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    ctrl.target.set(0, -4, 0);
    if (preset === 'iso') cam.position.set(145, 130, 155);
    else if (preset === 'top') cam.position.set(0, 210, 0.1);
    else if (preset === 'front') cam.position.set(0, 25, 200);
    else cam.position.set(200, 25, 0);
    ctrl.update();
  };

  const handleScrub = (val: number) => {
    progressRef.current = val;
    setProgress(val);
    setIsPlaying(false);
  };

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
      {/* Top Floating Viewport Toolbar */}
      <div className="pointer-events-none absolute left-3 right-3 top-3 z-10 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900/90 p-1 backdrop-blur">
          {(['iso', 'top', 'front', 'side'] as const).map((v) => (
            <button
              key={v}
              onClick={() => setCameraPreset(v)}
              className="rounded px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-300 hover:bg-slate-800 hover:text-cyan-300 transition"
            >
              {v}
            </button>
          ))}
          <div className="mx-1 h-4 w-px bg-slate-700" />
          <button
            onClick={() => setShowStock((s) => !s)}
            className={`flex items-center gap-1 rounded px-2 py-1 text-[10px] font-semibold transition ${
              showStock ? 'bg-slate-800 text-cyan-300' : 'text-slate-500 hover:text-slate-300'
            }`}
          >
            <Box className="h-3 w-3" /> Stock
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

        <button
          onClick={onToggleDrawMode}
          className={`pointer-events-auto flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold shadow-lg transition ${
            drawMode
              ? 'border-emerald-400 bg-emerald-500 text-slate-950 animate-pulse'
              : 'border-slate-700/80 bg-slate-900/90 text-slate-200 hover:border-cyan-500/60'
          }`}
          title="Click & drag directly on the 3D stock billet to define a new machining area"
        >
          <SquareMousePointer className="h-3.5 w-3.5" />
          <span>{drawMode ? 'Drag on 3D Stock...' : 'Draw Area on 3D Stock'}</span>
        </button>
      </div>

      {/* Live CNC Telemetry Overlay */}
      <div className="pointer-events-none absolute right-3 top-14 z-10 w-56 rounded-lg border border-slate-800/90 bg-slate-950/85 p-2.5 font-mono text-[11px] backdrop-blur">
        <div className="mb-1 flex items-center justify-between border-b border-slate-800 pb-1">
          <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-cyan-400">
            <Crosshair className="h-3 w-3" /> Live Spindle
          </span>
          <span className="text-[10px] text-slate-400">
            {currentSample?.op.opSeq ?? 'IDLE'}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1 text-slate-300 tabular-nums">
          <div>X {(currentSample?.x ?? 0).toFixed(1)}</div>
          <div>Y {(currentSample?.y ?? 0).toFixed(1)}</div>
          <div>Z {(currentSample?.z ?? 0).toFixed(1)}</div>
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
        <div className="mt-1.5 flex items-center gap-2 text-[9px] text-slate-400">
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-3 rounded bg-emerald-400" /> HEM/HFM
          </span>
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-3 rounded bg-cyan-400" /> Cut
          </span>
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-3 rounded bg-amber-400" /> Ramp
          </span>
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-3 rounded bg-rose-400" /> Rapid
          </span>
        </div>
      </div>

      {/* Three.js Canvas Mount */}
      <div
        ref={containerRef}
        className={`h-full w-full flex-1 ${drawMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'}`}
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

        <span className="font-mono text-[11px] text-slate-300 tabular-nums w-20 text-right">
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
