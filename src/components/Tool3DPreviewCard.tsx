'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ToolDefinition } from '@/lib/cam/types';
import { buildStepGradeTool3DGroup } from '@/lib/client/cadSceneBuilder';
import { OcctParsedMesh } from '@/lib/client/occtLoader';

interface Tool3DPreviewCardProps {
  tool: ToolDefinition;
  stepMesh?: OcctParsedMesh;
  heightClass?: string;
}

export function Tool3DPreviewCard({
  tool,
  stepMesh,
  heightClass = 'h-48',
}: Tool3DPreviewCardProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070d19);

    const oal = Math.max(36, tool.overallLengthMm || 60);
    const camera = new THREE.PerspectiveCamera(
      36,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.5,
      1500
    );
    camera.position.set(oal * 1.25, oal * 0.65, oal * 1.35);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, oal * 0.52, 0);
    controls.update();

    scene.add(new THREE.AmbientLight(0xe2e8f0, 0.35));
    const dir1 = new THREE.DirectionalLight(0xffffff, 1.3);
    dir1.position.set(90, 140, 100);
    scene.add(dir1);

    const grid = new THREE.GridHelper(110, 11, 0x1e293b, 0x0f172a);
    scene.add(grid);

    const toolGroup = buildStepGradeTool3DGroup(tool, stepMesh);
    scene.add(toolGroup);

    const ro = new ResizeObserver(() => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      toolGroup.rotation.y += 0.012;
      controls.update();
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [tool, stepMesh]);

  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-800 bg-[#070d19]">
      <div
        ref={mountRef}
        className={`w-full ${heightClass} cursor-grab active:cursor-grabbing`}
      />
      <div className="pointer-events-none absolute left-2.5 top-2 flex items-center gap-1.5">
        <span className="rounded bg-cyan-500/20 border border-cyan-500/40 px-1.5 py-0.5 font-mono text-[9px] font-bold text-cyan-300">
          {tool.stepSource === 'imported_step' ? '3D STEP B-REP' : '3D CAD SOLID'}
        </span>
        <span className="font-mono text-[10px] text-slate-300">
          Ø{tool.diameterMm} · z={tool.flutes} · OAL {tool.overallLengthMm}mm
        </span>
      </div>
    </div>
  );
}
