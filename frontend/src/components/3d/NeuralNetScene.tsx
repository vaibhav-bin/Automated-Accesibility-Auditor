import { useRef, useMemo, useCallback } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Float } from '@react-three/drei';
import { EffectComposer, Bloom } from '@react-three/postprocessing';
import * as THREE from 'three';

/* ═══════════════════════════════════════════════════════
   3D Neural Network Scene
   Glowing nodes connected by energy tubes, orbiting particles,
   radial pulse on scan. Premium dark-mode visualization.
   ═══════════════════════════════════════════════════════ */

/* ─── Node Layout ─── */
const NODES: [number, number, number][] = [
  [0, 0, 0],         // center hub
  [1.6, 1.0, 0.3],
  [1.8, -0.6, -0.4],
  [-1.3, 1.1, 0.5],
  [-1.6, -0.8, -0.3],
  [0.6, 1.7, -0.6],
  [-0.7, -1.5, 0.4],
  [2.2, 0.2, 0.8],
  [-2.0, 0.3, -0.6],
  [0.0, -1.8, -0.5],
  [1.0, -1.2, 0.7],
  [-1.0, 0.5, -1.0],
];

const EDGES: [number, number][] = [
  [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6],
  [1, 5], [1, 7], [2, 10], [3, 8], [3, 11], [4, 6],
  [4, 9], [5, 11], [7, 2], [8, 9], [6, 10], [9, 10],
];

/* ─── Glowing Sphere Node ─── */
function NetNode({
  position,
  isCenter,
  isScanning,
  scanScore,
}: {
  position: [number, number, number];
  isCenter: boolean;
  isScanning: boolean;
  scanScore: number | null;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const haloRef = useRef<THREE.Mesh>(null);
  const baseSize = isCenter ? 0.18 : 0.09;

  // Color logic
  const color = useMemo(() => {
    if (isCenter && isScanning) return '#f43f5e';
    if (isCenter && scanScore !== null) {
      return scanScore >= 80 ? '#10b981' : scanScore >= 50 ? '#f59e0b' : '#f43f5e';
    }
    if (isCenter) return '#a855f7';
    return '#6366f1';
  }, [isCenter, isScanning, scanScore]);

  useFrame((state) => {
    if (!meshRef.current) return;
    const t = state.clock.elapsedTime;
    // Gentle float
    meshRef.current.position.y = position[1] + Math.sin(t * 0.8 + position[0] * 2) * 0.04;
    // Pulsing scale for center during scan
    if (isCenter && isScanning) {
      const pulse = 1 + Math.sin(t * 4) * 0.15;
      meshRef.current.scale.setScalar(pulse);
    }
    // Halo breathe
    if (haloRef.current) {
      const haloScale = isCenter ? 2.5 : 1.8;
      const breathe = haloScale + Math.sin(t * 1.2 + position[2]) * 0.3;
      haloRef.current.scale.setScalar(breathe);
      (haloRef.current.material as THREE.MeshBasicMaterial).opacity = 0.04 + Math.sin(t * 0.8) * 0.02;
    }
  });

  return (
    <group>
      <mesh ref={meshRef} position={position}>
        <sphereGeometry args={[baseSize, 24, 24]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={isCenter ? 2.0 : 1.2}
          roughness={0.15}
          metalness={0.7}
          toneMapped={false}
        />
      </mesh>
      <mesh ref={haloRef} position={position}>
        <sphereGeometry args={[baseSize, 16, 16]} />
        <meshBasicMaterial color={color} transparent opacity={0.05} />
      </mesh>
    </group>
  );
}

/* ─── Energy Tube Connection ─── */
function EnergyEdge({
  from,
  to,
  isScanning,
  edgeIndex,
}: {
  from: [number, number, number];
  to: [number, number, number];
  isScanning: boolean;
  edgeIndex: number;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const pulseRef = useRef<THREE.Mesh>(null);

  const { curve, length } = useMemo(() => {
    const start = new THREE.Vector3(...from);
    const end = new THREE.Vector3(...to);
    const mid = start.clone().lerp(end, 0.5);
    // Curve outward for depth
    mid.x += (Math.random() - 0.5) * 0.4;
    mid.y += (Math.random() - 0.5) * 0.4;
    mid.z += (Math.random() - 0.5) * 0.3;
    const c = new THREE.QuadraticBezierCurve3(start, mid, end);
    return { curve: c, length: c.getLength() };
  }, [from, to]);

  const tubeGeo = useMemo(() => {
    return new THREE.TubeGeometry(curve, 20, 0.012, 6, false);
  }, [curve]);

  useFrame((state) => {
    if (!pulseRef.current) return;
    if (isScanning) {
      const t = (state.clock.elapsedTime * 0.8 + edgeIndex * 0.3) % 1;
      const pos = curve.getPoint(t);
      pulseRef.current.position.copy(pos);
      pulseRef.current.visible = true;
      const s = 0.02 + Math.sin(t * Math.PI) * 0.015;
      pulseRef.current.scale.setScalar(s / 0.03);
    } else {
      pulseRef.current.visible = false;
    }
  });

  return (
    <group>
      <mesh ref={meshRef} geometry={tubeGeo}>
        <meshStandardMaterial
          color="#a855f7"
          emissive="#7c3aed"
          emissiveIntensity={0.6}
          transparent
          opacity={0.35}
          toneMapped={false}
        />
      </mesh>
      {/* Energy pulse travelling along edge */}
      <mesh ref={pulseRef} visible={false}>
        <sphereGeometry args={[0.03, 8, 8]} />
        <meshBasicMaterial
          color="#06b6d4"
          transparent
          opacity={0.9}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

/* ─── Orbiting Particles ─── */
function OrbitalParticles({ count = 300 }: { count?: number }) {
  const ref = useRef<THREE.Points>(null);

  const { positions, velocities } = useMemo(() => {
    const p = new Float32Array(count * 3);
    const v = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const r = 2 + Math.random() * 2.5;
      p[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      p[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      p[i * 3 + 2] = r * Math.cos(phi);
      v[i * 3] = (Math.random() - 0.5) * 0.002;
      v[i * 3 + 1] = (Math.random() - 0.5) * 0.002;
      v[i * 3 + 2] = (Math.random() - 0.5) * 0.002;
    }
    return { positions: p, velocities: v };
  }, [count]);

  useFrame(() => {
    if (!ref.current) return;
    const posArr = ref.current.geometry.attributes.position.array as Float32Array;
    for (let i = 0; i < count; i++) {
      posArr[i * 3] += velocities[i * 3];
      posArr[i * 3 + 1] += velocities[i * 3 + 1];
      posArr[i * 3 + 2] += velocities[i * 3 + 2];
      // Gentle pull toward center
      posArr[i * 3] *= 0.9998;
      posArr[i * 3 + 1] *= 0.9998;
      posArr[i * 3 + 2] *= 0.9998;
    }
    ref.current.geometry.attributes.position.needsUpdate = true;
    ref.current.rotation.y += 0.0008;
  });

  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" count={count} array={positions} itemSize={3} />
      </bufferGeometry>
      <pointsMaterial
        size={0.015}
        color="#a855f7"
        transparent
        opacity={0.5}
        sizeAttenuation
        toneMapped={false}
      />
    </points>
  );
}

/* ─── Scan Shockwave Ring ─── */
function ScanPulseRing({ isScanning }: { isScanning: boolean }) {
  const ringRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    if (!ringRef.current) return;
    if (isScanning) {
      const t = (state.clock.elapsedTime * 0.6) % 1;
      const scale = 0.5 + t * 4;
      ringRef.current.scale.setScalar(scale);
      (ringRef.current.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.2;
      ringRef.current.visible = true;
    } else {
      ringRef.current.visible = false;
    }
  });

  return (
    <mesh ref={ringRef} rotation={[Math.PI / 2, 0, 0]} visible={false}>
      <ringGeometry args={[0.95, 1.0, 64]} />
      <meshBasicMaterial color="#06b6d4" transparent opacity={0.2} side={THREE.DoubleSide} toneMapped={false} />
    </mesh>
  );
}

/* ─── Inner Scene ─── */
function SceneInner({ isScanning, scanScore }: { isScanning: boolean; scanScore: number | null }) {
  const groupRef = useRef<THREE.Group>(null);

  useFrame((state) => {
    if (groupRef.current) {
      groupRef.current.rotation.y = state.clock.elapsedTime * 0.06;
      groupRef.current.rotation.x = Math.sin(state.clock.elapsedTime * 0.04) * 0.08;
    }
  });

  return (
    <>
      <ambientLight intensity={0.08} />
      <pointLight position={[0, 0, 0]} intensity={1.5} color="#a855f7" distance={8} decay={2} />
      <pointLight position={[3, 2, 2]} intensity={0.4} color="#06b6d4" />
      <pointLight position={[-3, -2, -1]} intensity={0.3} color="#6366f1" />

      <group ref={groupRef}>
        {/* Edges */}
        {EDGES.map(([from, to], i) => (
          <EnergyEdge
            key={`e${i}`}
            from={NODES[from]}
            to={NODES[to]}
            isScanning={isScanning}
            edgeIndex={i}
          />
        ))}

        {/* Nodes */}
        {NODES.map((pos, i) => (
          <NetNode
            key={`n${i}`}
            position={pos}
            isCenter={i === 0}
            isScanning={isScanning}
            scanScore={scanScore}
          />
        ))}

        <ScanPulseRing isScanning={isScanning} />
      </group>

      <OrbitalParticles count={250} />

      <OrbitControls
        enableZoom={false}
        enablePan={false}
        autoRotate
        autoRotateSpeed={0.3}
        maxPolarAngle={Math.PI * 0.65}
        minPolarAngle={Math.PI * 0.35}
      />

      <EffectComposer>
        <Bloom
          luminanceThreshold={0.2}
          luminanceSmoothing={0.9}
          intensity={1.2}
          mipmapBlur
        />
      </EffectComposer>
    </>
  );
}

/* ─── Export ─── */
export default function NeuralNetScene({
  isScanning = false,
  scanScore = null,
  height = 320,
}: {
  isScanning?: boolean;
  scanScore?: number | null;
  height?: number;
}) {
  return (
    <div style={{ width: '100%', height, borderRadius: 16, overflow: 'hidden' }}>
      <Canvas
        camera={{ position: [0, 0.5, 5], fov: 45 }}
        gl={{ alpha: true, antialias: true, toneMappingExposure: 1.5 }}
        style={{ background: 'transparent' }}
      >
        <SceneInner isScanning={isScanning} scanScore={scanScore} />
      </Canvas>
    </div>
  );
}
