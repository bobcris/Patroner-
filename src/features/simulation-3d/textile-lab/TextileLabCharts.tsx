/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { HomogenizedConstitutiveParams, MechanicalCurvePoint } from '../../../engine/textile';

export interface StressStrainChartProps {
  readonly title: string;
  readonly xLabel: string;
  readonly yLabel: string;
  readonly primarySeries: readonly MechanicalCurvePoint[];
  readonly primaryLabel: string;
  readonly unloadSeries?: readonly MechanicalCurvePoint[];
  readonly secondarySeries?: readonly MechanicalCurvePoint[];
  readonly secondaryLabel?: string;
  readonly showFittedOverlay?: boolean;
}

/**
 * Crisp publication-grade SVG Stress-Strain / Force-Displacement / Hysteresis chart.
 */
export const TextileStressStrainChart: React.FC<StressStrainChartProps> = React.memo(
  ({
    title,
    xLabel,
    yLabel,
    primarySeries,
    primaryLabel,
    unloadSeries,
    secondarySeries,
    secondaryLabel,
    showFittedOverlay = true
  }) => {
    const W = 440;
    const H = 220;
    const padL = 54;
    const padR = 16;
    const padT = 18;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const allPoints = [
      ...primarySeries,
      ...(unloadSeries ?? []),
      ...(secondarySeries ?? [])
    ];
    const maxX = Math.max(1e-4, ...allPoints.map(p => p.strain));
    const maxY = Math.max(
      1e-3,
      ...allPoints.map(p => Math.max(p.stressNM, p.fittedStressNM ?? 0))
    ) * 1.08;

    const toX = (val: number) => padL + (val / maxX) * plotW;
    const toY = (val: number) => padT + plotH - (val / maxY) * plotH;

    const toPolyline = (pts: readonly MechanicalCurvePoint[], useFitted = false) =>
      pts
        .map(p => `${toX(p.strain).toFixed(1)},${toY(useFitted ? p.fittedStressNM ?? p.stressNM : p.stressNM).toFixed(1)}`)
        .join(' ');

    const xTicks = [0, 0.25, 0.5, 0.75, 1.0];
    const yTicks = [0, 0.25, 0.5, 0.75, 1.0];

    const hasFitted =
      showFittedOverlay && primarySeries.some(p => p.fittedStressNM !== undefined && p.strain > 0);

    return (
      <div className="bg-white border border-neutral-300 rounded-sm p-2.5 flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-neutral-900 tracking-tight">{title}</span>
          <div className="flex items-center gap-3 text-[10px] font-mono text-neutral-600">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-0.5 bg-[#C2593F] inline-block" />
              {primaryLabel}
            </span>
            {hasFitted && (
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-0.5 border-t border-dashed border-neutral-900 inline-block" />
                W_eff Fit
              </span>
            )}
            {unloadSeries && unloadSeries.length > 1 && (
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-0.5 bg-[#0284C7] inline-block" />
                Unload
              </span>
            )}
            {secondarySeries && secondaryLabel && (
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-0.5 bg-[#2E6F57] inline-block" />
                {secondaryLabel}
              </span>
            )}
          </div>
        </div>

        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block">
          {/* Grid lines */}
          {yTicks.map((t, idx) => {
            const y = padT + plotH * (1 - t);
            const val = maxY * t;
            return (
              <g key={`y-${idx}`}>
                <line
                  x1={padL}
                  y1={y}
                  x2={W - padR}
                  y2={y}
                  stroke={idx === 0 ? '#9CA3AF' : '#E5E7EB'}
                  strokeWidth={idx === 0 ? 1 : 0.75}
                />
                <text
                  x={padL - 6}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-neutral-500 text-[9px] font-mono"
                >
                  {val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val >= 10 ? val.toFixed(0) : val.toFixed(2)}
                </text>
              </g>
            );
          })}
          {xTicks.map((t, idx) => {
            const x = padL + plotW * t;
            const val = maxX * t;
            return (
              <g key={`x-${idx}`}>
                <line
                  x1={x}
                  y1={padT}
                  x2={x}
                  y2={padT + plotH}
                  stroke={idx === 0 ? '#9CA3AF' : '#E5E7EB'}
                  strokeWidth={idx === 0 ? 1 : 0.75}
                />
                <text
                  x={x}
                  y={padT + plotH + 13}
                  textAnchor="middle"
                  className="fill-neutral-500 text-[9px] font-mono"
                >
                  {maxX <= 1.5 ? `${(val * 100).toFixed(1)}%` : val.toFixed(0)}
                </text>
              </g>
            );
          })}

          {/* Hysteresis loop shaded polygon when unloading branch is present */}
          {unloadSeries && unloadSeries.length > 1 && (
            <polygon
              points={`${toPolyline(primarySeries)} ${toPolyline(unloadSeries)}`}
              fill="rgba(194, 89, 63, 0.12)"
            />
          )}

          {/* Secondary curve */}
          {secondarySeries && secondarySeries.length > 1 && (
            <polyline
              fill="none"
              stroke="#2E6F57"
              strokeWidth="1.8"
              points={toPolyline(secondarySeries)}
            />
          )}

          {/* Primary RUC curve */}
          {primarySeries.length > 1 && (
            <polyline
              fill="none"
              stroke="#C2593F"
              strokeWidth="2.1"
              points={toPolyline(primarySeries)}
            />
          )}

          {/* Unload branch */}
          {unloadSeries && unloadSeries.length > 1 && (
            <polyline
              fill="none"
              stroke="#0284C7"
              strokeWidth="1.8"
              points={toPolyline(unloadSeries)}
            />
          )}

          {/* Homogenized W_eff dashed fit overlay */}
          {hasFitted && (
            <polyline
              fill="none"
              stroke="#171717"
              strokeWidth="1.5"
              strokeDasharray="4 3"
              points={toPolyline(primarySeries, true)}
            />
          )}

          {/* Sample dots on primary series */}
          {primarySeries.map((pt, idx) => (
            <circle
              key={idx}
              cx={toX(pt.strain)}
              cy={toY(pt.stressNM)}
              r="2.4"
              fill="#C2593F"
            />
          ))}

          {/* Axis labels */}
          <text
            x={padL + plotW * 0.5}
            y={H - 4}
            textAnchor="middle"
            className="fill-neutral-700 text-[9.5px] font-mono"
          >
            {xLabel}
          </text>
          <text
            x={12}
            y={padT + plotH * 0.5}
            textAnchor="middle"
            transform={`rotate(-90 12 ${padT + plotH * 0.5})`}
            className="fill-neutral-700 text-[9.5px] font-mono"
          >
            {yLabel}
          </text>
        </svg>
      </div>
    );
  }
);

TextileStressStrainChart.displayName = 'TextileStressStrainChart';

/**
 * Polar Directional Orthotropic Stiffness Diagram E(θ) around 360° (Warp/Weft/Bias or Course/Wale).
 */
export const DirectionalStiffnessPolarChart: React.FC<{
  readonly constitutive: HomogenizedConstitutiveParams;
  readonly family: 'woven' | 'knitted';
  readonly grainAngleDeg?: number;
}> = React.memo(({ constitutive, family, grainAngleDeg = 0 }) => {
  const viewW = 264;
  const viewH = 210;
  const cx = 114;
  const cy = 108;
  const maxR = 68;

  const { e1NM, e2NM, g12NM, nu12 } = constitutive;
  const samples: Array<{ angle: number; E: number }> = [];
  let maxE = Math.max(e1NM, e2NM, 1);

  for (let deg = 0; deg <= 360; deg += 5) {
    const rad = ((deg - grainAngleDeg) * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const c2 = c * c;
    const s2 = s * s;
    const c4 = c2 * c2;
    const s4 = s2 * s2;
    // Classic orthotropic off-axis compliance: 1/E(θ) = c^4/E1 + s^4/E2 + (1/G12 - 2*nu12/E1)*c^2*s^2
    const invE = c4 / Math.max(1, e1NM) + s4 / Math.max(1, e2NM) + Math.max(0.05 / Math.max(1, g12NM), 1 / Math.max(1, g12NM) - (2 * nu12) / Math.max(1, e1NM)) * c2 * s2;
    const eTheta = 1 / Math.max(1e-9, invE);
    if (eTheta > maxE) maxE = eTheta;
    samples.push({ angle: (deg * Math.PI) / 180, E: eTheta });
  }

  const pts = samples
    .map(p => {
      const r = (p.E / maxE) * maxR;
      const x = cx + r * Math.cos(p.angle);
      const y = cy - r * Math.sin(p.angle);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="bg-white border border-neutral-300 rounded-sm p-2.5 flex flex-col gap-1">
      <div className="flex items-center justify-between text-[11px] font-semibold text-neutral-900">
        <span>Directional Stiffness E(θ)</span>
        <span className="text-[10px] font-mono font-normal text-neutral-500">
          Grain {grainAngleDeg}°
        </span>
      </div>
      <svg viewBox={`0 0 ${viewW} ${viewH}`} className="w-full max-w-[264px] mx-auto block">
        {[0.33, 0.66, 1.0].map((rFrac, i) => (
          <circle
            key={i}
            cx={cx}
            cy={cy}
            r={maxR * rFrac}
            fill="none"
            stroke="#E5E7EB"
            strokeWidth="0.8"
          />
        ))}
        <line x1={cx - maxR - 8} y1={cy} x2={cx + maxR + 8} y2={cy} stroke="#CBD5E1" strokeWidth="0.9" />
        <line x1={cx} y1={cy - maxR - 8} x2={cx} y2={cy + maxR + 8} stroke="#CBD5E1" strokeWidth="0.9" />
        <line
          x1={cx - maxR * 0.72}
          y1={cy - maxR * 0.72}
          x2={cx + maxR * 0.72}
          y2={cy + maxR * 0.72}
          stroke="#E5E7EB"
          strokeWidth="0.8"
          strokeDasharray="3 2"
        />
        <line
          x1={cx - maxR * 0.72}
          y1={cy + maxR * 0.72}
          x2={cx + maxR * 0.72}
          y2={cy - maxR * 0.72}
          stroke="#E5E7EB"
          strokeWidth="0.8"
          strokeDasharray="3 2"
        />

        <polygon points={pts} fill="rgba(194, 89, 63, 0.16)" stroke="#C2593F" strokeWidth="1.8" />

        <text x={cx + maxR + 10} y={cy + 3} className="fill-neutral-700 text-[9px] font-mono">
          {family === 'woven' ? '0° Warp' : '0° Course'}
        </text>
        <text x={cx} y={cy - maxR - 11} textAnchor="middle" className="fill-neutral-700 text-[9px] font-mono">
          {family === 'woven' ? '90° Weft' : '90° Wale'}
        </text>
        <text x={cx + maxR * 0.76} y={cy - maxR * 0.76} className="fill-neutral-500 text-[8.5px] font-mono">
          45° Bias
        </text>
      </svg>
    </div>
  );
});

DirectionalStiffnessPolarChart.displayName = 'DirectionalStiffnessPolarChart';
