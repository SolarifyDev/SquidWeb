import React, { useEffect, useRef } from 'react'

interface FieldParticle {
  /** Base normalized screen position (0..1) on an organic jittered lattice */
  nx: number
  ny: number
  /** Intrinsic subtle depth layer (-1..1) for crisp 3D perspective parallax */
  zBias: number
  /** Organic phase offset for idle breathing & subtle wave shimmer */
  phase: number
  /** Slight per-particle scale factor */
  scale: number
  /** Subtle angular color offset for organic prismatic richness */
  hueOffset: number
}

interface ClickWave {
  x: number
  y: number
  radius: number
  alpha: number
}

// Bespoke "Deep-Ocean Prism" angular color wheel inspired by Antigravity's luminous spectrum,
// creatively tuned with cerulean-sapphire depth + cobalt + iris violet + velvet rose + warm amber.
const SPECTRUM: ReadonlyArray<readonly [number, number, number]> = [
  [14, 132, 218],  // Cerulean Sapphire
  [37, 99, 235],   // Royal Cobalt
  [79, 70, 229],   // Electric Indigo
  [139, 92, 246],  // Iris Violet
  [192, 38, 211],  // Luminous Orchid
  [225, 29, 72],   // Velvet Rose
  [244, 114, 42],  // Warm Coral
  [245, 166, 35],  // Soft Gold
  [99, 102, 241],  // Periwinkle bridge back to Cerulean
]

function sampleSpectrum(t: number): [number, number, number] {
  const wrapped = ((t % 1) + 1) % 1
  const scaled = wrapped * SPECTRUM.length
  const i0 = Math.floor(scaled) % SPECTRUM.length
  const i1 = (i0 + 1) % SPECTRUM.length
  const frac = scaled - Math.floor(scaled)
  // Smoothstep interpolation for silky color transitions
  const k = frac * frac * (3 - 2 * frac)
  const a = SPECTRUM[i0]
  const b = SPECTRUM[i1]
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ]
}

/** Deterministic pseudo-random helper so lattice jitter stays organic & balanced */
function hash2(ix: number, iy: number, seed: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123
  return n - Math.floor(n)
}

function buildFieldParticles(width: number, height: number): FieldParticle[] {
  const particles: FieldParticle[] = []
  // Airy ~34px spacing mirroring Antigravity's crisp studio density
  const cellSize = Math.max(30, Math.min(38, Math.round(Math.hypot(width, height) / 48)))
  const cols = Math.ceil(width / cellSize) + 2
  const rows = Math.ceil(height / cellSize) + 2

  for (let row = -1; row < rows; row += 1) {
    for (let col = -1; col < cols; col += 1) {
      // Hexagonal offset + organic jitter removes rigid grid artifacts while keeping uniform rhythm
      const hexShift = (row & 1) * 0.5
      const jx = (hash2(col, row, 1) - 0.5) * 0.72
      const jy = (hash2(col, row, 2) - 0.5) * 0.72
      const nx = (col + hexShift + 0.5 + jx) * (cellSize / Math.max(width, 1))
      const ny = (row + 0.5 + jy) * (cellSize / Math.max(height, 1))
      const zBias = hash2(col, row, 3) * 2 - 1
      const phase = hash2(col, row, 4) * Math.PI * 2
      const scale = 0.84 + hash2(col, row, 5) * 0.34
      const hueOffset = (hash2(col, row, 6) - 0.5) * 0.045

      particles.push({ nx, ny, zBias, phase, scale, hueOffset })
    }
  }

  return particles
}

/**
 * Antigravity-faithful slow-inertia 3D Gaussian wave particle field with Squid's creative twist:
 * - Viscous zero-gravity mouse follow (~1.4s gentle settling tail, never snappy)
 * - Sculpted dual-harmonic 3D crest ring where calm studio micro-dots swell into crisp short
 *   jewel-like capsules (2..7.5px) and smoothly taper back to delicate ambient flecks outside
 * - Slowly rotating prismatic color wave (Cerulean -> Cobalt -> Violet -> Velvet Rose -> Soft Gold)
 *   with subtle per-capsule luminous gradients & 3D perspective parallax
 */
export const AntigravityCanvas: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) return

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    const waves: ClickWave[] = []

    let width = window.innerWidth
    let height = window.innerHeight
    let dpr = Math.min(window.devicePixelRatio || 1, 2)
    let particles = buildFieldParticles(width, height)

    // Slow, velvety zero-gravity focal eye (~1.4s viscous settling tail)
    let focusX = width * 0.36
    let focusY = height * 0.5
    let targetX = focusX
    let targetY = focusY
    // Secondary ultra-slow trailing echo for subtle 3D depth parallax & harmonic echo ring
    let echoX = focusX
    let echoY = focusY
    let pointerActive = false
    let lastPointerMoveAt = 0

    const resize = () => {
      width = window.innerWidth
      height = window.innerHeight
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.floor(width * dpr)
      canvas.height = Math.floor(height * dpr)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      particles = buildFieldParticles(width, height)
    }

    resize()

    const onPointerMove = (event: PointerEvent) => {
      targetX = event.clientX
      targetY = event.clientY
      pointerActive = true
      lastPointerMoveAt = performance.now()
    }

    const onPointerLeave = () => {
      pointerActive = false
    }

    const onPointerDown = (event: PointerEvent) => {
      if (reducedMotion) return
      waves.push({ x: event.clientX, y: event.clientY, radius: 12, alpha: 0.85 })
      if (waves.length > 3) waves.shift()
    }

    window.addEventListener('resize', resize)
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('pointerdown', onPointerDown, { passive: true })
    document.addEventListener('mouseleave', onPointerLeave)

    let rafId = 0
    let lastTime = performance.now()
    let elapsed = 0

    const drawFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000)
      lastTime = now
      elapsed += dt

      // If pointer hasn't moved for 6s or left viewport, drift meditatively in a calm figure-8 orbit
      const idleDrift = !pointerActive || now - lastPointerMoveAt > 6500
      const desiredX = idleDrift
        ? width * 0.5 + Math.cos(elapsed * 0.22) * (width * 0.19)
        : targetX
      const desiredY = idleDrift
        ? height * 0.5 + Math.sin(elapsed * 0.31) * (height * 0.12)
        : targetY

      // Viscous zero-gravity exponential ease (~1.4s smooth settling tail, matching Antigravity's calm inertia)
      const followRate = idleDrift ? 0.95 : 2.15
      const kFocus = 1 - Math.exp(-dt * followRate)
      focusX += (desiredX - focusX) * kFocus
      focusY += (desiredY - focusY) * kFocus

      // Even slower secondary echo center creates sculptural 3D depth lag during mouse glides
      const kEcho = 1 - Math.exp(-dt * 1.1)
      echoX += (focusX - echoX) * kEcho
      echoY += (focusY - echoY) * kEcho

      ctx.clearRect(0, 0, width, height)

      // Update expanding click harmonic ripples
      for (let w = waves.length - 1; w >= 0; w -= 1) {
        waves[w].radius += 340 * dt
        waves[w].alpha *= Math.pow(0.16, dt)
        if (waves[w].alpha < 0.02 || waves[w].radius > Math.hypot(width, height)) {
          waves.splice(w, 1)
        }
      }

      const minDim = Math.min(width, height)
      const baseRingR = minDim * 0.42
      const bandSigma = minDim * 0.155
      const inv2SigmaSq = 1 / (2 * bandSigma * bandSigma)
      const secondaryR = baseRingR * 1.56
      const inv2EchoSigmaSq = 1 / (2 * (bandSigma * 0.85) * (bandSigma * 0.85))
      const centerX = width * 0.5
      const centerY = height * 0.5
      const spectrumRotation = elapsed * 0.032

      ctx.lineCap = 'round'

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i]

        // Calm micro-floating idle drift on each studio particle
        const bx = p.nx * width + Math.cos(elapsed * 0.55 + p.phase) * 3.5
        const by = p.ny * height + Math.sin(elapsed * 0.48 + p.phase * 1.3) * 3.5

        const dx = bx - focusX
        const dy = by - focusY
        const dist = Math.hypot(dx, dy) || 0.001
        const angle = Math.atan2(dy, dx)
        const dirX = dx / dist
        const dirY = dy / dist

        // Sculpted 3D organic ring contour (subtle living 2-lobe & 3-lobe breathing harmonics)
        const contourMod =
          1 +
          0.11 * Math.sin(angle * 2 + elapsed * 0.34) +
          0.065 * Math.cos(angle * 3 - elapsed * 0.24) +
          0.035 * Math.sin(elapsed * 0.8 + p.phase)
        const localRingR = baseRingR * contourMod

        // Primary 3D Gaussian crest envelope (0 at center eye, peaks at 1.0 along ring crest, fades smoothly outside)
        const delta = dist - localRingR
        const crest = Math.exp(-(delta * delta) * inv2SigmaSq)

        // Whisper-soft outer harmonic echo ring (Squid signature depth layer)
        const edx = bx - echoX
        const edy = by - echoY
        const eDist = Math.hypot(edx, edy) || 0.001
        const eDelta = eDist - secondaryR * contourMod
        const echoCrest = Math.exp(-(eDelta * eDelta) * inv2EchoSigmaSq) * 0.28

        // Click harmonic wave contribution
        let ripple = 0
        for (let w = 0; w < waves.length; w += 1) {
          const wv = waves[w]
          const wDist = Math.hypot(bx - wv.x, by - wv.y)
          const band = Math.abs(wDist - wv.radius)
          if (band < 72) {
            ripple += (1 - band / 72) * wv.alpha * 0.72
          }
        }

        // Combined 3D Z-elevation lift (0 = flat background, 1 = peak sculpted foreground crest)
        const lift = Math.min(1, crest + echoCrest + ripple)

        // True 3D perspective lift: raised crest particles bow gently outward & toward viewer
        const radialLiftPush = crest * 16 + ripple * 12
        const parallaxX = (bx - centerX) * lift * 0.032 + (focusX - echoX) * p.zBias * 0.08
        const parallaxY = (by - centerY) * lift * 0.032 + (focusY - echoY) * p.zBias * 0.08

        const sx = bx + dirX * radialLiftPush + parallaxX
        const sy = by + dirY * radialLiftPush + parallaxY

        if (sx < -16 || sx > width + 16 || sy < -16 || sy > height + 16) continue

        // Antigravity-faithful compact jewel-capsule proportions:
        // Tiny pinpoint specks (1..1.8px) in quiet eye & outer studio -> crisp short capsules (4..7.5px) at crest
        const capsuleLength = (0.6 + Math.pow(lift, 1.35) * 6.8) * p.scale
        const thickness = (1.05 + Math.pow(lift, 0.9) * 1.65) * p.scale

        // Quiet inner eye stays extra airy; outer studio stays delicate; crest shines cleanly
        const innerCalm = dist < localRingR * 0.58 ? 0.65 + (dist / (localRingR * 0.58)) * 0.35 : 1
        const alpha = Math.min(0.94, (0.14 + Math.pow(lift, 1.05) * 0.78) * innerCalm)

        // Slowly rotating multi-stop angular color wheel + subtle radial harmonic shift
        const huePos = angle / (Math.PI * 2) + spectrumRotation + (dist / (minDim * 2.4)) * 0.12 + p.hueOffset
        const [r, g, b] = sampleSpectrum(huePos)

        if (capsuleLength < 1.35) {
          // Delicate crisp micro-dot in the quiet eye & far studio corners
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`
          ctx.beginPath()
          ctx.arc(sx, sy, thickness * 0.52, 0, Math.PI * 2)
          ctx.fill()
        } else {
          // Subtle orbital curl (~7°) gives Squid's sculpted crest a graceful liquid flow
          const curl = 0.12 * crest
          const cosC = Math.cos(curl)
          const sinC = Math.sin(curl)
          const ux = dirX * cosC - dirY * sinC
          const uy = dirX * sinC + dirY * cosC

          const halfLen = capsuleLength * 0.5
          const x1 = sx - ux * halfLen
          const y1 = sy - uy * halfLen
          const x2 = sx + ux * halfLen
          const y2 = sy + uy * halfLen

          // Subtle luminous gradient along prominent crest capsules for tactile 3D polish
          if (lift > 0.55) {
            const [r2, g2, b2] = sampleSpectrum(huePos + 0.055)
            const grad = ctx.createLinearGradient(x1, y1, x2, y2)
            grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.72).toFixed(3)})`)
            grad.addColorStop(1, `rgba(${r2}, ${g2}, ${b2}, ${alpha.toFixed(3)})`)
            ctx.strokeStyle = grad
          } else {
            ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`
          }

          ctx.lineWidth = thickness
          ctx.beginPath()
          ctx.moveTo(x1, y1)
          ctx.lineTo(x2, y2)
          ctx.stroke()
        }
      }

      if (!reducedMotion && !document.hidden) {
        rafId = window.requestAnimationFrame(drawFrame)
      }
    }

    const onVisibility = () => {
      if (!document.hidden && !reducedMotion && rafId === 0) {
        lastTime = performance.now()
        rafId = window.requestAnimationFrame(drawFrame)
      } else if (document.hidden && rafId !== 0) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      }
    }

    document.addEventListener('visibilitychange', onVisibility)

    if (reducedMotion) {
      drawFrame(performance.now())
    } else {
      rafId = window.requestAnimationFrame(drawFrame)
    }

    return () => {
      window.cancelAnimationFrame(rafId)
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('mouseleave', onPointerLeave)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 h-full w-full"
    />
  )
}
