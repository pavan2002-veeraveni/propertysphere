'use client';

import React, { useEffect, useRef } from 'react';
import L from 'leaflet';

export interface MapPropertyPoint {
  id: string;
  name: string;
  city?: string;
  state?: string;
  latitude: number;
  longitude: number;
  distanceKm?: number;
  rent?: number;
}

export function PropertyMap({
  points,
  center = [30.2672, -97.7431],
  zoom = 12,
}: {
  points: MapPropertyPoint[];
  center?: [number, number];
  zoom?: number;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    if (!mapRef.current) {
      mapRef.current = L.map(containerRef.current).setView(center, zoom);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
      }).addTo(mapRef.current);
    } else {
      mapRef.current.setView(center, zoom);
    }

    const map = mapRef.current;
    const markers: L.CircleMarker[] = [];

    points.forEach((p) => {
      if (Number.isFinite(p.latitude) && Number.isFinite(p.longitude)) {
        const marker = L.circleMarker([p.latitude, p.longitude], {
          radius: 9,
          fillColor: '#2563eb',
          color: '#ffffff',
          weight: 2,
          fillOpacity: 0.9,
        })
          .addTo(map)
          .bindPopup(
            `<strong>${p.name}</strong><br/>${p.city ?? ''} ${p.state ?? ''}${
              p.distanceKm !== undefined ? `<br/>${p.distanceKm} km away` : ''
            }`,
          );
        markers.push(marker);
      }
    });

    return () => {
      markers.forEach((m) => m.remove());
    };
  }, [points, center, zoom]);

  return (
    <div
      ref={containerRef}
      className="h-80 w-full rounded-xl border border-slate-200 overflow-hidden z-10"
      aria-label="Interactive property map"
    />
  );
}
