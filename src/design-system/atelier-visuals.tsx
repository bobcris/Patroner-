/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import type { GarmentDatasetCategory } from '../features/dataset-atelier/domain/types';

// ============================================================================
// 1. Radial Arc Gauge — Architectural Circular Metric Visual
// ============================================================================

export interface RadialArcGaugeProps {
  readonly value: number;
  readonly max: number;
  readonly label: string;
  readonly sublabel?: string;
  readonly size?: number;
  readonly strokeWidth?: number;
  readonly tone?: 'ink' | 'ok' | 'warn' | 'err';
  readonly displayValue?: string;
}

export const RadialArcGauge: React.FC<RadialArcGaugeProps> = ({
  value,
  max,
  label,
  sublabel,
  size = 76,
  strokeWidth = 5,
  tone = 'ink',
  displayValue
}) => {
  const safeMax = Math.max(1, max);
  const ratio = Math.max(0, Math.min(1, value / safeMax));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - ratio);

  const strokeColor =
    tone === 'ok'
      ? 'var(--patroner-status-ok-ink)'
      : tone === 'warn'
        ? 'var(--patroner-status-warn-ink)'
        : tone === 'err'
          ? 'var(--patroner-status-err-ink)'
          : 'var(--patroner-ink)';

  return (
    <div className="flex flex-col items-center gap-1.5 text-center">
      <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
          aria-hidden="true"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--patroner-border)"
            strokeWidth={strokeWidth}
            opacity={0.55}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            strokeLinecap="butt"
            className="transition-[stroke-dashoffset] duration-300 ease-out"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
          <span className="font-mono tabular-nums text-sm font-semibold text-[var(--patroner-ink)]">
            {displayValue ?? value}
          </span>
          {sublabel && (
            <span className="font-mono tabular-nums text-[9px] text-[var(--patroner-ink-muted)] mt-0.5">
              {sublabel}
            </span>
          )}
        </div>
      </div>
      <span className="text-[11px] font-medium text-[var(--patroner-ink)] leading-tight">
        {label}
      </span>
    </div>
  );
};

// ============================================================================
// 2. Evidence Triad Ring — Compact Visual E1 / E2 / E3 Readiness Glyph
// ============================================================================

export interface EvidenceTriadRingProps {
  readonly e1: boolean;
  readonly e2: boolean;
  readonly e3: boolean;
  readonly e2Pending?: boolean;
  readonly size?: number;
}

export const EvidenceTriadRing: React.FC<EvidenceTriadRingProps> = ({
  e1,
  e2,
  e3,
  e2Pending = false,
  size = 28
}) => {
  const strokeWidth = 3;
  const r = (size - strokeWidth) / 2;
  const c = 2 * Math.PI * r;
  const segLen = c / 3 - 3.5;
  const gapLen = c - segLen;
  const doneCount = Number(e1) + Number(e2) + Number(e3);

  const e1Color = e1 ? 'var(--patroner-status-ok-ink)' : 'var(--patroner-border)';
  const e2Color = e2
    ? 'var(--patroner-status-ok-ink)'
    : e2Pending
      ? 'var(--patroner-status-warn-ink)'
      : 'var(--patroner-border)';
  const e3Color = e3 ? 'var(--patroner-status-ok-ink)' : 'var(--patroner-border)';

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      title={`E1 ${e1 ? 'Verified' : 'Missing'} · E2 ${e2 ? 'Locked' : e2Pending ? 'Open' : 'Pending'} · E3 ${e3 ? 'Approved' : 'None'}`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={e1Color}
          strokeWidth={strokeWidth}
          strokeDasharray={`${segLen} ${gapLen}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={e2Color}
          strokeWidth={strokeWidth}
          strokeDasharray={`${segLen} ${gapLen}`}
          transform={`rotate(30 ${size / 2} ${size / 2})`}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={e3Color}
          strokeWidth={strokeWidth}
          strokeDasharray={`${segLen} ${gapLen}`}
          transform={`rotate(150 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="absolute font-mono tabular-nums text-[9px] font-semibold text-[var(--patroner-ink)]">
        {doneCount}
      </span>
    </div>
  );
};

// ============================================================================
// 3. Bespoke Couture Architectural Flat-Sketch Silhouettes (All 7 Categories)
// ============================================================================

export interface GarmentSilhouetteArtProps {
  readonly category: GarmentDatasetCategory;
  readonly className?: string;
  readonly showGrid?: boolean;
}

function renderGarmentPaths(category: GarmentDatasetCategory): React.ReactNode {
  switch (category) {
    case 'dresses':
      return (
        <>
          {/* Sculpted Couture Sheath / A-Line Dress */}
          <path d="M46 18 Q60 27 74 18 L85 24 L80 42 L75 39 L74 58 L89 102 L31 102 L46 58 L45 39 L40 42 L35 24 Z" />
          <path d="M46 58 Q60 61 74 58" strokeDasharray="2 2" opacity="0.65" />
          <path d="M60 24 L60 102" strokeDasharray="3 3" opacity="0.35" />
          <path d="M51 30 L53 56 M69 30 L67 56" opacity="0.55" />
        </>
      );
    case 'skirts':
      return (
        <>
          {/* Tailored A-Line Couture Skirt */}
          <path d="M41 26 L79 26 L80 34 L40 34 Z" />
          <path d="M40 34 L28 98 L92 98 L80 34" />
          <path d="M51 34 L48 56 M69 34 L72 56" opacity="0.6" />
          <path d="M60 34 L60 98" strokeDasharray="3 3" opacity="0.35" />
        </>
      );
    case 'trousers':
      return (
        <>
          {/* High-Waisted Pleated Tailored Trousers */}
          <path d="M39 20 L81 20 L82 28 L38 28 Z" />
          <path d="M38 28 L34 102 L54 102 L60 56 L66 102 L86 102 L82 28" />
          <path d="M48 28 L46 48 M72 28 L74 48" opacity="0.6" />
          <path d="M60 28 L60 54" opacity="0.7" />
          <path d="M44 48 L44 98 M76 48 L76 98" strokeDasharray="2.5 2.5" opacity="0.35" />
        </>
      );
    case 'jackets':
      return (
        <>
          {/* Structured Peak-Lapel Blazer */}
          <path d="M46 18 L30 26 L20 68 L32 71 L38 44 L38 92 L82 92 L82 44 L88 71 L100 68 L90 26 L74 18 L60 44 Z" />
          <path d="M46 18 L52 38 L60 44 L68 38 L74 18" opacity="0.85" />
          <path d="M60 44 L60 92" />
          <path d="M42 66 L54 66 M66 66 L78 66" opacity="0.75" />
          <circle cx="57" cy="56" r="1.4" fill="currentColor" />
          <circle cx="57" cy="68" r="1.4" fill="currentColor" />
        </>
      );
    case 'coats':
      return (
        <>
          {/* Full-Length Double-Breasted Architectural Overcoat */}
          <path d="M45 14 L28 22 L18 72 L30 75 L37 42 L34 106 L86 106 L83 42 L90 75 L102 72 L92 22 L75 14 L60 36 Z" />
          <path d="M45 14 L50 34 L60 36 L70 34 L75 14" opacity="0.85" />
          <path d="M60 36 L60 106" />
          <path d="M36 58 L84 58" strokeDasharray="2 2" opacity="0.55" />
          <circle cx="54" cy="48" r="1.4" fill="currentColor" />
          <circle cx="66" cy="48" r="1.4" fill="currentColor" />
          <circle cx="54" cy="66" r="1.4" fill="currentColor" />
          <circle cx="66" cy="66" r="1.4" fill="currentColor" />
        </>
      );
    case 'shirts-blouses':
      return (
        <>
          {/* Crisp Tailored Collar Shirt */}
          <path d="M48 18 L31 26 L21 68 L32 71 L39 44 L39 94 Q60 99 81 94 L81 44 L88 71 L99 68 L89 26 L72 18 Q60 25 48 18 Z" />
          <path d="M48 18 L55 30 L60 25 L65 30 L72 18" />
          <path d="M60 25 L60 96" />
          <rect x="65" y="42" width="10" height="12" opacity="0.65" />
        </>
      );
    case 'knitwear-other':
      return (
        <>
          {/* Sculpted Fine-Gauge Crewneck Knit */}
          <path d="M46 20 Q60 29 74 20 L90 28 L100 72 L89 75 L82 46 L82 94 L38 94 L38 46 L31 75 L20 72 L30 28 Z" />
          <path d="M46 20 Q60 33 74 20" opacity="0.8" />
          <path d="M38 87 L82 87" strokeDasharray="2 2" opacity="0.6" />
          <path d="M35 32 L45 48 M85 32 L75 48" strokeDasharray="2 2" opacity="0.45" />
        </>
      );
  }
}

export const GarmentSilhouetteArt: React.FC<GarmentSilhouetteArtProps> = ({
  category,
  className = 'w-20 h-20',
  showGrid = true
}) => (
  <svg
    viewBox="0 0 120 120"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.45"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    {showGrid && (
      <g opacity="0.16" strokeWidth="0.75">
        <line x1="20" y1="0" x2="20" y2="120" />
        <line x1="60" y1="0" x2="60" y2="120" strokeDasharray="2 3" />
        <line x1="100" y1="0" x2="100" y2="120" />
        <line x1="0" y1="30" x2="120" y2="30" />
        <line x1="0" y1="60" x2="120" y2="60" strokeDasharray="2 3" />
        <line x1="0" y1="90" x2="120" y2="90" />
      </g>
    )}
    {renderGarmentPaths(category)}
  </svg>
);

// ============================================================================
// 4. Interactive Visual Pipeline Flow Strip (Low-Text Stage Visualizer)
// ============================================================================

export interface PipelineStageNode {
  readonly id: string;
  readonly code: string;
  readonly label: string;
  readonly count: number;
  readonly total: number;
  readonly onClick?: () => void;
}

export const PipelineFlowVisual: React.FC<{
  readonly stages: readonly PipelineStageNode[];
}> = ({ stages }) => (
  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
    {stages.map((stage, idx) => {
      const pct = stage.total > 0 ? Math.min(100, Math.round((stage.count / stage.total) * 100)) : 0;
      const Tag = stage.onClick ? 'button' : 'div';
      return (
        <Tag
          key={stage.id}
          type={stage.onClick ? 'button' : undefined}
          onClick={stage.onClick}
          className={`group relative p-3 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] text-start transition-colors ${
            stage.onClick
              ? 'hover:border-[var(--patroner-ink)] hover:bg-[var(--patroner-surface-muted)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]'
              : ''
          }`}
        >
          <div className="flex items-center justify-between gap-1 font-mono text-[10px] text-[var(--patroner-ink-muted)]">
            <span>{stage.code}</span>
            <span>{String(idx + 1).padStart(2, '0')}</span>
          </div>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[var(--patroner-ink)] mt-1.5 leading-none">
            {stage.count}
          </p>
          <p className="text-[11px] font-medium text-[var(--patroner-ink-muted)] mt-1 truncate">
            {stage.label}
          </p>
          {/* Visual Proportional Height / Fill Indicator */}
          <div className="mt-2.5 h-1.5 w-full bg-[var(--patroner-surface-muted)] border border-[var(--patroner-border)] rounded-xs overflow-hidden">
            <div
              className="h-full bg-[var(--patroner-ink)] transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
        </Tag>
      );
    })}
  </div>
);

// ============================================================================
// 5. Proportional Split Distribution Bar (Dev / Qual / Holdout / Unassigned)
// ============================================================================

export interface SplitDistributionBarProps {
  readonly development: number;
  readonly qualification: number;
  readonly holdout: number;
  readonly unassigned: number;
  readonly compact?: boolean;
}

export const SplitDistributionBar: React.FC<SplitDistributionBarProps> = ({
  development,
  qualification,
  holdout,
  unassigned,
  compact = false
}) => {
  const total = development + qualification + holdout + unassigned;
  const pct = (n: number) => (total > 0 ? (n / total) * 100 : 0);

  return (
    <div className="space-y-2">
      <div
        className={`${compact ? 'h-2' : 'h-3'} w-full rounded-xs border border-[var(--patroner-border)] bg-[var(--patroner-surface-muted)] overflow-hidden flex`}
        role="img"
        aria-label={`Splits: ${development} Dev, ${qualification} Qual, ${holdout} Holdout, ${unassigned} Unassigned`}
      >
        {total === 0 ? (
          <div className="w-full h-full opacity-35 bg-[repeating-linear-gradient(45deg,transparent,transparent_6px,var(--patroner-border)_6px,var(--patroner-border)_7px)]" />
        ) : (
          <>
            {development > 0 && (
              <div
                style={{ width: `${pct(development)}%` }}
                className="h-full bg-[var(--patroner-ink)]"
                title={`Development: ${development}`}
              />
            )}
            {qualification > 0 && (
              <div
                style={{ width: `${pct(qualification)}%` }}
                className="h-full bg-[var(--patroner-status-ok-ink)]"
                title={`Qualification: ${qualification}`}
              />
            )}
            {holdout > 0 && (
              <div
                style={{ width: `${pct(holdout)}%` }}
                className="h-full bg-[var(--patroner-status-warn-ink)]"
                title={`Holdout: ${holdout}`}
              />
            )}
            {unassigned > 0 && (
              <div
                style={{ width: `${pct(unassigned)}%` }}
                className="h-full bg-[var(--patroner-border)]"
                title={`Unassigned: ${unassigned}`}
              />
            )}
          </>
        )}
      </div>

      {!compact && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums text-[11px] text-[var(--patroner-ink-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[var(--patroner-ink)]" aria-hidden="true" />
            Dev {development}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-xs bg-[var(--patroner-status-ok-ink)]"
              aria-hidden="true"
            />
            Qual {qualification}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-xs bg-[var(--patroner-status-warn-ink)]"
              aria-hidden="true"
            />
            Holdout {holdout}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-xs bg-[var(--patroner-border)]"
              aria-hidden="true"
            />
            Unassigned {unassigned}
          </span>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 6. 7-Category Couture Silhouette Target Mosaic
// ============================================================================

export interface CategorySilhouetteItem {
  readonly category: GarmentDatasetCategory;
  readonly label: string;
  readonly current: number;
  readonly target: number;
}

export const CategorySilhouetteMosaic: React.FC<{
  readonly items: readonly CategorySilhouetteItem[];
  readonly onSelectCategory?: (category: GarmentDatasetCategory) => void;
}> = ({ items, onSelectCategory }) => (
  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
    {items.map(item => {
      const pct = Math.min(100, Math.round((item.current / Math.max(1, item.target)) * 100));
      const Tag = onSelectCategory ? 'button' : 'div';
      return (
        <Tag
          key={item.category}
          type={onSelectCategory ? 'button' : undefined}
          onClick={onSelectCategory ? () => onSelectCategory(item.category) : undefined}
          className={`p-3 rounded-sm border border-[var(--patroner-border)] bg-[var(--patroner-surface)] flex flex-col items-center gap-2 text-center transition-colors ${
            onSelectCategory
              ? 'hover:border-[var(--patroner-ink)] hover:bg-[var(--patroner-surface-muted)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--patroner-focus-ring)]'
              : ''
          }`}
        >
          <div className="w-16 h-16 rounded-xs bg-[var(--patroner-surface-muted)] border border-[var(--patroner-border)] flex items-center justify-center text-[var(--patroner-ink)]">
            <GarmentSilhouetteArt category={item.category} className="w-14 h-14" showGrid />
          </div>
          <div className="w-full space-y-1">
            <p className="text-[11px] font-medium text-[var(--patroner-ink)] truncate">
              {item.label}
            </p>
            <div className="flex items-center justify-between font-mono tabular-nums text-[10px] text-[var(--patroner-ink-muted)]">
              <span>
                {item.current}/{item.target}
              </span>
              <span>{pct}%</span>
            </div>
            <div className="h-1 w-full bg-[var(--patroner-surface-muted)] rounded-xs overflow-hidden">
              <div
                className="h-full bg-[var(--patroner-ink)] transition-all"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        </Tag>
      );
    })}
  </div>
);

// ============================================================================
// 7. Resilient Editorial Studio Visual Card (Zero-Broken-Image Policy)
// ============================================================================

export interface StudioVisualBannerProps {
  readonly imageSrc: string;
  readonly imageAlt: string;
  readonly title: string;
  readonly kicker?: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly compact?: boolean;
  readonly children?: React.ReactNode;
}

export const StudioVisualBanner: React.FC<StudioVisualBannerProps> = ({
  imageSrc,
  imageAlt,
  title,
  kicker,
  actionLabel,
  onAction,
  compact = false,
  children
}) => {
  const [failed, setFailed] = useState(false);

  return (
    <div
      className={`relative rounded-sm border border-[var(--patroner-border)] overflow-hidden bg-[var(--patroner-chrome-bg)] text-white ${
        compact ? 'min-h-[190px]' : 'min-h-[260px]'
      } flex items-end`}
    >
      {!failed ? (
        <img
          src={imageSrc}
          alt={imageAlt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="absolute inset-0 w-full h-full object-cover"
        />
      ) : (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,#3b3a36_0%,#18181b_70%)]"
        />
      )}

      {/* Measured contrast scrim >= 4.5:1 */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/48 to-black/18"
      />

      <div className="relative z-10 w-full p-5 sm:p-6 flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5 max-w-xl">
          {kicker && (
            <p className="font-mono text-[10px] tracking-wider uppercase text-white/75">
              {kicker}
            </p>
          )}
          <h2 className="font-serif text-2xl sm:text-3xl font-semibold tracking-tight text-white [text-wrap:balance]">
            {title}
          </h2>
          {children}
        </div>

        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="h-9 px-4 rounded-xs bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-100 transition-colors cursor-pointer shrink-0 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            {actionLabel}
          </button>
        )}
      </div>
    </div>
  );
};
