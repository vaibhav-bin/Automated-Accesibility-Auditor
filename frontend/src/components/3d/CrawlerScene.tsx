import { useRef, useMemo, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';

/* ─── Web Graph Node ─── */
function GraphNode({
  position,
  color,
  isActive,
  isScanning,
  scale = 1,
}: {
  position: [number, number, number];
  color: string;
  isActive: boolean;
  isScanning: boolean;
  scale?: number;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const glowRef = useRef<THREE.Mesh>(null);

  useFrame((_, delta) => {
    if (!meshRef.current) return;
    // Gentle float
    meshRef.current.position.y = position[1] + Math.sin(Date.now() * 0.001 + position[0]) * 0.05;

    if (isScanning && glowRef.current) {
      const s = 1 + Math.sin(Date.now() * 0.005) * 0.3;
      glowRef.current.scale.setScalar(s);
    }

    if (isActive) {
      meshRef.current.rotation.y += delta * 0.5;
    }
  });

  return (
    <group>
      <mesh ref={meshRef} position={position}>
        <icosahedronGeometry args={[0.12 * scale, 1]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={isActive ? 0.8 : 0.3}
          roughness={0.3}
          metalness={0.6}
        />
      </mesh>
      {(isActive || isScanning) && (
        <mesh ref={glowRef} position={position}>
          <sphereGeometry args={[0.2 * scale, 16, 16]} />
          <meshBasicMaterial
            color={color}
            transparent
            opacity={0.12}
          />
        </mesh>
      )}
    </group>
  );
}

/* ─── Edge between nodes ─── */
function Edge({ from, to }: { from: [number, number, number]; to: [number, number, number] }) {
  const geometry = useMemo(() => {
    const points = [new THREE.Vector3(...from), new THREE.Vector3(...to)];
    return new THREE.BufferGeometry().setFromPoints(points);
  }, [from, to]);

  return (
    <line geometry={geometry}>
      {/* @ts-expect-error - R3F line material */}
      <lineBasicMaterial color="#a855f7" transparent opacity={0.15} />
    </line>
  );
}

/* ─── Crawler Spider ─── */
function CrawlerSpider({
  position,
  isScanning,
}: {
  position: [number, number, number];
  isScanning: boolean;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const targetPos = useRef(new THREE.Vector3(...position));

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    targetPos.current.set(...position);
    groupRef.current.position.lerp(targetPos.current, delta * 3);

    // Wiggle when scanning
    if (isScanning) {
      groupRef.current.rotation.z = Math.sin(Date.now() * 0.01) * 0.15;
    } else {
      groupRef.current.rotation.z *= 0.95;
    }
  });

  return (
    <group ref={groupRef}>
      {/* Body */}
      <mesh>
        <sphereGeometry args={[0.08, 12, 12]} />
        <meshStandardMaterial
          color="#a855f7"
          emissive="#a855f7"
          emissiveIntensity={isScanning ? 1.2 : 0.5}
          roughness={0.2}
          metalness={0.8}
        />
      </mesh>
      {/* Head */}
      <mesh position={[0.07, 0.02, 0]}>
        <sphereGeometry args={[0.04, 8, 8]} />
        <meshStandardMaterial
          color="#06b6d4"
          emissive="#06b6d4"
          emissiveIntensity={0.6}
        />
      </mesh>
      {/* Legs */}
      {[45, 90, 135, -45, -90, -135].map((angle, i) => {
        const rad = (angle * Math.PI) / 180;
        const len = 0.1;
        return (
          <mesh
            key={i}
            position={[Math.cos(rad) * len, Math.sin(rad) * len, 0]}
            rotation={[0, 0, rad]}
          >
            <cylinderGeometry args={[0.005, 0.005, 0.08, 4]} />
            <meshStandardMaterial
              color="#a855f7"
              emissive="#a855f7"
              emissiveIntensity={0.3}
            />
          </mesh>
        );
      })}
    </group>
  );
}

/* ─── Floating Particles ─── */
function Particles({ count = 80 }: { count?: number }) {
  const ref = useRef<THREE.Points>(null);

  const positions = useMemo(() => {
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = (Math.random() - 0.5) * 8;
      arr[i * 3 + 1] = (Math.random() - 0.5) * 6;
      arr[i * 3 + 2] = (Math.random() - 0.5) * 4;
    }
    return arr;
  }, [count]);

  useFrame((_, delta) => {
    if (!ref.current) return;
    ref.current.rotation.y += delta * 0.02;
    ref.current.rotation.x += delta * 0.01;
  });

  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          count={count}
          array={positions}
          itemSize={3}
        />
      </bufferGeometry>
      <pointsMaterial
        size={0.02}
        color="#a855f7"
        transparent
        opacity={0.4}
        sizeAttenuation
      />
    </points>
  );
}

/* ─── Default Graph Layout ─── */
const DEFAULT_NODES: { pos: [number, number, number]; label: string }[] = [
  { pos: [0, 0, 0], label: 'Home' },
  { pos: [1.5, 0.8, 0.5], label: 'About' },
  { pos: [1.8, -0.5, -0.3], label: 'Products' },
  { pos: [-1.2, 0.9, 0.2], label: 'Blog' },
  { pos: [-1.5, -0.7, -0.4], label: 'Contact' },
  { pos: [0.5, 1.5, -0.5], label: 'FAQ' },
  { pos: [-0.8, -1.3, 0.3], label: 'Terms' },
];

const DEFAULT_EDGES: [number, number][] = [
  [0, 1], [0, 2], [0, 3], [0, 4],
  [1, 5], [2, 3], [4, 6], [3, 5],
];

/* ─── Main Scene ─── */
function CrawlerSceneInner({ isScanning, scanScore }: { isScanning: boolean; scanScore: number | null }) {
  const [activeNode] = useState(0);

  const nodeColors = useMemo(() => {
    return DEFAULT_NODES.map((_, i) => {
      if (i === activeNode && isScanning) return '#f43f5e';
      if (i === activeNode) return '#a855f7';
      if (scanScore !== null && scanScore > 70) return '#10b981';
      return '#3b82f6';
    });
  }, [activeNode, isScanning, scanScore]);

  return (
    <>
      <ambientLight intensity={0.25} />
      <pointLight position={[3, 3, 3]} intensity={0.6} color="#a855f7" />
      <pointLight position={[-3, -2, 2]} intensity={0.3} color="#06b6d4" />

      {/* Edges */}
      {DEFAULT_EDGES.map(([from, to], i) => (
        <Edge
          key={`e-${i}`}
          from={DEFAULT_NODES[from].pos}
          to={DEFAULT_NODES[to].pos}
        />
      ))}

      {/* Nodes */}
      {DEFAULT_NODES.map((node, i) => (
        <GraphNode
          key={`n-${i}`}
          position={node.pos}
          color={nodeColors[i]}
          isActive={i === activeNode}
          isScanning={i === activeNode && isScanning}
          scale={i === activeNode ? 1.5 : 1}
        />
      ))}

      {/* Spider */}
      <CrawlerSpider
        position={DEFAULT_NODES[activeNode].pos}
        isScanning={isScanning}
      />

      <Particles />

      <OrbitControls
        enableZoom={false}
        enablePan={false}
        autoRotate
        autoRotateSpeed={0.4}
        maxPolarAngle={Math.PI * 0.65}
        minPolarAngle={Math.PI * 0.35}
      />
    </>
  );
}

export default function CrawlerScene({
  isScanning = false,
  scanScore = null,
  height = 280,
}: {
  isScanning?: boolean;
  scanScore?: number | null;
  height?: number;
}) {
  return (
    <div style={{ width: '100%', height, borderRadius: 16, overflow: 'hidden' }}>
      <Canvas
        camera={{ position: [0, 0, 4.5], fov: 50 }}
        gl={{ alpha: true, antialias: true }}
        style={{ background: 'transparent' }}
      >
        <CrawlerSceneInner isScanning={isScanning} scanScore={scanScore} />
      </Canvas>
    </div>
  );
}
