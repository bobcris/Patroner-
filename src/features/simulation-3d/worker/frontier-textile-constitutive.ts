/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Frontier Microstructure-Informed Textile Continuum Physics Engine
 * =================================================================
 *
 * Scientific Classification (Explicit Provenance):
 *  - Yarn-frame invariants (I4, I5, sin(gamma) = I8 / sqrt(I4*I5)): Established finite-strain
 *    non-orthogonal woven continuum mechanics (Boisse et al.; Peng & Cao; Kawabata KES-F).
 *  - Decoupled C^2 Crimp-Interchange + Gent Trellis Shear-Locking Hyperelastic Potential:
 *    Novel synthesis combining Peirce-Boisse crimp transition, symmetric Maxwell-Betti biaxial
 *    crimp coupling, Pipkin-Steigmann relaxed tension-field compression, and C^2-continued
 *    Gent shear locking barrier — exact analytical 1st Piola-Kirchhoff stress with zero SVD.
 *  - Analytical Simo-Hughes Exponential Prony-Maxwell Membrane Viscoelasticity:
 *    Unconditionally stable internal stress variables producing cyclic KES-F hysteresis loops
 *    and stress relaxation with guaranteed non-negative thermodynamic dissipation.
 *  - Coupled Hygro-Thermo-Mechanical Capillary Wicking & Fiber Plasticization:
 *    Mass-conserving discrete mesh-Laplacian capillary moisture diffusion, forced-convection
 *    Sherwood evaporation, and fiber-specific bending plasticization / wet-cling friction.
 *  - C^2 Smooth Elastica Post-Buckling & Rate-Independent KES-F 2HB Bending Hysteresis:
 *    Eliminates C^0 buckle-threshold chatter and captures inter-yarn frictional fold retention.
 *
 * Pure zero-DOM, zero-Three.js TypeScript using flat TypedArrays for Web Worker performance.
 */

import type { EnhancedFabricProperty } from '../../../engine/fabric/fabric-types';
import type { LiveConstitutiveMaterialSI } from './physical-constitutive-bridge';
import { nedoSoftClip, type TriangleFemRestData } from './nedo-physics-kernels';

export type TextileArchitectureClass =
  | 'plain-weave'
  | 'twill-weave'
  | 'satin-weave'
  | 'weft-knit'
  | 'rib-knit'
  | 'nonwoven-leather';

/**
 * Homogenized yarn-level & fiber-level microstructure parameters (SI units)
 * derived from weave/knit topology, fiber chemistry, and KES-F fabric DNA.
 */
export interface TextileMicrostructureParams {
  readonly architecture: TextileArchitectureClass;
  /** Effective yarn warp tensile modulus after decrimping E_1 [N/m] */
  readonly eWarpNM: number;
  /** Effective yarn weft tensile modulus after decrimping E_2 [N/m] */
  readonly eWeftNM: number;
  /** Symmetric biaxial crimp-interchange / Poisson coupling modulus C_12 [N/m] */
  readonly c12NM: number;
  /** Initial small-angle trellis shear modulus G_12 [N/m] */
  readonly gShearNM: number;
  /** Warp yarn rest crimp strain amplitude c_1 (typically 0.015..0.09 for wovens, 0.08..0.22 for knits) */
  readonly crimpWarp: number;
  /** Weft yarn rest crimp strain amplitude c_2 */
  readonly crimpWeft: number;
  /** Initial low-strain crimp softness ratio rho_crimp in (0.18..0.95] at zero tension */
  readonly crimpSoftRatio: number;
  /** Yarn-locking strain threshold eps_lock beyond which yarn filaments stiffen nonlinearly */
  readonly yarnLockStrain: number;
  /** Nonlinear yarn-locking modulus multiplier beyond eps_lock */
  readonly yarnLockStiffMult: number;
  /** Trellis shear locking angle sin(gamma_lock) in [0.42..0.92] (denim ~0.54, chiffon ~0.82, knit ~0.90) */
  readonly sinShearLock: number;
  /** Gent trellis locking barrier weight eta_lock >= 0 (0 = pure quadratic, >0 = lateral yarn jamming) */
  readonly shearLockWeight: number;
  /** Tension-field compressive buckling modulus retention factor in [0.04..0.55] */
  readonly compBuckleFactor: number;
  /** Prony-Maxwell membrane viscoelastic weight beta_visco in [0.02..0.45] */
  readonly viscoBeta: number;
  /** Prony-Maxwell membrane viscoelastic relaxation time tau_visco [s] */
  readonly viscoTauSec: number;
  /** KES-F 2HB dimensionless frictional bending hysteresis ratio (M_hyst / (B * kappa_ref)) */
  readonly bendHysteresisRatio: number;
  /** Hydrophilic moisture plasticization factor alpha_B in [0.04..0.62]: wet bending softening B*(1 - alpha_B*w) */
  readonly moistureBendPlasticization: number;
  /** Moisture-induced wet skin cling friction boost alpha_mu in [0.05..0.85] */
  readonly moistureFrictionBoost: number;
  /** Capillary moisture wicking diffusivity D_wick [m^2/s] along yarn network */
  readonly capillaryDiffusivityM2S: number;
  /** Hygral expansion/contraction strain at saturation w=1 (positive = cotton/wool swelling, negative = slight wet shrink) */
  readonly hygralExpansionStrain: number;
}

/**
 * Derives homogenized yarn-frame microstructure parameters directly from Patroner's
 * fabric specification, weave structure, fiber composition, and SI constitutive material.
 */
export function deriveTextileMicrostructureParams(
  fabric: EnhancedFabricProperty,
  siMat: LiveConstitutiveMaterialSI,
  weaveStructureHint = ''
): TextileMicrostructureParams {
  const idLower = (fabric.id || '').toLowerCase();
  const compLower = (fabric.composition || '').toLowerCase();
  const weaveLower = `${weaveStructureHint} ${fabric.name || ''} ${idLower}`.toLowerCase();

  let architecture: TextileArchitectureClass = 'plain-weave';
  if (
    weaveLower.includes('leather') ||
    weaveLower.includes('suede') ||
    weaveLower.includes('neoprene') ||
    weaveLower.includes('vinyl')
  ) {
    architecture = 'nonwoven-leather';
  } else if (weaveLower.includes('rib') || idLower.includes('rib-knit')) {
    architecture = 'rib-knit';
  } else if (
    fabric.stretch !== 'none' &&
    fabric.stretch !== 'mechanical'
  ) {
    architecture = 'weft-knit';
  } else if (
    weaveLower.includes('twill') ||
    weaveLower.includes('denim') ||
    weaveLower.includes('gabardine') ||
    weaveLower.includes('herringbone')
  ) {
    architecture = 'twill-weave';
  } else if (
    weaveLower.includes('satin') ||
    weaveLower.includes('charmeuse') ||
    weaveLower.includes('silk')
  ) {
    architecture = 'satin-weave';
  }

  // Architecture-informed yarn crimp, trellis locking angle, and viscoelastic hysteresis
  let crimpWarp = 0.032;
  let crimpWeft = 0.045;
  let crimpSoftRatio = 0.52;
  let sinShearLock = 0.68; // ~43 deg
  let shearLockWeight = 0.85;
  let viscoBeta = 0.14;
  let viscoTauSec = 0.18;
  let bendHysteresisRatio = 0.22;

  switch (architecture) {
    case 'plain-weave':
      // High interlacing density -> pronounced crimp interchange, moderate locking (~36-42 deg)
      crimpWarp = 0.036;
      crimpWeft = 0.052;
      crimpSoftRatio = 0.48;
      sinShearLock = 0.64; // ~40 deg
      shearLockWeight = 1.05;
      viscoBeta = 0.16;
      viscoTauSec = 0.20;
      bendHysteresisRatio = 0.26;
      break;
    case 'twill-weave':
      // Tight heavy warp-faced twill (denim/gabardine) -> sharp lateral yarn jamming (~32-36 deg), strong hysteresis
      crimpWarp = 0.024;
      crimpWeft = 0.038;
      crimpSoftRatio = 0.58;
      sinShearLock = 0.56; // ~34 deg
      shearLockWeight = 1.35;
      viscoBeta = 0.22;
      viscoTauSec = 0.26;
      bendHysteresisRatio = 0.34;
      break;
    case 'satin-weave':
      // Long floats, low crossover friction -> wide trellis shear before lock (~52 deg), fluid low hysteresis
      crimpWarp = 0.018;
      crimpWeft = 0.025;
      crimpSoftRatio = 0.65;
      sinShearLock = 0.79; // ~52 deg
      shearLockWeight = 0.55;
      viscoBeta = 0.08;
      viscoTauSec = 0.11;
      bendHysteresisRatio = 0.10;
      break;
    case 'weft-knit':
      // Interlocking loops straighten massively before yarn tension locks; virtually no trellis jamming
      crimpWarp = 0.095;
      crimpWeft = 0.145;
      crimpSoftRatio = 0.38;
      sinShearLock = 0.88; // ~62 deg
      shearLockWeight = 0.28;
      viscoBeta = 0.15;
      viscoTauSec = 0.16;
      bendHysteresisRatio = 0.14;
      break;
    case 'rib-knit':
      // Deep corrugated rib courses unfold transversely with huge elastic recovery
      crimpWarp = 0.085;
      crimpWeft = 0.19;
      crimpSoftRatio = 0.32;
      sinShearLock = 0.90; // ~64 deg
      shearLockWeight = 0.22;
      viscoBeta = 0.12;
      viscoTauSec = 0.14;
      bendHysteresisRatio = 0.12;
      break;
    case 'nonwoven-leather':
      // Continuous isotropic/collagen fiber mat: minimal crimp, high shear resistance, strong viscoelastic damping
      crimpWarp = 0.012;
      crimpWeft = 0.012;
      crimpSoftRatio = 0.82;
      sinShearLock = 0.72;
      shearLockWeight = 0.65;
      viscoBeta = 0.28;
      viscoTauSec = 0.34;
      bendHysteresisRatio = 0.40;
      break;
  }

  // Fiber chemistry -> hygroscopic plasticization, capillary wicking, and hygral swelling
  const isSynthetic =
    compLower.includes('polyester') ||
    compLower.includes('nylon') ||
    compLower.includes('elastane') ||
    compLower.includes('spandex') ||
    compLower.includes('acrylic');
  const isLeather = architecture === 'nonwoven-leather';
  const isCellulose =
    compLower.includes('cotton') ||
    compLower.includes('linen') ||
    compLower.includes('viscose') ||
    compLower.includes('rayon') ||
    compLower.includes('tencel');
  const isWool = compLower.includes('wool') || compLower.includes('cashmere');
  const isSilk = compLower.includes('silk');

  const moistureBendPlasticization = isLeather
    ? 0.18
    : isCellulose
      ? 0.56
      : isWool
        ? 0.48
        : isSilk
          ? 0.36
          : isSynthetic
            ? 0.10
            : 0.32;

  const moistureFrictionBoost = isLeather
    ? 0.12
    : isCellulose || isSilk
      ? 0.68
      : isWool
        ? 0.45
        : isSynthetic
          ? 0.25
          : 0.42;

  // Capillary wicking diffusivity D_wick [m^2/s] (cotton wicks fastest; leather/nylon slow)
  const capillaryDiffusivityM2S = isLeather
    ? 1.5e-6
    : isCellulose
      ? 3.8e-5
      : isSilk
        ? 2.2e-5
        : isWool
          ? 1.4e-5
          : isSynthetic
            ? 1.8e-5
            : 2.0e-5;

  const hygralExpansionStrain = isWool
    ? 0.018
    : isCellulose
      ? 0.010
      : isSilk
        ? 0.006
        : 0.0015;

  const yarnLockStrain = Math.max(0.035, Math.min(0.45, siMat.maxStretchLimit - 1.0));
  const yarnLockStiffMult = architecture === 'weft-knit' || architecture === 'rib-knit' ? 2.4 : 4.2;

  return {
    architecture,
    eWarpNM: siMat.c11NM,
    eWeftNM: siMat.c22NM,
    c12NM: siMat.c12NM,
    gShearNM: siMat.c66NM,
    crimpWarp,
    crimpWeft,
    crimpSoftRatio,
    yarnLockStrain,
    yarnLockStiffMult,
    sinShearLock,
    shearLockWeight,
    compBuckleFactor: Math.max(0.08, Math.min(0.55, 0.20 + siMat.creaseMemory * 0.24)),
    viscoBeta,
    viscoTauSec,
    bendHysteresisRatio: Math.max(0.05, Math.min(0.55, bendHysteresisRatio * (0.65 + 0.7 * siMat.creaseMemory))),
    moistureBendPlasticization,
    moistureFrictionBoost,
    capillaryDiffusivityM2S,
    hygralExpansionStrain
  };
}

/**
 * Output record from exact single-triangle yarn-frame hyperelastic evaluation.
 */
export interface YarnFrameHyperelasticEval {
  /** Total areal strain energy density W [J/m^2] */
  energyDensityJM2: number;
  /** Exact First Piola-Kirchhoff stress column 0 (warp, dW/df0) [N/m] */
  pk0x: number;
  pk0y: number;
  pk0z: number;
  /** Exact First Piola-Kirchhoff stress column 1 (weft, dW/df1) [N/m] */
  pk1x: number;
  pk1y: number;
  pk1z: number;
  /** Elastic scalar stress components in yarn frame (for Prony viscoelastic tracking) */
  sigmaWarpNM: number;
  sigmaWeftNM: number;
  tauShearNM: number;
  /** Kinematic invariants */
  lambda1: number;
  lambda2: number;
  sinGamma: number;
}

/**
 * Evaluates the C^2 single-yarn decrimping + tension-field + yarn-locking 1D potential
 * psi(eps) and its exact derivative dpsi/deps for Green-like stretch strain eps = lambda - 1.
 *
 * Properties:
 *  - psi(0) = 0, psi'(0) = 0 (exact stress-free rest state).
 *  - C^2 smooth everywhere across compression (eps < 0), decrimping (0 <= eps <= c),
 *    taut yarn regime (c < eps <= eps_lock), and filament locking (eps > eps_lock).
 *  - Strictly convex (psi''(eps) > 0) for all eps > -0.95.
 */
export function evalCrimpYarnPotential1D(
  eps: number,
  modulusNM: number,
  crimpAmp: number,
  crimpSoftRatio: number,
  lockStrain: number,
  lockStiffMult: number,
  compBuckleFactor: number
): { readonly psi: number; readonly dpsi: number; readonly ddpsi: number } {
  if (eps < 0) {
    // Pipkin-Steigmann smooth relaxed tension-field compression branch:
    // Matches E_0 = modulusNM * crimpSoftRatio at eps = 0 and smoothly decays to compBuckleFactor * E_0
    // so compressed fabric wrinkles via bending rather than locking in-plane!
    const e0 = modulusNM * crimpSoftRatio;
    const eComp = e0 * compBuckleFactor;
    const epsScale = 0.025;
    const u = -eps / epsScale; // u > 0
    // Integral of (eComp + (e0 - eComp) / (1 + u)^2):
    // psi'(eps) = -eComp * (-eps) - (e0 - eComp) * epsScale * (1 - 1/(1 + u))
    //           = eComp * eps - (e0 - eComp) * epsScale * (u / (1 + u))
    const inv1pU = 1.0 / (1.0 + u);
    const diffE = e0 - eComp;
    const dpsi = eComp * eps - diffE * epsScale * (u * inv1pU);
    // Integral from 0 to eps:
    // 0.5*eComp*eps^2 + diffE * epsScale^2 * (u - ln(1 + u))
    const psi = 0.5 * eComp * eps * eps + diffE * epsScale * epsScale * (u - Math.log1p(u));
    const ddpsi = eComp + diffE * inv1pU * inv1pU;
    return { psi, dpsi, ddpsi };
  }

  // Tension branch (eps >= 0):
  // Exact closed-form integral of the C^2 crimp-transition tangent modulus:
  //   E_t(x) = E * [ rho + (1 - rho) * x^2 / (x^2 + c^2) ]
  // Integrating once gives stress dpsi/deps:
  //   sigma(eps) = E * [ eps - (1 - rho) * c * atan(eps / c) ]
  // Integrating twice gives exact strain energy psi(eps):
  //   psi(eps) = E * [ 0.5*eps^2 - (1 - rho) * (c*eps*atan(eps/c) - 0.5*c^2*ln(1 + (eps/c)^2)) ]
  // Check:
  //   At eps=0: psi=0, sigma=0, E_t(0) = E*rho (soft decrimping!).
  //   As eps >> c: E_t -> E (full straightened yarn stiffness!).
  const c = crimpAmp > 1e-4 ? crimpAmp : 1e-4;
  const oneMinusRho = 1.0 - crimpSoftRatio;
  const ratio = eps / c;
  const ratioSq = ratio * ratio;
  const atanR = Math.atan(ratio);
  const cSq = c * c;

  let psi =
    modulusNM *
    (0.5 * eps * eps - oneMinusRho * (c * eps * atanR - 0.5 * cSq * Math.log1p(ratioSq)));
  let dpsi = modulusNM * (eps - oneMinusRho * c * atanR);
  let ddpsi = modulusNM * (crimpSoftRatio + (oneMinusRho * ratioSq) / (1.0 + ratioSq));

  // C^2 nonlinear yarn filament locking beyond lockStrain (quartic energy / cubic stress)
  if (eps > lockStrain && lockStiffMult > 0) {
    const over = eps - lockStrain;
    const eLock = modulusNM * lockStiffMult;
    const invNorm = 1.0 / Math.max(0.04, lockStrain);
    const o2 = over * over;
    psi += (eLock * invNorm * o2 * over) / 3.0;
    dpsi += eLock * invNorm * o2;
    ddpsi += 2.0 * eLock * invNorm * over;
  }

  return { psi, dpsi, ddpsi };
}

/**
 * Evaluates the C^2 Gent Trellis Shear-Locking potential W_shear(s) where s = sin(gamma)
 * is the stretch-decoupled, SO(3)-invariant yarn crossover shear sine.
 *
 *   For |s| <= s_cap = 0.92 * s_lock:
 *     W(s) = 0.5 * G * [ (1 - eta_eff) * s^2 - eta_eff * s_lock^2 * ln(1 - s^2 / s_lock^2) ]
 *     Wait: to guarantee exact initial modulus W''(0) = G regardless of eta_lock:
 *     W(s) = 0.5 * G * [ s^2 / (1 + eta) - (eta / (1 + eta)) * s_lock^2 * ln(1 - s^2 / s_lock^2) ]
 *     Check: W''(0) = G * [ 1/(1+eta) + eta/(1+eta) ] = G  (EXACT Kawabata KES-F initial G_12!)
 *     As |s| -> s_lock: W''(s) rises smoothly to capture lateral yarn-on-yarn jamming!
 *   For |s| > s_cap:
 *     Exact C^2 quadratic Taylor continuation at s_cap so energy/stress are finite everywhere!
 */
export function evalGentTrellisShearPotential(
  sinGamma: number,
  gShearNM: number,
  sinShearLock: number,
  shearLockWeight: number
): { readonly psi: number; readonly dpsi: number; readonly ddpsi: number } {
  const sLock = Math.max(0.35, Math.min(0.96, sinShearLock));
  const eta = Math.max(0, shearLockWeight);
  const inv1pEta = 1.0 / (1.0 + eta);
  const linW = inv1pEta;
  const barW = eta * inv1pEta;
  const sLockSq = sLock * sLock;
  const sCap = 0.90 * sLock;
  const absS = sinGamma < 0 ? -sinGamma : sinGamma;

  if (absS <= sCap) {
    const s2 = sinGamma * sinGamma;
    const u = s2 / sLockSq;
    const oneMinusU = 1.0 - u;
    const inv1mU = 1.0 / oneMinusU;
    const psi = 0.5 * gShearNM * (linW * s2 - barW * sLockSq * Math.log(oneMinusU));
    const dpsi = gShearNM * sinGamma * (linW + barW * inv1mU);
    const ddpsi = gShearNM * (linW + barW * (1.0 + u) * inv1mU * inv1mU);
    return { psi, dpsi, ddpsi };
  }

  // Exact C^2 quadratic continuation above sCap (guarantees zero NaN/Inf at extreme folding)
  const sgn = sinGamma >= 0 ? 1.0 : -1.0;
  const s2c = sCap * sCap;
  const uc = s2c / sLockSq;
  const oneMinusUc = 1.0 - uc;
  const inv1mUc = 1.0 / oneMinusUc;
  const psiC = 0.5 * gShearNM * (linW * s2c - barW * sLockSq * Math.log(oneMinusUc));
  const dpsiC = gShearNM * sCap * (linW + barW * inv1mUc);
  const ddpsiC = gShearNM * (linW + barW * (1.0 + uc) * inv1mUc * inv1mUc);
  const ds = absS - sCap;
  const psi = psiC + dpsiC * ds + 0.5 * ddpsiC * ds * ds;
  const dpsi = sgn * (dpsiC + ddpsiC * ds);
  return { psi, dpsi, ddpsi: ddpsiC };
}

/**
 * Evaluates the complete SO(3)-objective Microstructure Yarn-Frame Hyperelastic Potential
 * and its EXACT analytical First Piola-Kirchhoff stress tensor P = [pk0, pk1] = dW/dF.
 *
 * Energy decomposition:
 *   W(F) = psi_warp(lambda1 - 1) + psi_weft(lambda2 - 1)
 *        + c12 * phi_crimp(lambda1 - 1) * phi_crimp(lambda2 - 1)
 *        + W_shear(sinGamma)
 *
 * where:
 *   lambda1 = ||f0||,  lambda2 = ||f1||,  sinGamma = (f0 · f1) / (lambda1 * lambda2).
 */
export function evaluateYarnFrameHyperelastic(
  f0x: number,
  f0y: number,
  f0z: number,
  f1x: number,
  f1y: number,
  f1z: number,
  mat: TextileMicrostructureParams,
  out: YarnFrameHyperelasticEval,
  hygralFactor = 0
): YarnFrameHyperelasticEval {
  const i4 = f0x * f0x + f0y * f0y + f0z * f0z;
  const i5 = f1x * f1x + f1y * f1y + f1z * f1z;
  const l1 = Math.sqrt(i4 > 1e-12 ? i4 : 1e-12);
  const l2 = Math.sqrt(i5 > 1e-12 ? i5 : 1e-12);
  const invL1 = 1.0 / l1;
  const invL2 = 1.0 / l2;

  // Hygral rest-length swelling/contraction shift: rest stretch = 1 + hygralFactor
  const restL = 1.0 + hygralFactor;
  const eps1 = l1 - restL;
  const eps2 = l2 - restL;

  const i8 = f0x * f1x + f0y * f1y + f0z * f1z;
  let sinG = i8 * invL1 * invL2;
  if (sinG > 0.995) sinG = 0.995;
  else if (sinG < -0.995) sinG = -0.995;

  // 1. Directional yarn decrimping + tension-field + filament locking
  const w1 = evalCrimpYarnPotential1D(
    eps1,
    mat.eWarpNM,
    mat.crimpWarp,
    mat.crimpSoftRatio,
    mat.yarnLockStrain,
    mat.yarnLockStiffMult,
    mat.compBuckleFactor
  );
  const w2 = evalCrimpYarnPotential1D(
    eps2,
    mat.eWeftNM,
    mat.crimpWeft,
    mat.crimpSoftRatio,
    mat.yarnLockStrain,
    mat.yarnLockStiffMult,
    mat.compBuckleFactor
  );

  // 2. Symmetric biaxial crimp-interchange / Poisson coupling:
  //    Smooth ramp phi(eps) = eps for eps >= 0, and compressed softening for eps < 0
  //    so tensile pull in warp induces exact physical transverse contraction in weft!
  const cComp = Math.sqrt(Math.max(0.08, mat.compBuckleFactor));
  const phi1 = eps1 >= 0 ? eps1 : eps1 * cComp;
  const dphi1 = eps1 >= 0 ? 1.0 : cComp;
  const phi2 = eps2 >= 0 ? eps2 : eps2 * cComp;
  const dphi2 = eps2 >= 0 ? 1.0 : cComp;

  const wCrimp = mat.c12NM * phi1 * phi2;
  const dW_dl1 = w1.dpsi + mat.c12NM * dphi1 * phi2;
  const dW_dl2 = w2.dpsi + mat.c12NM * phi1 * dphi2;

  // 3. Stretch-decoupled Gent trellis shear-locking potential
  const wS = evalGentTrellisShearPotential(
    sinG,
    mat.gShearNM,
    mat.sinShearLock,
    mat.shearLockWeight
  );
  const dW_ds = wS.dpsi;

  // 4. Exact analytical First Piola-Kirchhoff stress P = [dW/df0, dW/df1]:
  //    dl1/df0 = f0 / l1,    dl2/df1 = f1 / l2
  //    ds/df0  = f1 / (l1*l2) - (s / l1^2) * f0
  //    ds/df1  = f0 / (l1*l2) - (s / l2^2) * f1
  const invL1L2 = invL1 * invL2;
  const coef00 = dW_dl1 * invL1 - dW_ds * sinG * invL1 * invL1;
  const coef01 = dW_ds * invL1L2;
  const coef11 = dW_dl2 * invL2 - dW_ds * sinG * invL2 * invL2;

  out.energyDensityJM2 = Math.max(0, w1.psi + w2.psi + wCrimp + wS.psi);
  out.pk0x = coef00 * f0x + coef01 * f1x;
  out.pk0y = coef00 * f0y + coef01 * f1y;
  out.pk0z = coef00 * f0z + coef01 * f1z;
  out.pk1x = coef01 * f0x + coef11 * f1x;
  out.pk1y = coef01 * f0y + coef11 * f1y;
  out.pk1z = coef01 * f0z + coef11 * f1z;
  out.sigmaWarpNM = dW_dl1;
  out.sigmaWeftNM = dW_dl2;
  out.tauShearNM = dW_ds;
  out.lambda1 = l1;
  out.lambda2 = l2;
  out.sinGamma = sinG;
  return out;
}

/**
 * Per-triangle Prony-Maxwell viscoelastic internal state buffers (zero-alloc SoA).
 * Stores:
 *  - q0, q1, qS: non-equilibrium viscoelastic internal stress variables [N/m]
 *  - prevS0, prevS1, prevSS: previous-step elastic yarn-frame stresses [N/m]
 */
export interface MembraneViscoelasticState {
  readonly triCount: number;
  readonly q0: Float32Array;
  readonly q1: Float32Array;
  readonly qS: Float32Array;
  readonly prevS0: Float32Array;
  readonly prevS1: Float32Array;
  readonly prevSS: Float32Array;
}

export function createMembraneViscoelasticState(triCount: number): MembraneViscoelasticState {
  return {
    triCount,
    q0: new Float32Array(triCount),
    q1: new Float32Array(triCount),
    qS: new Float32Array(triCount),
    prevS0: new Float32Array(triCount),
    prevS1: new Float32Array(triCount),
    prevSS: new Float32Array(triCount)
  };
}

// Module-level scratch record to keep the inner hot loop 100% allocation-free
const _yarnEval: YarnFrameHyperelasticEval = {
  energyDensityJM2: 0,
  pk0x: 0,
  pk0y: 0,
  pk0z: 0,
  pk1x: 0,
  pk1y: 0,
  pk1z: 0,
  sigmaWarpNM: 0,
  sigmaWeftNM: 0,
  tauShearNM: 0,
  lambda1: 1,
  lambda2: 1,
  sinGamma: 0
};

/**
 * Runs one SI-unit Gauss-Seidel XPBD-FEM projection pass of the Microstructure Yarn-Frame
 * Hyperelastic + Prony-Maxwell Viscoelastic Continuum across all cloth triangles.
 *
 * Features:
 *  - Exact crimp-interchange & Gent trellis shear locking per fabric slot.
 *  - Alternating forward/backward sweeps (symmetric Gauss-Seidel -> zero directional twist).
 *  - Unconditionally stable Simo-Hughes exponential Prony viscoelasticity (cyclic hysteresis).
 *  - Coupled per-triangle moisture hygral expansion when `vertexWetness` is supplied.
 */
export function solveMicrostructureYarnFemPass(
  positions: Float32Array,
  invMass: Float32Array,
  fem: TriangleFemRestData,
  invSubDtSq: number,
  subDt: number,
  slotMicroParams: readonly TextileMicrostructureParams[],
  relaxation = 0.62,
  vertexNormals?: Float32Array | null,
  triLambda?: Float32Array | null,
  viscoState?: MembraneViscoelasticState | null,
  vertexWetness?: Float32Array | null,
  ambientWetness = 0,
  reverseSweep = false,
  shrinkFactor = 1.0
): {
  readonly invertedCount: number;
  readonly totalEnergyJ: number;
  readonly totalViscoDissipationJ: number;
  readonly maxShearSin: number;
} {
  const nTri = fem.triCount;
  if (nTri === 0 || slotMicroParams.length === 0) {
    return { invertedCount: 0, totalEnergyJ: 0, totalViscoDissipationJ: 0, maxShearSin: 0 };
  }

  const triA = fem.triA;
  const triB = fem.triB;
  const triC = fem.triC;
  const dm00 = fem.dm00;
  const dm01 = fem.dm01;
  const dm10 = fem.dm10;
  const dm11 = fem.dm11;
  const areas = fem.restArea;
  const slots = fem.triSlot;
  const defaultMat = slotMicroParams[0];
  const hasNorms = vertexNormals !== undefined && vertexNormals !== null && vertexNormals.length >= 9;
  const hasLambda = triLambda !== undefined && triLambda !== null && triLambda.length >= nTri;
  const hasVisco = viscoState !== undefined && viscoState !== null && viscoState.triCount >= nTri;
  const hasWet = vertexWetness !== undefined && vertexWetness !== null && vertexWetness.length > 0;
  const maxVertexStep = 0.014;
  const safeShrink = Math.max(0.7, Math.min(1.3, shrinkFactor));
  const invShrink = 1 / safeShrink;
  const shrinkAreaScale = safeShrink * safeShrink;

  let invertedCount = 0;
  let totalEnergyJ = 0;
  let totalViscoDissipationJ = 0;
  let maxShearSin = 0;

  const tStart = reverseSweep ? nTri - 1 : 0;
  const tEnd = reverseSweep ? -1 : nTri;
  const tStep = reverseSweep ? -1 : 1;

  for (let t = tStart; t !== tEnd; t += tStep) {
    const i0 = triA[t];
    const i1 = triB[t];
    const i2 = triC[t];
    const w0 = invMass[i0];
    const w1 = invMass[i1];
    const w2 = invMass[i2];
    if (w0 <= 0 && w1 <= 0 && w2 <= 0) continue;

    const p0 = i0 * 3;
    const p1 = i1 * 3;
    const p2 = i2 * 3;

    const ax = positions[p1] - positions[p0];
    const ay = positions[p1 + 1] - positions[p0 + 1];
    const az = positions[p1 + 2] - positions[p0 + 2];
    const bx = positions[p2] - positions[p0];
    const by = positions[p2 + 1] - positions[p0 + 1];
    const bz = positions[p2 + 2] - positions[p0 + 2];

    const d00 = dm00[t] * invShrink;
    const d01 = dm01[t] * invShrink;
    const d10 = dm10[t] * invShrink;
    const d11 = dm11[t] * invShrink;
    const area = areas[t] * shrinkAreaScale;
    if (area < 1e-9) continue;

    // Deformation gradient F = [f0 (warp), f1 (weft)] (3x2)
    const f0x = ax * d00 + bx * d10;
    const f0y = ay * d00 + by * d10;
    const f0z = az * d00 + bz * d10;
    const f1x = ax * d01 + bx * d11;
    const f1y = ay * d01 + by * d11;
    const f1z = az * d01 + bz * d11;

    // Signed orientation & foldover diagnostic check
    const cx = f0y * f1z - f0z * f1y;
    const cy = f0z * f1x - f0x * f1z;
    const cz = f0x * f1y - f0y * f1x;
    const crossSq = cx * cx + cy * cy + cz * cz;
    if (crossSq < 1e-6) {
      invertedCount++;
    } else if (hasNorms && p2 + 2 < vertexNormals.length) {
      const avgNx = vertexNormals[p0] + vertexNormals[p1] + vertexNormals[p2];
      const avgNy = vertexNormals[p0 + 1] + vertexNormals[p1 + 1] + vertexNormals[p2 + 1];
      const avgNz = vertexNormals[p0 + 2] + vertexNormals[p1 + 2] + vertexNormals[p2 + 2];
      const triNx = ay * bz - az * by;
      const triNy = az * bx - ax * bz;
      const triNz = ax * by - ay * bx;
      if (triNx * avgNx + triNy * avgNy + triNz * avgNz < -1e-7) {
        invertedCount++;
      }
    }

    const slotIdx = slots[t];
    const mat =
      slotIdx > 0 && slotIdx < slotMicroParams.length ? slotMicroParams[slotIdx] : defaultMat;

    // Coupled per-triangle moisture hygral expansion
    let triWet = ambientWetness;
    if (hasWet && i2 < vertexWetness.length) {
      const localW = (vertexWetness[i0] + vertexWetness[i1] + vertexWetness[i2]) * (1 / 3);
      if (localW > triWet) triWet = localW;
    }
    const hygralShift = triWet > 1e-4 ? mat.hygralExpansionStrain * triWet : 0;

    evaluateYarnFrameHyperelastic(f0x, f0y, f0z, f1x, f1y, f1z, mat, _yarnEval, hygralShift);
    const absSinG = _yarnEval.sinGamma < 0 ? -_yarnEval.sinGamma : _yarnEval.sinGamma;
    if (absSinG > maxShearSin) maxShearSin = absSinG;

    let pk0x = _yarnEval.pk0x;
    let pk0y = _yarnEval.pk0y;
    let pk0z = _yarnEval.pk0z;
    let pk1x = _yarnEval.pk1x;
    let pk1y = _yarnEval.pk1y;
    let pk1z = _yarnEval.pk1z;

    // Exact analytical Simo-Hughes Prony-Maxwell viscoelastic internal stress update
    let viscoExtraTwoU = 0;
    const elasticTwoU = 2.0 * area * _yarnEval.energyDensityJM2;
    if (hasVisco && mat.viscoBeta > 1e-4 && subDt > 0) {
      const ratio = subDt / Math.max(0.015, mat.viscoTauSec);
      const decay = Math.exp(-ratio);
      const expFactor = ratio > 1e-4 ? (1.0 - decay) / ratio : 1.0 - 0.5 * ratio;
      const bScale = mat.viscoBeta * expFactor;

      // Bound raw stress inputs to the physical viscoelastic dashpot envelope so a single
      // pinched seam triangle in the exponential yarn-locking tail cannot inject a huge
      // self-exciting Maxwell stress spike (e.g. +48,000 N/m oscillation at idle!).
      const maxS0 = mat.eWarpNM * 1.25;
      const maxS1 = mat.eWeftNM * 1.25;
      const maxSS = mat.gShearNM * 2.0;
      const s0 =
        _yarnEval.sigmaWarpNM > maxS0
          ? maxS0
          : _yarnEval.sigmaWarpNM < -maxS0
            ? -maxS0
            : _yarnEval.sigmaWarpNM;
      const s1 =
        _yarnEval.sigmaWeftNM > maxS1
          ? maxS1
          : _yarnEval.sigmaWeftNM < -maxS1
            ? -maxS1
            : _yarnEval.sigmaWeftNM;
      const sS =
        _yarnEval.tauShearNM > maxSS
          ? maxSS
          : _yarnEval.tauShearNM < -maxSS
            ? -maxSS
            : _yarnEval.tauShearNM;

      const maxQ0 = mat.viscoBeta * mat.eWarpNM * 0.42;
      const maxQ1 = mat.viscoBeta * mat.eWeftNM * 0.42;
      const maxQS = mat.viscoBeta * mat.gShearNM * 0.65;

      let q0New = decay * viscoState.q0[t] + bScale * (s0 - viscoState.prevS0[t]);
      let q1New = decay * viscoState.q1[t] + bScale * (s1 - viscoState.prevS1[t]);
      let qSNew = decay * viscoState.qS[t] + bScale * (sS - viscoState.prevSS[t]);
      if (q0New > maxQ0) q0New = maxQ0;
      else if (q0New < -maxQ0) q0New = -maxQ0;
      if (q1New > maxQ1) q1New = maxQ1;
      else if (q1New < -maxQ1) q1New = -maxQ1;
      if (qSNew > maxQS) qSNew = maxQS;
      else if (qSNew < -maxQS) qSNew = -maxQS;

      viscoState.q0[t] = q0New;
      viscoState.q1[t] = q1New;
      viscoState.qS[t] = qSNew;
      viscoState.prevS0[t] = s0;
      viscoState.prevS1[t] = s1;
      viscoState.prevSS[t] = sS;

      // Map viscoelastic yarn-frame stresses (q0, q1, qS) into First Piola-Kirchhoff stress delta
      const invL1 = 1.0 / Math.max(1e-4, _yarnEval.lambda1);
      const invL2 = 1.0 / Math.max(1e-4, _yarnEval.lambda2);
      const invL1L2 = invL1 * invL2;
      const sinG = _yarnEval.sinGamma;

      const vC00 = q0New * invL1 - qSNew * sinG * invL1 * invL1;
      const vC01 = qSNew * invL1L2;
      const vC11 = q1New * invL2 - qSNew * sinG * invL2 * invL2;

      pk0x += vC00 * f0x + vC01 * f1x;
      pk0y += vC00 * f0y + vC01 * f1y;
      pk0z += vC00 * f0z + vC01 * f1z;
      pk1x += vC01 * f0x + vC11 * f1x;
      pk1y += vC01 * f0y + vC11 * f1y;
      pk1z += vC01 * f0z + vC11 * f1z;

      const qEnergy =
        (q0New * q0New) / Math.max(10, mat.eWarpNM * mat.viscoBeta) +
        (q1New * q1New) / Math.max(10, mat.eWeftNM * mat.viscoBeta) +
        (qSNew * qSNew) / Math.max(10, mat.gShearNM * mat.viscoBeta);
      const rawViscoTwoU = area * qEnergy;
      totalViscoDissipationJ += 0.5 * rawViscoTwoU * (1.0 - decay);
      // Cap viscoelastic energy augmentation so Maxwell dashpot stays strictly dissipative
      viscoExtraTwoU = Math.min(rawViscoTwoU, elasticTwoU * 0.45);
    }

    const twoU = elasticTwoU + viscoExtraTwoU;
    if (twoU <= 1e-12) continue;
    totalEnergyJ += area * _yarnEval.energyDensityJM2;

    // Exact nodal energy gradients g_k = dU/dx_k [N]
    const g1x = area * (pk0x * d00 + pk1x * d01);
    const g1y = area * (pk0y * d00 + pk1y * d01);
    const g1z = area * (pk0z * d00 + pk1z * d01);
    const g2x = area * (pk0x * d10 + pk1x * d11);
    const g2y = area * (pk0y * d10 + pk1y * d11);
    const g2z = area * (pk0z * d10 + pk1z * d11);
    const g0x = -(g1x + g2x);
    const g0y = -(g1y + g2y);
    const g0z = -(g1z + g2z);

    const weightedGradSq =
      w0 * (g0x * g0x + g0y * g0y + g0z * g0z) +
      w1 * (g1x * g1x + g1y * g1y + g1z * g1z) +
      w2 * (g2x * g2x + g2y * g2y + g2z * g2z);
    const denom = weightedGradSq + twoU * invSubDtSq;
    if (denom <= 1e-14) continue;

    let dLambdaScale = -(twoU * relaxation) / denom;
    if (hasLambda) {
      const sqrtTwoU = Math.sqrt(twoU);
      const prevL = triLambda[t];
      const dL = (-sqrtTwoU - invSubDtSq * prevL) / (weightedGradSq / twoU + invSubDtSq);
      triLambda[t] = prevL + dL * relaxation;
      dLambdaScale = (dL * relaxation) / sqrtTwoU;
    }

    if (w0 > 0) {
      const s0 = w0 * dLambdaScale;
      positions[p0] += nedoSoftClip(g0x * s0, maxVertexStep);
      positions[p0 + 1] += nedoSoftClip(g0y * s0, maxVertexStep);
      positions[p0 + 2] += nedoSoftClip(g0z * s0, maxVertexStep);
    }
    if (w1 > 0) {
      const s1 = w1 * dLambdaScale;
      positions[p1] += nedoSoftClip(g1x * s1, maxVertexStep);
      positions[p1 + 1] += nedoSoftClip(g1y * s1, maxVertexStep);
      positions[p1 + 2] += nedoSoftClip(g1z * s1, maxVertexStep);
    }
    if (w2 > 0) {
      const s2 = w2 * dLambdaScale;
      positions[p2] += nedoSoftClip(g2x * s2, maxVertexStep);
      positions[p2 + 1] += nedoSoftClip(g2y * s2, maxVertexStep);
      positions[p2 + 2] += nedoSoftClip(g2z * s2, maxVertexStep);
    }
  }

  return {
    invertedCount,
    totalEnergyJ,
    totalViscoDissipationJ,
    maxShearSin
  };
}

/**
 * Coupled Hygro-Thermo-Mechanical Capillary Wicking & Psychrometric Evaporation Step.
 *
 * Solves the discrete mesh-graph moisture transport PDE:
 *   dw_i/dt = sum_{j in N(i)} (D_wick / l_ij^2) * (w_j - w_i)  -  E_evap(w_i, wind, RH, T)
 *
 * Guaranteed physical invariants:
 *  - Strictly mass-conserving capillary diffusion when E_evap = 0 (exact skew-symmetric edge flux).
 *  - CFL-clamped explicit stability (flux multiplier <= 0.18 per edge -> strictly monotone [0, 1]).
 *  - Forced-convection Sherwood drying boost proportional to sqrt(airSpeedMps).
 */
export function stepHygroThermalMoistureField(
  vertexWetness: Float32Array,
  nVerts: number,
  edgeA: Int32Array,
  edgeB: Int32Array,
  edgeRestLen: Float32Array,
  nEdges: number,
  dtSec: number,
  capillaryDiffusivityM2S: number,
  ambientRainWetness: number,
  windSpeedMps: number,
  ambientTempC = 22,
  relativeHumidity01 = 0.48
): { readonly hasActiveWetness: boolean; readonly meanWetness: number } {
  if (nVerts <= 0 || dtSec <= 0) {
    return { hasActiveWetness: false, meanWetness: 0 };
  }

  // 1. Mass-conserving capillary wicking along structural yarn edges (only when localized wetness exists)
  if (nEdges > 0 && capillaryDiffusivityM2S > 1e-8) {
    const fluxGain = capillaryDiffusivityM2S * dtSec;
    for (let e = 0; e < nEdges; e++) {
      const a = edgeA[e];
      const b = edgeB[e];
      if (a >= nVerts || b >= nVerts) continue;
      const wa = vertexWetness[a];
      const wb = vertexWetness[b];
      const diff = wb - wa;
      if (diff > 1e-4 || diff < -1e-4) {
        const len = edgeRestLen[e] > 0.003 ? edgeRestLen[e] : 0.003;
        // CFL-safe diffusion coefficient alpha <= 0.18 prevents overshooting or oscillation
        let alpha = fluxGain / (len * len);
        if (alpha > 0.18) alpha = 0.18;
        const flux = alpha * diff;
        vertexWetness[a] = wa + flux;
        vertexWetness[b] = wb - flux;
      }
    }
  }

  // 2. Psychrometric forced-convection evaporation & rain absorption
  //    Evaporation increases with vapor pressure deficit (1 - RH), temperature (Clausius-Clapeyron proxy),
  //    and Sherwood forced-convection boundary-layer thinning (1 + 0.45 * sqrt(windSpeed)).
  const tempFactor = Math.max(0.25, Math.min(3.2, Math.pow(2.0, (ambientTempC - 20.0) / 14.0)));
  const vpd = Math.max(0.04, 1.0 - Math.max(0.05, Math.min(0.98, relativeHumidity01)));
  const convBoost = 1.0 + 0.45 * Math.sqrt(Math.max(0, windSpeedMps));
  const evapRatePerSec = 0.014 * tempFactor * vpd * convBoost;
  const rainRatePerSec = ambientRainWetness > 0.001 ? 0.35 * ambientRainWetness : 0;

  let anyWet = false;
  let wetSum = 0;
  for (let i = 0; i < nVerts; i++) {
    let w = vertexWetness[i];
    if (rainRatePerSec > 0 && w < ambientRainWetness) {
      w = Math.min(ambientRainWetness, w + rainRatePerSec * dtSec);
    } else if (w > 1e-4 && ambientRainWetness <= 0.001) {
      // Smooth drying: exponential tail below 0.15 models bound moisture inside fiber pores
      const boundSlowdown = w < 0.15 ? 0.35 + 0.65 * (w / 0.15) : 1.0;
      const dw = evapRatePerSec * boundSlowdown * dtSec;
      w = w > dw ? w - dw : 0;
    }
    if (w < 0) w = 0;
    else if (w > 1) w = 1;
    vertexWetness[i] = w;
    if (w > 1e-4) anyWet = true;
    wetSum += w;
  }

  return {
    hasActiveWetness: anyWet,
    meanWetness: wetSum / nVerts
  };
}
