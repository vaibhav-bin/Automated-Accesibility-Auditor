import { useRef, useMemo } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { EffectComposer, Bloom } from '@react-three/postprocessing';
import * as THREE from 'three';

function Globe({ score }: { score: number }) {
  const wireRef = useRef<THREE.Mesh>(null);
  const fillRef = useRef<THREE.Mesh>(null);
  const glowRef = useRef<THREE.Mesh>(null);

  const color = useMemo(() => {
    if (score >= 80) return '#10b981';
    if (score >= 50) return '#f59e0b';
    return '#f43f5e';
  }, [score]);

  // Fill = partial sphere using theta length proportional to score
  const thetaLength = (score / 100) * Math.PI;

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (wireRef.current) {
      wireRef.current.rotation.y = t * 0.15;
      wireRef.current.rotation.x = Math.sin(t * 0.1) * 0.1;
    }
    if (fillRef.current) {
      fillRef.current.rotation.y = t * 0.15;
      fillRef.current.rotation.x = Math.sin(t * 0.1) * 0.1;
    }
    if (glowRef.current) {
      const s = 1.05 + Math.sin(t * 1.5) * 0.03;
      glowRef.current.scale.setScalar(s);
      glowRef.current.rotation.y = t * 0.15;
    }
  });

  return (
    <group>
      <ambientLight intensity={0.1} />
      <pointLight position={[2, 2, 2]} intensity={0.8} color={color} />

      {/* Wireframe shell */}
      <mesh ref={wireRef}>
        <sphereGeometry args={[1, 28, 28]} />
        <meshStandardMaterial
          color="#3b82f6"
          wireframe
          transparent
          opacity={0.12}
        />
      </mesh>

      {/* Filled portion (score %) */}
      <mesh ref={fillRef} rotation={[Math.PI, 0, 0]}>
        <sphereGeometry args={[0.97, 32, 32, 0, Math.PI * 2, 0, thetaLength]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={1.5}
          transparent
          opacity={0.6}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>

      {/* Outer glow */}
      <mesh ref={glowRef}>
        <sphereGeometry args={[1.15, 24, 24]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.04}
          toneMapped={false}
        />
      </mesh>

      <EffectComposer>
        <Bloom luminanceThreshold={0.3} intensity={0.8} mipmapBlur />
      </EffectComposer>
    </group>
  );
}

export default function ScoreGlobe({
  score,
  size = 140,
}: {
  score: number;
  size?: number;
}) {
  return (
    <div style={{ width: size, height: size }}>
      <Canvas
        camera={{ position: [0, 0, 2.8], fov: 40 }}
        gl={{ alpha: true, antialias: true }}
        style={{ background: 'transparent' }}
      >
        <Globe score={score} />
      </Canvas>
    </div>
  );
}
