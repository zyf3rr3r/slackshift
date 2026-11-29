import type { Particle } from './render-contract';

const MAX_PARTICLES = 48;

/**
 * Isolated visual-only particle helpers. Uses caller-supplied random source
 * (default Math.random), strictly separated from the deterministic game LCG.
 */
export function spawnBurstParticles(
  existing: readonly Particle[],
  good: boolean,
  reducedMotion: boolean,
  random: () => number = Math.random,
): readonly Particle[] {
  if (reducedMotion) {
    return existing;
  }

  const next: Particle[] = [...existing];
  for (let i = 0; i < 18; i++) {
    const angle = random() * Math.PI * 2;
    const speed = 25 + random() * 75;
    next.push({
      x: 180,
      y: 430,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      remaining: 0.35 + random() * 0.4,
      good,
    });
  }

  return next.length > MAX_PARTICLES ? next.slice(next.length - MAX_PARTICLES) : next;
}

export function stepParticles(particles: readonly Particle[], dt: number): readonly Particle[] {
  if (particles.length === 0 || !Number.isFinite(dt) || dt <= 0) {
    return particles;
  }
  const next: Particle[] = [];
  for (const p of particles) {
    const remaining = p.remaining - dt;
    if (remaining > 0) {
      next.push({
        ...p,
        x: p.x + p.vx * dt,
        y: p.y + p.vy * dt,
        remaining,
      });
    }
  }
  return next;
}
