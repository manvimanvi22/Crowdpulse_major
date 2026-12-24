"use client";

import { useEffect, useRef } from "react";

/** Soft heartbeat line drawn behind the dashboard hero. It runs faster and taller as the risk score rises.
 *  Pure decoration: it never changes a number, and it stands still for people who ask for less motion. */
function beat(x: number): number {
  const m = ((x % 1) + 1) % 1;
  if (m < 0.1) return 0;
  if (m < 0.16) return -0.1 * Math.sin(((m - 0.1) / 0.06) * Math.PI);
  if (m < 0.2) return 0;
  if (m < 0.24) return -((m - 0.2) / 0.04) * 0.55;
  if (m < 0.3) return -0.55 + ((m - 0.24) / 0.06) * 1.45;
  if (m < 0.36) return 0.9 - ((m - 0.3) / 0.06) * 0.75;
  if (m < 0.4) return 0.15 - ((m - 0.36) / 0.04) * 0.15;
  if (m < 0.52) return 0.12 * Math.sin(((m - 0.4) / 0.12) * Math.PI);
  return 0;
}

const LINES = [
  { a: 1, al: 0.55, w: 2.2, off: 0 },
  { a: 0.6, al: 0.22, w: 1.6, off: 0.18 },
  { a: 0.35, al: 0.12, w: 1.2, off: 0.36 },
];

export function PulseLine({ risk }: { risk: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const riskRef = useRef(risk);
  riskRef.current = Math.max(0, Math.min(100, Number.isFinite(risk) ? risk : 0));

  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let W = 0, H = 0, phase = 0.3, speed = 0.2, raf = 0, last = performance.now(), visible = true;

    const resize = () => {
      const r = cv.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      W = r.width; H = r.height;
      cv.width = Math.max(1, Math.round(W * dpr));
      cv.height = Math.max(1, Math.round(H * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    };
    const draw = () => {
      const risk = riskRef.current;
      ctx.clearRect(0, 0, W, H);
      const base = H * 0.62;
      const amp = H * (0.1 + (0.22 * risk) / 100);
      const cycles = 2.2 + (risk / 100) * 2.4;
      for (const L of LINES) {
        ctx.beginPath();
        for (let x = 0; x <= W; x += 3) {
          const y = base - beat((x / W) * cycles - phase * (1 + L.off) + L.off) * amp * L.a;
          if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = `rgba(255,255,255,${L.al})`;
        ctx.lineWidth = L.w;
        ctx.lineJoin = "round";
        ctx.stroke();
      }
    };
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const target = 0.1 + (riskRef.current / 100) * 0.75;
      speed += (target - speed) * Math.min(1, dt * 3);
      phase += speed * dt;
      draw();
      raf = visible ? requestAnimationFrame(frame) : 0;
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(cv);
    let io: IntersectionObserver | null = null;
    if (!reduce) {
      raf = requestAnimationFrame(frame);
      io = new IntersectionObserver(([e]) => {
        visible = e.isIntersecting;
        if (visible && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
      });
      io.observe(cv);
    }
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io?.disconnect(); };
  }, []);

  return <canvas ref={ref} aria-hidden="true" className="hero-pulse" />;
}
