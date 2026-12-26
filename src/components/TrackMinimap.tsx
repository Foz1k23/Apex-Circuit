import React, { useMemo } from 'react';
import { MinimapMarker } from '../game/types';

interface TrackMinimapProps {
  points: { x: number; z: number }[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  markers: MinimapMarker[];
}

export const TrackMinimap: React.FC<TrackMinimapProps> = ({ points, bounds, markers }) => {
  const size = 128;
  const pad = 12;

  const { pathD, project, startPt } = useMemo(() => {
    const spanX = Math.max(1, bounds.maxX - bounds.minX);
    const spanZ = Math.max(1, bounds.maxZ - bounds.minZ);
    const scale = (size - pad * 2) / Math.max(spanX, spanZ);
    const offsetX = (size - spanX * scale) * 0.5;
    const offsetZ = (size - spanZ * scale) * 0.5;

    // Flip X horizontally so screen-right matches chase-camera orientation cleanly
    const proj = (x: number, z: number) => ({
      px: size - (offsetX + (x - bounds.minX) * scale),
      py: size - (offsetZ + (z - bounds.minZ) * scale),
    });

    if (points.length === 0) {
      return { pathD: '', project: proj, startPt: { px: size / 2, py: size / 2 } };
    }

    const dParts = points.map((p, i) => {
      const { px, py } = proj(p.x, p.z);
      return `${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`;
    });
    dParts.push('Z');

    return {
      pathD: dParts.join(' '),
      project: proj,
      startPt: proj(points[0].x, points[0].z),
    };
  }, [points, bounds]);

  return (
    <div
      className="relative rounded-md border border-white/15 p-1"
      style={{ backgroundColor: 'rgba(11, 17, 26, 0.72)' }}
      aria-label="Track minimap"
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block">
        {/* Track outer silhouette */}
        <path
          d={pathD}
          fill="none"
          stroke="rgba(10, 14, 20, 0.9)"
          strokeWidth="8.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {/* Road surface ribbon */}
        <path
          d={pathD}
          fill="none"
          stroke="rgba(226, 232, 240, 0.78)"
          strokeWidth="4.2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {/* Start / Finish tick */}
        <circle cx={startPt.px} cy={startPt.py} r="3.2" fill="#f8fafc" stroke="#0f172a" strokeWidth="1.2" />

        {/* Opponent markers first */}
        {markers
          .filter((m) => !m.isPlayer)
          .map((m) => {
            const { px, py } = project(m.x, m.z);
            return (
              <circle
                key={m.id}
                cx={px}
                cy={py}
                r="4"
                fill={m.color}
                stroke="#0f172a"
                strokeWidth="1.4"
              />
            );
          })}

        {/* Player marker rendered on top */}
        {markers
          .filter((m) => m.isPlayer)
          .map((m) => {
            const { px, py } = project(m.x, m.z);
            return (
              <g key={m.id}>
                <circle cx={px} cy={py} r="6.2" fill="#f59e0b" fillOpacity="0.32" />
                <circle
                  cx={px}
                  cy={py}
                  r="4.6"
                  fill="#f59e0b"
                  stroke="#ffffff"
                  strokeWidth="1.8"
                />
              </g>
            );
          })}
      </svg>
    </div>
  );
};
