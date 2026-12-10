"use client";

import { useEffect, useRef } from "react";
import styles from "./AnimatedHeadline.module.css";

const FIRST = "Crowds,";
const SECOND = "understood.";

// Timings in seconds for one round.
const FLIP_OUT_AT = 11; // finished words stay readable for about 8 seconds before this
const ROUND = 11.9;
const WAVES = [2.75, 6.8];

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const easeOut = (x: number) => 1 - Math.pow(1 - clamp(x), 3);
const easeInOut = (x: number) => {
  const v = clamp(x);
  return v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2;
};
const random = (i: number) => {
  const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** "Crowds, understood." appears as an outline, flips solid letter by letter, then loops. */
export function AnimatedHeadline() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scanRef = useRef<HTMLSpanElement>(null);
  const glowRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const scan = scanRef.current;
    const glow = glowRef.current;
    const g = canvas?.getContext("2d");
    if (!wrap || !canvas || !scan || !glow || !g) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const letters = Array.from(wrap.querySelectorAll<HTMLElement>("[data-letter]"));
    const corners = Array.from(wrap.querySelectorAll<HTMLElement>("[data-corner]"));
    let centres: Array<[number, number]> = [];

    // Where each letter sits, so its sparks start from the right place.
    const measure = () => {
      letters.forEach((el) => (el.style.transform = ""));
      const box = wrap.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const width = box.width + 180;
      const height = box.height + 180;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      centres = letters.map((el) => {
        const r = el.getBoundingClientRect();
        return [r.left - box.left + r.width / 2 + 90, r.top - box.top + r.height / 2 + 90];
      });
    };

    let frame = 0;
    let start = 0;

    const draw = (now: number) => {
      start = start || now;
      const t = ((now - start) / 1000) % ROUND;
      g.clearRect(0, 0, canvas.width, canvas.height);

      letters.forEach((el, i) => {
        const lockAt = 0.85 + i * 0.085;
        // 0 = outline, 1 = solid. The style swaps while the letter is edge-on.
        const k = t < FLIP_OUT_AT ? clamp((t - lockAt + 0.2) / 0.48) : 1 - clamp((t - FLIP_OUT_AT - i * 0.025) / 0.36);
        const solid = k >= 0.5;
        const rotate = k < 0.5 ? k * 180 : (k - 1) * 180 + Math.sin(clamp((k - 0.5) * 2) * Math.PI) * 14;
        const wave = clamp(WAVES.reduce((sum, at) => sum + Math.max(0, 1 - Math.abs((t - at) * 15 - i) / 2.8), 0));
        const flash = solid && t < 4 ? Math.max(0, 1 - Math.abs(t - lockAt - 0.18) / 0.22) : 0;
        const light = Math.max(wave, flash);
        const base = i < FIRST.length ? [215, 240, 241] : [67, 199, 215];

        el.style.transform = `translateY(${-wave * 16 - Math.sin(k * Math.PI) * 18}px) rotateX(${rotate}deg) scale(${1 + wave * 0.14 + flash * 0.1})`;
        el.style.color = solid ? `rgb(${base.map((v) => Math.round(v + (255 - v) * light)).join(",")})` : "transparent";
        el.style.setProperty("-webkit-text-stroke", solid ? "0 transparent" : "1.3px rgba(125,244,255,.95)");
        el.style.filter = solid ? "none" : "drop-shadow(0 0 6px rgba(110,240,255,.8))";
        el.style.textShadow = solid ? `0 0 ${light * 30}px rgba(150,250,255,${light})` : "none";

        const age = t - lockAt - 0.1;
        if (age > 0 && age < 0.6 && centres[i]) {
          for (let j = 0; j < 9; j++) {
            const angle = random(i * 13 + j) * Math.PI * 2;
            const reach = (40 + random(i * 7 + j * 3) * 80) * easeOut(age / 0.6);
            g.globalAlpha = 1 - age / 0.6;
            g.fillStyle = j % 3 ? "#8ff6ff" : "#ffffff";
            g.beginPath();
            g.arc(centres[i][0] + Math.cos(angle) * reach, centres[i][1] + Math.sin(angle) * reach * 0.7 + age * age * 40, 1.8 * (1 - age), 0, Math.PI * 2);
            g.fill();
          }
        }
      });
      g.globalAlpha = 1;

      // Detection frame: closes in at the start of a round and opens again at the end.
      // Narrow screens have little room above and below, so the frame moves less there.
      const spread = window.innerWidth < 800 ? 6 : 46;
      const closing = t < 0.8 ? (1 - easeOut(t / 0.8)) * spread : 0;
      const opening = t > FLIP_OUT_AT ? easeInOut((t - FLIP_OUT_AT) / (ROUND - FLIP_OUT_AT)) * spread : 0;
      const pulse = t > 2.45 && t < 2.85 ? Math.sin(((t - 2.45) / 0.4) * Math.PI) * -8 : 0;
      corners.forEach((el) => el.style.setProperty("--grow", `${closing + opening + pulse}px`));
      glow.style.opacity = String(t < 2.4 ? 1 : Math.max(0.25, 1 - (t - 2.4)));

      let sweep = -1;
      let upwards = false;
      if (t < 0.85) sweep = t / 0.85;
      else if (t >= 3.1 && t < 4.4) sweep = (t - 3.1) / 1.3;
      else if (t >= FLIP_OUT_AT) {
        sweep = (t - FLIP_OUT_AT) / (ROUND - FLIP_OUT_AT);
        upwards = true;
      }
      if (sweep >= 0 && sweep <= 1) {
        scan.style.opacity = String(Math.min(1, 0.35 + Math.sin(sweep * Math.PI)));
        scan.style.top = `calc(-9px + (100% + 18px) * ${easeInOut(upwards ? 1 - sweep : sweep)})`;
      } else {
        scan.style.opacity = "0";
      }

      frame = requestAnimationFrame(draw);
    };

    measure();
    wrap.classList.remove(styles.pending);
    window.addEventListener("resize", measure);
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
    };
  }, []);

  const spell = (word: string) =>
    Array.from(word).map((letter, i) => (
      <i key={i} data-letter className={styles.letter} aria-hidden="true">
        {letter}
      </i>
    ));

  return (
    <div ref={wrapRef} className={`${styles.wrap} ${styles.pending}`}>
      <span ref={glowRef} className={styles.glow} />
      <h1 className={styles.title} aria-label={`${FIRST} ${SECOND}`}>
        {spell(FIRST)}
        <br />
        <span className={styles.line}>{spell(SECOND)}</span>
      </h1>
      <canvas ref={canvasRef} className={styles.sparks} aria-hidden="true" />
      <span ref={scanRef} className={styles.scan} />
      {[styles.topLeft, styles.topRight, styles.bottomLeft, styles.bottomRight].map((position) => (
        <span key={position} data-corner className={`${styles.corner} ${position}`} />
      ))}
    </div>
  );
}
