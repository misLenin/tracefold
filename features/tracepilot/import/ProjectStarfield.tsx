"use client";

import { useEffect, useMemo, useRef } from "react";

export interface ProjectStarfieldProps {
  engaged?: boolean;
  className?: string;
}

type StarTone = "bone" | "silver" | "ash";

interface StarPoint {
  x: number;
  y: number;
  z: number;
  distance: number;
  size: number;
  opacity: number;
  tone: StarTone;
}

interface ProjectedStar {
  star: StarPoint;
  x: number;
  y: number;
  radius: number;
  alpha: number;
}

interface PointerPosition {
  x: number;
  y: number;
}

const TAU = Math.PI * 2;
const STAR_COUNT = 320;
const MIN_DISTANCE = 150;
const MAX_DISTANCE = 2100;
const NEAR_PLANE = 34;

const TONE_RGB: Record<StarTone, readonly [number, number, number]> = {
  bone: [241, 241, 241],
  silver: [203, 203, 203],
  ash: [154, 154, 154],
};

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

function smoothstep(value: number) {
  const normalized = clamp(value, 0, 1);
  return normalized * normalized * (3 - 2 * normalized);
}

function halton(index: number, base: number) {
  let value = 0;
  let fraction = 1 / base;
  let remaining = index;

  while (remaining > 0) {
    value += fraction * (remaining % base);
    remaining = Math.floor(remaining / base);
    fraction /= base;
  }

  return value;
}

function buildStarCatalog(): StarPoint[] {
  const points: StarPoint[] = [];

  for (let index = 1; index <= STAR_COUNT; index += 1) {
    const longitude = halton(index, 2) * TAU;
    const vertical = halton(index, 3) * 2 - 1;
    const radial = Math.sqrt(Math.max(0, 1 - vertical * vertical));
    const distance = MIN_DISTANCE + Math.pow(halton(index, 5), 0.58) * (MAX_DISTANCE - MIN_DISTANCE);
    const emphasis = Math.pow(halton(index, 7), 5.4);
    const toneSeed = halton(index, 11);
    const tone: StarTone = toneSeed > 0.9 ? "ash" : toneSeed > 0.62 ? "silver" : "bone";

    points.push({
      x: Math.cos(longitude) * radial * distance,
      y: vertical * distance,
      z: Math.sin(longitude) * radial * distance,
      distance,
      size: 0.62 + emphasis * 1.22,
      opacity: 0.26 + halton(index, 13) * 0.66,
      tone,
    });
  }

  return points.sort((left, right) => right.distance - left.distance);
}

function drawStaticSpace(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  pixelRatio: number,
) {
  canvas.width = Math.max(1, Math.round(width * pixelRatio));
  canvas.height = Math.max(1, Math.round(height * pixelRatio));
  const context = canvas.getContext("2d");
  if (!context) return;

  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.fillStyle = "#020202";
  context.fillRect(0, 0, width, height);

  const leftNebula = context.createRadialGradient(
    width * 0.18,
    height * 0.42,
    0,
    width * 0.18,
    height * 0.42,
    Math.max(width, height) * 0.68,
  );
  leftNebula.addColorStop(0, "rgba(112, 112, 112, 0.045)");
  leftNebula.addColorStop(0.42, "rgba(62, 62, 62, 0.025)");
  leftNebula.addColorStop(1, "rgba(2, 2, 2, 0)");
  context.fillStyle = leftNebula;
  context.fillRect(0, 0, width, height);

  const upperNebula = context.createRadialGradient(
    width * 0.8,
    height * 0.22,
    0,
    width * 0.8,
    height * 0.22,
    Math.max(width, height) * 0.55,
  );
  upperNebula.addColorStop(0, "rgba(103, 103, 103, 0.035)");
  upperNebula.addColorStop(0.5, "rgba(48, 48, 48, 0.018)");
  upperNebula.addColorStop(1, "rgba(2, 2, 2, 0)");
  context.fillStyle = upperNebula;
  context.fillRect(0, 0, width, height);

  context.save();
  context.translate(width * 0.52, height * 0.5);
  context.rotate(-0.2);
  context.scale(1.2, 0.32);
  const galaxy = context.createRadialGradient(0, 0, 0, 0, 0, Math.max(width, height) * 0.72);
  galaxy.addColorStop(0, "rgba(145, 145, 145, 0.038)");
  galaxy.addColorStop(0.3, "rgba(92, 92, 92, 0.025)");
  galaxy.addColorStop(0.72, "rgba(44, 44, 44, 0.012)");
  galaxy.addColorStop(1, "rgba(2, 2, 2, 0)");
  context.fillStyle = galaxy;
  context.beginPath();
  context.arc(0, 0, Math.max(width, height) * 0.72, 0, TAU);
  context.fill();
  context.restore();

  const vignette = context.createRadialGradient(
    width * 0.5,
    height * 0.46,
    Math.min(width, height) * 0.12,
    width * 0.5,
    height * 0.46,
    Math.max(width, height) * 0.74,
  );
  vignette.addColorStop(0, "rgba(2, 2, 2, 0)");
  vignette.addColorStop(0.68, "rgba(2, 2, 2, 0.22)");
  vignette.addColorStop(1, "rgba(0, 0, 0, 0.82)");
  context.fillStyle = vignette;
  context.fillRect(0, 0, width, height);
}

export function ProjectStarfield({ engaged = false, className = "" }: ProjectStarfieldProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engagedRef = useRef(engaged);
  const renderStaticRef = useRef<(() => void) | null>(null);
  const stars = useMemo(() => buildStarCatalog(), []);

  useEffect(() => {
    engagedRef.current = engaged;
    renderStaticRef.current?.();
  }, [engaged]);

  useEffect(() => {
    const rootCandidate = rootRef.current;
    const canvasCandidate = canvasRef.current;
    if (!rootCandidate || !canvasCandidate) return;
    const root: HTMLDivElement = rootCandidate;
    const canvas: HTMLCanvasElement = canvasCandidate;

    const contextCandidate = canvas.getContext("2d", { alpha: false });
    if (!contextCandidate) return;
    const context: CanvasRenderingContext2D = contextCandidate;

    const background = document.createElement("canvas");
    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const activePointers = new Map<number, PointerPosition>();

    let width = 1;
    let height = 1;
    let pixelRatio = 1;
    let frameId: number | null = null;
    let reducedMotion = reducedMotionQuery.matches;
    let startTime = performance.now();
    let previousTime = startTime;
    let yaw = 0;
    let pitch = 0;
    let manualYaw = 0;
    let manualPitch = 0;
    let hoverYaw = 0;
    let hoverPitch = 0;
    let zoom = 1;
    let targetZoom = 1;
    let cameraAdvance = engagedRef.current ? 105 : 0;
    let lastDragX = 0;
    let lastDragY = 0;
    let pinchDistance = 0;

    function projectStar(star: StarPoint, currentYaw: number, currentPitch: number, advance: number, focalLength: number) {
      const yawCosine = Math.cos(currentYaw);
      const yawSine = Math.sin(currentYaw);
      const pitchCosine = Math.cos(currentPitch);
      const pitchSine = Math.sin(currentPitch);

      const yawX = yawCosine * star.x - yawSine * star.z;
      const yawZ = yawSine * star.x + yawCosine * star.z;
      const rotatedY = pitchCosine * star.y - pitchSine * yawZ;
      const rotatedZ = pitchSine * star.y + pitchCosine * yawZ - advance;

      if (rotatedZ <= NEAR_PLANE) return null;

      return {
        x: width * 0.5 + (yawX / rotatedZ) * focalLength,
        y: height * 0.5 + (rotatedY / rotatedZ) * focalLength,
        depth: rotatedZ,
      };
    }

    function render(now: number, forceFinal = false) {
      const delta = clamp(now - previousTime, 0, 50);
      previousTime = now;
      const elapsed = forceFinal ? 2400 : now - startTime;
      const interpolation = forceFinal ? 1 : 1 - Math.exp(-delta * 0.0075);
      const targetYaw = manualYaw + hoverYaw;
      const targetPitch = manualPitch + hoverPitch;
      const targetAdvance = engagedRef.current ? 105 : 0;

      yaw += (targetYaw - yaw) * interpolation;
      pitch += (targetPitch - pitch) * interpolation;
      zoom += (targetZoom - zoom) * interpolation;
      cameraAdvance += (targetAdvance - cameraAdvance) * interpolation;

      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      context.clearRect(0, 0, width, height);
      context.drawImage(background, 0, 0, width, height);

      const focalLength = Math.min(width, height) * 0.92 * zoom;
      const projected: ProjectedStar[] = [];
      const useReducedMobileDensity = width < 680;

      for (let index = 0; index < stars.length; index += 1) {
        const star = stars[index];
        if (useReducedMobileDensity && index % 2 === 1) continue;
        const projection = projectStar(star, yaw, pitch, cameraAdvance, focalLength);
        if (!projection) continue;

        const margin = 64;
        if (
          projection.x < -margin
          || projection.x > width + margin
          || projection.y < -margin
          || projection.y > height + margin
        ) continue;

        const distanceDepth = clamp((star.distance - MIN_DISTANCE) / (MAX_DISTANCE - MIN_DISTANCE), 0, 1);
        const revealDelay = (1 - distanceDepth) * 760;
        const reveal = reducedMotion || forceFinal ? 1 : smoothstep((elapsed - revealDelay) / 620);
        if (reveal <= 0) continue;

        const perspectiveScale = clamp(410 / projection.depth, 0.34, 2.7);
        const radius = star.size * perspectiveScale;
        const depthFade = clamp((projection.depth - NEAR_PLANE) / 115, 0, 1);
        const alpha = star.opacity * reveal * depthFade;

        projected.push({ star, x: projection.x, y: projection.y, radius, alpha });
      }

      context.save();
      for (const point of projected) {
        const [red, green, blue] = TONE_RGB[point.star.tone];
        context.fillStyle = `rgba(${red}, ${green}, ${blue}, ${point.alpha})`;
        if (point.radius < 0.72) {
          const crispSize = Math.max(0.48, point.radius * 1.25);
          context.fillRect(point.x - crispSize * 0.5, point.y - crispSize * 0.5, crispSize, crispSize);
        } else {
          context.beginPath();
          context.arc(point.x, point.y, point.radius, 0, TAU);
          context.fill();
        }
      }
      context.restore();
    }

    function renderStaticFrame() {
      if (!reducedMotion) return;
      render(performance.now(), true);
    }

    function animate(now: number) {
      render(now);
      frameId = window.requestAnimationFrame(animate);
    }

    function startAnimation() {
      if (reducedMotion || frameId !== null) return;
      previousTime = performance.now();
      frameId = window.requestAnimationFrame(animate);
    }

    function stopAnimation() {
      if (frameId === null) return;
      window.cancelAnimationFrame(frameId);
      frameId = null;
    }

    function resize() {
      const bounds = root.getBoundingClientRect();
      width = Math.max(1, bounds.width);
      height = Math.max(1, bounds.height);
      pixelRatio = clamp(window.devicePixelRatio || 1, 1, 2);
      canvas.width = Math.max(1, Math.round(width * pixelRatio));
      canvas.height = Math.max(1, Math.round(height * pixelRatio));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      drawStaticSpace(background, width, height, pixelRatio);
      render(performance.now(), reducedMotion);
    }

    function pointerDistance() {
      const points = Array.from(activePointers.values());
      if (points.length < 2) return 0;
      return Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
    }

    function handlePointerDown(event: PointerEvent) {
      activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      canvas.setPointerCapture(event.pointerId);
      lastDragX = event.clientX;
      lastDragY = event.clientY;
      if (activePointers.size === 2) pinchDistance = pointerDistance();
      event.preventDefault();
    }

    function handlePointerMove(event: PointerEvent) {
      if (activePointers.has(event.pointerId)) {
        activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

        if (activePointers.size >= 2) {
          const nextDistance = pointerDistance();
          if (pinchDistance > 0 && nextDistance > 0) {
            targetZoom = clamp(targetZoom * (nextDistance / pinchDistance), 0.72, 1.62);
          }
          pinchDistance = nextDistance;
        } else {
          const deltaX = event.clientX - lastDragX;
          const deltaY = event.clientY - lastDragY;
          manualYaw += deltaX * 0.0032;
          manualPitch = clamp(manualPitch + deltaY * 0.0028, -0.72, 0.72);
          hoverYaw = 0;
          hoverPitch = 0;
          lastDragX = event.clientX;
          lastDragY = event.clientY;
        }
      } else if (event.pointerType === "mouse") {
        const bounds = canvas.getBoundingClientRect();
        const normalizedX = (event.clientX - bounds.left) / Math.max(1, bounds.width) - 0.5;
        const normalizedY = (event.clientY - bounds.top) / Math.max(1, bounds.height) - 0.5;
        hoverYaw = normalizedX * 0.1;
        hoverPitch = normalizedY * 0.075;
      }

      renderStaticFrame();
    }

    function handlePointerEnd(event: PointerEvent) {
      activePointers.delete(event.pointerId);
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      pinchDistance = activePointers.size >= 2 ? pointerDistance() : 0;
      const remaining = activePointers.values().next().value as PointerPosition | undefined;
      if (remaining) {
        lastDragX = remaining.x;
        lastDragY = remaining.y;
      }
      renderStaticFrame();
    }

    function handlePointerLeave() {
      if (activePointers.size > 0) return;
      hoverYaw = 0;
      hoverPitch = 0;
      renderStaticFrame();
    }

    function handleWheel(event: WheelEvent) {
      event.preventDefault();
      targetZoom = clamp(targetZoom * Math.exp(-event.deltaY * 0.0012), 0.72, 1.62);
      renderStaticFrame();
    }

    function handleMotionPreference(event: MediaQueryListEvent) {
      reducedMotion = event.matches;
      if (reducedMotion) {
        stopAnimation();
        render(performance.now(), true);
      } else {
        startTime = performance.now() - 2400;
        startAnimation();
      }
    }

    canvas.addEventListener("pointerdown", handlePointerDown);
    canvas.addEventListener("pointermove", handlePointerMove);
    canvas.addEventListener("pointerup", handlePointerEnd);
    canvas.addEventListener("pointercancel", handlePointerEnd);
    canvas.addEventListener("pointerleave", handlePointerLeave);
    canvas.addEventListener("wheel", handleWheel, { passive: false });
    reducedMotionQuery.addEventListener("change", handleMotionPreference);

    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    if (resizeObserver) resizeObserver.observe(root);
    else window.addEventListener("resize", resize);

    renderStaticRef.current = renderStaticFrame;
    resize();
    startAnimation();

    return () => {
      stopAnimation();
      renderStaticRef.current = null;
      resizeObserver?.disconnect();
      if (!resizeObserver) window.removeEventListener("resize", resize);
      reducedMotionQuery.removeEventListener("change", handleMotionPreference);
      canvas.removeEventListener("pointerdown", handlePointerDown);
      canvas.removeEventListener("pointermove", handlePointerMove);
      canvas.removeEventListener("pointerup", handlePointerEnd);
      canvas.removeEventListener("pointercancel", handlePointerEnd);
      canvas.removeEventListener("pointerleave", handlePointerLeave);
      canvas.removeEventListener("wheel", handleWheel);
      activePointers.clear();
    };
  }, [stars]);

  return (
    <div
      ref={rootRef}
      className={["project-starfield", className].filter(Boolean).join(" ")}
      data-engaged={engaged ? "true" : "false"}
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        background: "#020202",
        touchAction: "none",
      }}
    >
      <canvas
        ref={canvasRef}
        className="project-starfield__canvas"
        aria-hidden="true"
        style={{ display: "block", width: "100%", height: "100%", cursor: "grab" }}
      />
    </div>
  );
}
