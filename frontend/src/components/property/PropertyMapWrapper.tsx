"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";

// Leaflet/react-leaflet touch `window` at module-eval time, so this map must be
// client-only — `next/dynamic({ ssr: false })`, not `React.lazy` (which still
// runs on the server and throws "window is not defined").
const PropertyMapLazy = dynamic(
  () => import("./PropertyMap").then((mod) => ({ default: mod.PropertyMap })),
  { ssr: false },
);

interface PropertyMapWrapperProps {
  latitude: number;
  longitude: number;
  showMap: boolean;
  locationLabel?: string;
}

/** Same box as the map itself, so swapping placeholder → map shifts nothing. */
const PLACEHOLDER_CLASS = "h-[266px] w-full animate-pulse rounded-2xl bg-surface-inset md:h-[380px]";

/**
 * Performance (2026-11-15): Leaflet's JS and the tile requests used to start on
 * page load although the map sits far below the fold, which was most of the
 * property page's main-thread blocking on mobile. The map now mounts when its
 * placeholder comes within 400px of the viewport. The placeholder has the
 * map's exact height, so there is no layout shift. Without IntersectionObserver
 * (very old browsers) it mounts immediately, as before.
 */
export function PropertyMapWrapper({
  latitude,
  longitude,
  showMap,
  locationLabel,
}: PropertyMapWrapperProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(!showMap);

  useEffect(() => {
    if (near) return;
    const el = hostRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: "400px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [near]);

  if (!near) {
    return <div ref={hostRef} className={PLACEHOLDER_CLASS} aria-hidden />;
  }

  return (
    <Suspense fallback={<div className={PLACEHOLDER_CLASS} aria-hidden />}>
      <PropertyMapLazy
        latitude={latitude}
        longitude={longitude}
        showMap={showMap}
        locationLabel={locationLabel}
      />
    </Suspense>
  );
}
