'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Box,
  Crosshair,
  Eye,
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
import { OcctParsedMesh } from '@/lib/client/occtLoader';

export type ViewportDrawMode = 'none' | 'area' | 'clamp';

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

function camToThree(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, z, -y);
}

export function buildToolMeshFromDefinition(
  tool: ToolDefinition,
  stepMesh?: OcctParsedMesh
): THREE.Group {
  const group = new THREE.Group();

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
  const [showStock, setShowStock] = useState(true);
  const [showClamps, setShowClamps] = useState(true);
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
    camera.position.set(150, 135, 165);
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

    scene.add(new THREE.AmbientLight(0xdbeafe, 0.78));
    const dir1 = new THREE.DirectionalLight(0xffffff, 1.35);
    dir1.position.set(160, 240, 140);
    scene.add(dir1);
    const dir2 = new THREE.DirectionalLight(0x38bdf8, 0.55);
    dir2.position.set(-140, 90, -140);
    scene.add(dir2);

    const grid = new THREE.GridHelper(340, 34, 0x1e293b, 0x0f172a);
    grid.position.y = -stock.thicknessZ - 0.5;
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

  // Rebuild Stock Form, Uploaded 3D Part, Clamps, Machining Areas, and Toolpaths
  useEffect(() => {
    const group = dynamicGroupRef.current;
    if (!group) return;

    while (group.children.length > 0) {
      group.remove(group.children[0]);
    }
    clickableMeshesRef.current = [];
    stockTopPlaneRef.current = null;

    const form = stock.form ?? 'rectangular_block';

    // 1. Render Stock Blank Form (Block / Rod / Hollow Tube / Near-Net MIM)
    if (showStock) {
      const stockMat = new THREE.MeshPhysicalMaterial({
        color: form === 'near_net_mim_casting' ? 0x0d9488 : 0x334155,
        metalness: 0.45,
        roughness: 0.45,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
      });

      if (form === 'cylindrical_rod' || form === 'hollow_tube') {
        const odR = (stock.outerDiameterMm ?? stock.widthY) / 2;
        const cylGeo = new THREE.CylinderGeometry(odR, odR, stock.lengthX, 36);
        cylGeo.rotateZ(Math.PI / 2); // Align cylinder along X axis
        const cylMesh = new THREE.Mesh(cylGeo, stockMat);
        cylMesh.position.set(0, -odR, 0);
        group.add(cylMesh);

        const edges = new THREE.EdgesGeometry(cylGeo);
        const wire = new THREE.LineSegments(
          edges,
          new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.65 })
        );
        wire.position.copy(cylMesh.position);
        group.add(wire);

        if (form === 'hollow_tube' && stock.innerDiameterMm && stock.innerDiameterMm > 0) {
          const idR = Math.min(odR * 0.9, stock.innerDiameterMm / 2);
          const boreGeo = new THREE.CylinderGeometry(idR, idR, stock.lengthX + 0.4, 28);
          boreGeo.rotateZ(Math.PI / 2);
          const boreWire = new THREE.LineSegments(
            new THREE.EdgesGeometry(boreGeo),
            new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.5 })
          );
          boreWire.position.set(0, -odR, 0);
          group.add(boreWire);
        }
      } else {
        const stockGeo = new THREE.BoxGeometry(
          stock.lengthX,
          stock.thicknessZ,
          stock.widthY
        );
        const stockMesh = new THREE.Mesh(stockGeo, stockMat);
        stockMesh.position.set(0, -stock.thicknessZ / 2, 0);
        group.add(stockMesh);

        const edges = new THREE.EdgesGeometry(stockGeo);
        const wire = new THREE.LineSegments(
          edges,
          new THREE.LineBasicMaterial({
            color: form === 'near_net_mim_casting' ? 0x2dd4bf : 0x64748b,
            transparent: true,
            opacity: 0.7,
          })
        );
        wire.position.copy(stockMesh.position);
        group.add(wire);
      }
    }

    // 2. Render Uploaded Custom 3D Component Mesh inside the Stock!
    if (partMesh && partMesh.positions.length > 0) {
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute('position', new THREE.BufferAttribute(partMesh.positions, 3));
      if (partMesh.normals && partMesh.normals.length === partMesh.positions.length) {
        pGeo.setAttribute('normal', new THREE.BufferAttribute(partMesh.normals, 3));
      } else {
        pGeo.computeVertexNormals();
      }
      if (partMesh.indices) {
        pGeo.setIndex(new THREE.BufferAttribute(partMesh.indices, 1));
      }
      const pMat = new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        metalness: 0.65,
        roughness: 0.32,
        transparent: true,
        opacity: 0.78,
      });
      const pMesh = new THREE.Mesh(pGeo, pMat);
      const { min, max } = partMesh.boundingBox;
      const cx = (min[0] + max[0]) / 2;
      const cy = (min[1] + max[1]) / 2;
      const cz = (min[2] + max[2]) / 2;
      pMesh.rotation.x = -Math.PI / 2;
      pMesh.position.set(-cx, -stock.thicknessZ / 2, cy);
      // Adjust Y centering after -90deg X rotation
      const spanZ = max[2] - min[2];
      pMesh.position.y = -stock.thicknessZ / 2 - cz + spanZ * 0.0;
      group.add(pMesh);
    }

    // Invisible top-plane raycast target for Draw-Area and Draw-Clamp modes
    const planeGeo = new THREE.PlaneGeometry(stock.lengthX * 1.4, stock.widthY * 1.4);
    planeGeo.rotateX(-Math.PI / 2);
    const topPlane = new THREE.Mesh(
      planeGeo,
      new THREE.MeshBasicMaterial({ visible: false })
    );
    topPlane.position.set(0, 0.05, 0);
    group.add(topPlane);
    stockTopPlaneRef.current = topPlane;

    // 3. Render Clamping / Workholding Zones (Amber/Crimson Metallic Jaws & Keep-Out Wireframe)
    if (showClamps) {
      for (const cl of clampingZones) {
        if (!cl.enabled) continue;
        const cHeight = Math.max(1.5, cl.zTop - cl.zBottom);
        const cGeo = new THREE.BoxGeometry(
          Math.max(2, cl.width),
          cHeight,
          Math.max(2, cl.length)
        );
        const cMat = new THREE.MeshStandardMaterial({
          color: cl.clampType === 'toe_clamp' ? 0xdc2626 : 0xd97706,
          metalness: 0.7,
          roughness: 0.35,
          transparent: true,
          opacity: 0.72,
        });
        const cMesh = new THREE.Mesh(cGeo, cMat);
        const centerZ = (cl.zTop + cl.zBottom) / 2;
        cMesh.position.copy(camToThree(cl.x, cl.y, centerZ));
        group.add(cMesh);

        // Safety Keep-Out Margin Wireframe
        const marginGeo = new THREE.BoxGeometry(
          Math.max(2, cl.width + cl.keepOutMarginMm * 2),
          cHeight + 2,
          Math.max(2, cl.length + cl.keepOutMarginMm * 2)
        );
        const marginWire = new THREE.LineSegments(
          new THREE.EdgesGeometry(marginGeo),
          new THREE.LineBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.85 })
        );
        marginWire.position.copy(cMesh.position);
        group.add(marginWire);
      }
    }

    // 4. Render Machining Areas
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

    // 5. Render 3D Toolpaths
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
        group.add(new THREE.Line(geo, mat));
      }
    }
  }, [stock, partMesh, clampingZones, areas, operations, selectedAreaId, showStock, showClamps, showRapids]);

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

    if (!isPlaying && timeline.samples.length > 0) {
      const firstMatch =
        timeline.samples.find((s) => s.op.areaId === selectedAreaId) ??
        timeline.samples[0];
      anchor.position.copy(camToThree(firstMatch.x, firstMatch.y, firstMatch.z));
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
        dragPreviewMeshRef.current.position.set(cx, 0.4, cz);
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
    ctrl.target.set(0, -4, 0);
    if (preset === 'iso') cam.position.set(150, 135, 165);
    else if (preset === 'top') cam.position.set(0, 220, 0.1);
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
            title="Click & drag on 3D stock to define a clamping / keep-out zone"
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
            title="Click & drag on 3D stock to define a machining area"
          >
            <SquareMousePointer className="h-3.5 w-3.5" />
            <span>{drawMode === 'area' ? 'Drag Area...' : 'Draw Area'}</span>
          </button>
        </div>
      </div>

      {/* Live CNC Telemetry Overlay */}
      <div className="pointer-events-none absolute right-3 top-14 z-10 w-56 rounded-lg border border-slate-800/90 bg-slate-950/85 p-2.5 font-mono text-[11px] backdrop-blur">
        <div className="mb-1 flex items-center justify-between border-b border-slate-800 pb-1">
          <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-cyan-400">
            <Crosshair className="h-3 w-3" /> Live Spindle
          </span>
          <span className="text-[10px] text-slate-400">
            {currentSample?.op.controllerCycleCode ?? currentSample?.op.opSeq ?? 'IDLE'}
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
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[9px] text-slate-400">
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-2.5 rounded bg-emerald-400" /> HEM/HFM
          </span>
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-2.5 rounded bg-cyan-400" /> Cut
          </span>
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-2.5 rounded bg-amber-500" /> Clamp
          </span>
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
