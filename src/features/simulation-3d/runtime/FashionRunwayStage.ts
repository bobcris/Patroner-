/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { StageFloorFinishId } from '../ports/simulation-ports';

/**
 * Photorealistic Paris / Milan Haute Couture Fashion Week Runway Hall.
 *
 * Architectural composition:
 *  - Elevated honed Nero Marquina smoked-marble catwalk deck (top flush at y = 0.000)
 *    with brushed champagne-brass side trim and recessed warm-white architectural edge glow
 *  - Dark basalt gallery floor with flanking front-row walnut & charcoal leather seating benches
 *    and brushed brass stanchions positioned outside the 360° camera orbit
 *  - Grand Palais classical fluted travertine columns with warm grazing architectural uplights
 *  - Monumental velvet-draped backstage runway entrance portal with warm frosted backlit slit
 *  - Overhead matte-black box lighting truss carrying 6 composite multi-part cinema Fresnel
 *    spotlights (housing, yoke, barn doors, warm lens) and feathered atmospheric light cones
 *
 * Zero external network assets (100% procedural CanvasTexture PBR maps) and full GPU disposal.
 */
export class FashionRunwayStage {
  public readonly group: THREE.Group;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly runwayDeckMat: THREE.MeshPhysicalMaterial;
  private readonly beamMats: THREE.MeshBasicMaterial[] = [];
  private readonly uplightMats: THREE.MeshBasicMaterial[] = [];
  private readonly isSoftwareGl: boolean;
  private elapsedSec = 0;

  constructor(isSoftwareGl = false) {
    this.isSoftwareGl = isSoftwareGl;
    this.group = new THREE.Group();
    this.group.name = 'paris-fashion-runway-stage';

    const marbleMaps = this.createSmokedMarbleTextures();
    const stoneMaps = this.createFlutedLimestoneTextures();
    const floorMaps = this.createBasaltFloorTextures();
    const beamAlphaTex = this.createSoftConeTexture();
    const portalGlowTex = this.createPortalGlowTexture();
    const wallWashTex = this.createWallWashTexture();

    // Shared PBR materials
    const brassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#C9A86C',
        roughness: 0.24,
        metalness: 0.88,
        envMapIntensity: 1.25
      })
    );

    const darkMetalMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#191A1E',
        roughness: 0.42,
        metalness: 0.78,
        envMapIntensity: 0.85
      })
    );

    const limestoneMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#5B544C',
        map: stoneMaps.map,
        bumpMap: stoneMaps.bumpMap,
        bumpScale: 0.02,
        roughness: 0.9,
        metalness: 0.02,
        envMapIntensity: 0.22
      })
    );

    const darkArchWallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#141213',
        roughness: 0.95,
        metalness: 0.02,
        envMapIntensity: 0.12,
        side: THREE.BackSide
      })
    );

    const velvetMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#1B1618',
        roughness: 0.92,
        metalness: 0.0,
        sheen: 0.7,
        sheenColor: new THREE.Color('#47393E'),
        sheenRoughness: 0.75,
        envMapIntensity: 0.35
      })
    );

    const benchWoodMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#2B211B',
        roughness: 0.54,
        metalness: 0.06,
        envMapIntensity: 0.65
      })
    );

    const benchLeatherMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#1D1B1C',
        roughness: 0.48,
        metalness: 0.04,
        clearcoat: 0.18,
        clearcoatRoughness: 0.45,
        envMapIntensity: 0.65
      })
    );

    const warmStripMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#F7DFBE',
        transparent: true,
        opacity: 0.68
      })
    );

    // -------------------------------------------------------------------------
    // 1. ARCHITECTURAL HALL ENCLOSURE (Deep charcoal-limestone Grand Palais shell)
    // -------------------------------------------------------------------------
    const enclosureGeo = this.trackGeo(new THREE.CylinderGeometry(12.2, 12.2, 8.6, 48, 1, true));
    const enclosure = new THREE.Mesh(enclosureGeo, darkArchWallMat);
    enclosure.position.set(0, 3.8, -1.2);
    enclosure.name = 'runway-hall-enclosure';
    this.group.add(enclosure);

    // Dark matte acoustic coffered ceiling deck
    const ceilingMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#141314',
        roughness: 0.95,
        metalness: 0.05
      })
    );
    const ceilingGeo = this.trackGeo(new THREE.CircleGeometry(12.4, 48));
    const ceiling = new THREE.Mesh(ceilingGeo, ceilingMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, 6.2, -1.2);
    this.group.add(ceiling);

    // -------------------------------------------------------------------------
    // 2. HONED BASALT GALLERY FLOOR (y = -0.26m below raised catwalk)
    // -------------------------------------------------------------------------
    const floorY = -0.26;
    const galleryFloorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#272526',
        map: floorMaps.map,
        bumpMap: floorMaps.bumpMap,
        bumpScale: 0.008,
        roughness: 0.62,
        metalness: 0.08,
        envMapIntensity: 0.6
      })
    );
    const galleryFloorGeo = this.trackGeo(new THREE.PlaneGeometry(24, 24));
    const galleryFloor = new THREE.Mesh(galleryFloorGeo, galleryFloorMat);
    galleryFloor.rotation.x = -Math.PI / 2;
    galleryFloor.position.set(0, floorY, -1.2);
    galleryFloor.receiveShadow = !isSoftwareGl;
    galleryFloor.name = 'runway-gallery-floor';
    this.group.add(galleryFloor);

    // -------------------------------------------------------------------------
    // 3. ELEVATED SMOKED NERO MARQUINA MARBLE CATWALK (top flush at y = 0.000)
    // -------------------------------------------------------------------------
    const runwayWidth = 2.48;
    const runwayLength = 11.4;
    const runwayHeight = 0.26;
    const runwayCenterZ = -1.45;

    this.runwayDeckMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#D8D6DA',
        map: marbleMaps.map,
        roughnessMap: marbleMaps.roughnessMap,
        bumpMap: marbleMaps.bumpMap,
        bumpScale: 0.004,
        roughness: 0.36,
        metalness: 0.04,
        clearcoat: 0.26,
        clearcoatRoughness: 0.24,
        envMapIntensity: 0.3
      })
    );

    const runwaySideMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#141315',
        roughness: 0.62,
        metalness: 0.1,
        envMapIntensity: 0.25
      })
    );

    // Multi-material runway slab: smoked marble top (+Y index 2), honed slate sides
    const runwayDeckGeo = this.trackGeo(
      new THREE.BoxGeometry(runwayWidth, runwayHeight, runwayLength)
    );
    const runwayDeck = new THREE.Mesh(runwayDeckGeo, [
      runwaySideMat,
      runwaySideMat,
      this.runwayDeckMat,
      runwaySideMat,
      runwaySideMat,
      runwaySideMat
    ]);
    runwayDeck.position.set(0, -runwayHeight / 2, runwayCenterZ);
    runwayDeck.receiveShadow = !isSoftwareGl;
    runwayDeck.name = 'runway-marble-catwalk';
    this.group.add(runwayDeck);

    // Recessed architectural plinth kick-step under the catwalk
    const plinthStepGeo = this.trackGeo(
      new THREE.BoxGeometry(runwayWidth - 0.14, 0.09, runwayLength - 0.14)
    );
    const plinthStep = new THREE.Mesh(plinthStepGeo, darkMetalMat);
    plinthStep.position.set(0, floorY + 0.045, runwayCenterZ);
    this.group.add(plinthStep);

    // Brushed champagne-brass catwalk border rails & front end trim
    const railThickness = 0.032;
    const railHeight = 0.024;
    const sideRailGeo = this.trackGeo(
      new THREE.BoxGeometry(railThickness, railHeight, runwayLength + railThickness)
    );
    for (const side of [-1, 1] as const) {
      const rail = new THREE.Mesh(sideRailGeo, brassMat);
      rail.position.set(
        side * (runwayWidth / 2 + railThickness * 0.35),
        -railHeight / 2 + 0.001,
        runwayCenterZ
      );
      this.group.add(rail);

      // Subtle warm-white recessed linear architectural LED tucked under the brass lip
      const ledGeo = this.trackGeo(new THREE.BoxGeometry(0.012, 0.01, runwayLength - 0.18));
      const led = new THREE.Mesh(ledGeo, warmStripMat);
      led.position.set(side * (runwayWidth / 2 + 0.004), -0.042, runwayCenterZ);
      this.group.add(led);
    }

    const frontRailGeo = this.trackGeo(
      new THREE.BoxGeometry(runwayWidth + railThickness * 1.4, railHeight, railThickness)
    );
    const frontRail = new THREE.Mesh(frontRailGeo, brassMat);
    frontRail.position.set(
      0,
      -railHeight / 2 + 0.001,
      runwayCenterZ + runwayLength / 2 + railThickness * 0.3
    );
    this.group.add(frontRail);

    // Subtle inlaid brushed-brass T-mark at model posing spot (z = 0.0 / +0.75)
    const centerInlayGeo = this.trackGeo(new THREE.PlaneGeometry(0.016, runwayLength - 1.4));
    const centerInlayMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#B5945B',
        roughness: 0.34,
        metalness: 0.82,
        transparent: true,
        opacity: 0.45
      })
    );
    const centerInlay = new THREE.Mesh(centerInlayGeo, centerInlayMat);
    centerInlay.rotation.x = -Math.PI / 2;
    centerInlay.position.set(0, 0.0012, runwayCenterZ - 0.1);
    this.group.add(centerInlay);

    // Subtle warm Fresnel runway spotlight pool on the dark smoked marble around the model
    const spotPoolMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: wallWashTex,
        color: '#F5DFC2',
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      })
    );
    const spotPoolGeo = this.trackGeo(new THREE.CircleGeometry(1.38, 36));
    const spotPool = new THREE.Mesh(spotPoolGeo, spotPoolMat);
    spotPool.rotation.x = -Math.PI / 2;
    spotPool.position.set(0, 0.0016, 0.05);
    this.group.add(spotPool);

    // -------------------------------------------------------------------------
    // 4. BACKSTAGE COUTURE ENTRANCE PORTAL & VELVET DRAPERY (z = -6.55m)
    // -------------------------------------------------------------------------
    this.buildBackstagePortal(limestoneMat, brassMat, velvetMat, portalGlowTex);

    // -------------------------------------------------------------------------
    // 5. GRAND PALAIS FLUTED CLASSICAL COLONNADE (|x| = 4.65m)
    // -------------------------------------------------------------------------
    this.buildClassicalColonnade(limestoneMat, brassMat, wallWashTex, floorY);

    // -------------------------------------------------------------------------
    // 6. OVERHEAD MATTE-BLACK BOX LIGHTING TRUSS & 6 COMPOSITE FRESNEL LAMPS
    // -------------------------------------------------------------------------
    this.buildOverheadLightingTruss(darkMetalMat, brassMat, beamAlphaTex);

    // -------------------------------------------------------------------------
    // 7. FLANKING FRONT-ROW RUNWAY BENCH SEATING & BRASS STANCHIONS
    // -------------------------------------------------------------------------
    this.buildFrontRowSeating(benchWoodMat, benchLeatherMat, brassMat, velvetMat, floorY);
  }

  private buildBackstagePortal(
    limestoneMat: THREE.Material,
    brassMat: THREE.Material,
    velvetMat: THREE.Material,
    portalGlowTex: THREE.CanvasTexture
  ): void {
    const portalGroup = new THREE.Group();
    portalGroup.name = 'runway-backstage-portal';
    portalGroup.position.set(0, 0, -6.55);

    // Architectural stone wall wings flanking the runway head
    const wingGeo = this.trackGeo(new THREE.BoxGeometry(3.8, 5.4, 0.42));
    for (const side of [-1, 1] as const) {
      const wing = new THREE.Mesh(wingGeo, limestoneMat);
      wing.position.set(side * 3.35, 2.44, 0);
      portalGroup.add(wing);

      // Subtle vertical brass reveal lining the doorway edge
      const revealGeo = this.trackGeo(new THREE.BoxGeometry(0.055, 4.15, 0.46));
      const reveal = new THREE.Mesh(revealGeo, brassMat);
      reveal.position.set(side * 1.44, 1.82, 0.02);
      portalGroup.add(reveal);
    }

    // Monumental stone entablature lintel over the runway entrance
    const lintelGeo = this.trackGeo(new THREE.BoxGeometry(10.6, 1.28, 0.52));
    const lintel = new THREE.Mesh(lintelGeo, limestoneMat);
    lintel.position.set(0, 4.52, 0.04);
    portalGroup.add(lintel);

    const corniceGeo = this.trackGeo(new THREE.BoxGeometry(10.9, 0.11, 0.64));
    const cornice = new THREE.Mesh(corniceGeo, brassMat);
    cornice.position.set(0, 3.88, 0.06);
    portalGroup.add(cornice);

    // Warm frosted champagne backlit runway entrance slit framed by crisp architectural mullions
    const portalGlowMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: portalGlowTex,
        transparent: true,
        opacity: 0.34,
        depthWrite: false
      })
    );
    const portalGlowGeo = this.trackGeo(new THREE.PlaneGeometry(2.74, 3.88));
    const portalGlow = new THREE.Mesh(portalGlowGeo, portalGlowMat);
    portalGlow.position.set(0, 1.94, -0.35);
    portalGroup.add(portalGlow);

    // Subtle dark architectural transom & vertical doorway mullions inside the backlit portal
    const transomGeo = this.trackGeo(new THREE.BoxGeometry(2.78, 0.055, 0.08));
    const transom = new THREE.Mesh(transomGeo, brassMat);
    transom.position.set(0, 2.95, -0.26);
    portalGroup.add(transom);

    const mullionGeo = this.trackGeo(new THREE.BoxGeometry(0.04, 3.9, 0.08));
    for (const mx of [-0.66, 0.66] as const) {
      const mullion = new THREE.Mesh(mullionGeo, brassMat);
      mullion.position.set(mx, 1.92, -0.26);
      portalGroup.add(mullion);
    }

    // Sculpted pleated velvet backstage curtains framing the glowing slit
    const pleatGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 4.1, 12));
    for (const side of [-1, 1] as const) {
      for (let p = 0; p < 4; p++) {
        const pleat = new THREE.Mesh(pleatGeo, velvetMat);
        pleat.position.set(
          side * (0.95 + p * 0.15),
          1.84,
          -0.16 + (p % 2 === 0 ? 0.03 : -0.02)
        );
        portalGroup.add(pleat);
      }
    }

    this.group.add(portalGroup);
  }

  private buildClassicalColonnade(
    limestoneMat: THREE.Material,
    brassMat: THREE.Material,
    wallWashTex: THREE.CanvasTexture,
    floorY: number
  ): void {
    const colonnadeGroup = new THREE.Group();
    colonnadeGroup.name = 'runway-classical-colonnade';

    const plinthGeo = this.trackGeo(new THREE.BoxGeometry(0.68, 0.32, 0.68));
    const torusGeo = this.trackGeo(new THREE.TorusGeometry(0.25, 0.045, 10, 20));
    const shaftGeo = this.trackGeo(new THREE.CylinderGeometry(0.23, 0.255, 4.55, 20));
    const neckRingGeo = this.trackGeo(new THREE.TorusGeometry(0.24, 0.03, 8, 20));
    const capitalGeo = this.trackGeo(new THREE.BoxGeometry(0.66, 0.24, 0.66));
    const washGeo = this.trackGeo(new THREE.PlaneGeometry(1.1, 3.6));

    const zPositions = [-5.4, -3.2, -1.0, 1.2, 3.4];

    for (const side of [-1, 1] as const) {
      const colX = side * 4.7;
      for (let i = 0; i < zPositions.length; i++) {
        const z = zPositions[i];
        const col = new THREE.Group();
        col.position.set(colX, floorY, z);

        const plinth = new THREE.Mesh(plinthGeo, limestoneMat);
        plinth.position.y = 0.16;
        col.add(plinth);

        const baseTorus = new THREE.Mesh(torusGeo, brassMat);
        baseTorus.rotation.x = Math.PI / 2;
        baseTorus.position.y = 0.34;
        col.add(baseTorus);

        const shaft = new THREE.Mesh(shaftGeo, limestoneMat);
        shaft.position.y = 0.34 + 4.55 / 2;
        col.add(shaft);

        const neck = new THREE.Mesh(neckRingGeo, brassMat);
        neck.rotation.x = Math.PI / 2;
        neck.position.y = 4.88;
        col.add(neck);

        const capital = new THREE.Mesh(capitalGeo, limestoneMat);
        capital.position.y = 5.02;
        col.add(capital);

        // Warm upward architectural grazing light glow on each column face
        const washMat = this.trackMat(
          new THREE.MeshBasicMaterial({
            map: wallWashTex,
            color: '#F5D3A3',
            transparent: true,
            opacity: 0.22,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide
          })
        );
        this.uplightMats.push(washMat);
        const wash = new THREE.Mesh(washGeo, washMat);
        wash.position.set(-side * 0.28, 2.05, 0);
        wash.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
        col.add(wash);

        colonnadeGroup.add(col);
      }

      // Continuous overhead stone architrave beam tying all columns together
      const beamGeo = this.trackGeo(new THREE.BoxGeometry(0.76, 0.56, 10.6));
      const beam = new THREE.Mesh(beamGeo, limestoneMat);
      beam.position.set(colX, floorY + 5.42, -1.0);
      colonnadeGroup.add(beam);
    }

    this.group.add(colonnadeGroup);
  }

  private buildOverheadLightingTruss(
    darkMetalMat: THREE.Material,
    brassMat: THREE.Material,
    beamAlphaTex: THREE.CanvasTexture
  ): void {
    const trussGroup = new THREE.Group();
    trussGroup.name = 'runway-lighting-truss';
    const trussY = 4.05;

    // Dual matte-black longitudinal truss rails
    const chordGeo = this.trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 10.2, 8));
    const crossGeo = this.trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 3.1, 8));

    for (const side of [-1, 1] as const) {
      for (const dy of [-0.14, 0.14] as const) {
        const chord = new THREE.Mesh(chordGeo, darkMetalMat);
        chord.rotation.x = Math.PI / 2;
        chord.position.set(side * 1.55, trussY + dy, -1.4);
        trussGroup.add(chord);
      }
      // Vertical truss posts
      const postGeo = this.trackGeo(new THREE.CylinderGeometry(0.015, 0.015, 0.28, 6));
      for (let z = -6.0; z <= 3.0; z += 1.5) {
        const post = new THREE.Mesh(postGeo, darkMetalMat);
        post.position.set(side * 1.55, trussY, z);
        trussGroup.add(post);
      }
    }

    for (const z of [-4.6, -1.6, 1.4] as const) {
      const cross = new THREE.Mesh(crossGeo, darkMetalMat);
      cross.rotation.z = Math.PI / 2;
      cross.position.set(0, trussY + 0.14, z);
      trussGroup.add(cross);
    }

    // 6 Composite Multi-Part Cinema Fresnel Spotlights (3 per side)
    const housingGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.135, 0.34, 16));
    const yokeGeo = this.trackGeo(new THREE.BoxGeometry(0.03, 0.24, 0.04));
    const barnDoorGeo = this.trackGeo(new THREE.BoxGeometry(0.19, 0.012, 0.12));
    const lensGeo = this.trackGeo(new THREE.CircleGeometry(0.105, 16));
    const lensMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#FFF3DF'
      })
    );
    const coneGeo = this.trackGeo(new THREE.ConeGeometry(1.18, 4.1, 24, 1, true));
    coneGeo.translate(0, -2.05, 0);

    const lampConfigs: ReadonlyArray<{
      readonly pos: readonly [number, number, number];
      readonly target: readonly [number, number, number];
      readonly beamOpacity: number;
    }> = [
      { pos: [-1.55, trussY - 0.22, 1.45], target: [0, 0.95, 0.1], beamOpacity: 0.044 },
      { pos: [1.55, trussY - 0.22, 1.45], target: [0, 0.95, 0.1], beamOpacity: 0.044 },
      { pos: [-1.55, trussY - 0.22, -1.65], target: [0, 0.75, -0.4], beamOpacity: 0.036 },
      { pos: [1.55, trussY - 0.22, -1.65], target: [0, 0.75, -0.4], beamOpacity: 0.036 },
      { pos: [-1.55, trussY - 0.22, -4.45], target: [0, 0.65, -3.5], beamOpacity: 0.034 },
      { pos: [1.55, trussY - 0.22, -4.45], target: [0, 0.65, -3.5], beamOpacity: 0.034 }
    ];

    const targetVec = new THREE.Vector3();
    for (const cfg of lampConfigs) {
      const fixture = new THREE.Group();
      fixture.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);

      // U-yoke mount attached to truss
      const yoke = new THREE.Mesh(yokeGeo, brassMat);
      yoke.position.set(0, 0.14, 0);
      fixture.add(yoke);

      // Aimable lamp head oriented toward the runway target
      const head = new THREE.Group();
      targetVec.set(cfg.target[0], cfg.target[1], cfg.target[2]);
      head.position.set(0, 0, 0);
      fixture.add(head);
      fixture.updateMatrixWorld(true);
      head.lookAt(targetVec);

      const housing = new THREE.Mesh(housingGeo, darkMetalMat);
      housing.rotation.x = Math.PI / 2;
      head.add(housing);

      const lens = new THREE.Mesh(lensGeo, lensMat);
      lens.position.set(0, 0, 0.172);
      head.add(lens);

      // 4 angled barn-door flaps around the Fresnel lens
      const flapPositions: ReadonlyArray<readonly [number, number, number, number]> = [
        [0, 0.125, 0.22, -0.45],
        [0, -0.125, 0.22, 0.45],
        [0.125, 0, 0.22, 0.45],
        [-0.125, 0, 0.22, -0.45]
      ];
      for (let f = 0; f < flapPositions.length; f++) {
        const [fx, fy, fz, angle] = flapPositions[f];
        const flap = new THREE.Mesh(barnDoorGeo, darkMetalMat);
        flap.position.set(fx, fy, fz);
        if (f < 2) {
          flap.rotation.x = angle;
        } else {
          flap.rotation.z = Math.PI / 2;
          flap.rotation.y = angle;
        }
        head.add(flap);
      }

      // Soft volumetric atmospheric light haze cone
      const beamMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: '#FBE6C8',
          alphaMap: beamAlphaTex,
          transparent: true,
          opacity: cfg.beamOpacity,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide
        })
      );
      this.beamMats.push(beamMat);
      const cone = new THREE.Mesh(coneGeo, beamMat);
      cone.rotation.x = -Math.PI / 2;
      cone.position.set(0, 0, 0.18);
      head.add(cone);

      trussGroup.add(fixture);
    }

    this.group.add(trussGroup);
  }

  private buildFrontRowSeating(
    woodMat: THREE.Material,
    leatherMat: THREE.Material,
    brassMat: THREE.Material,
    velvetMat: THREE.Material,
    floorY: number
  ): void {
    const seatingGroup = new THREE.Group();
    seatingGroup.name = 'runway-front-row-seating';

    // Keep seating cleanly outside |x| >= 2.75m so 360° camera orbit around the model stays unobstructed
    const benchLength = 8.4;
    const cushionGeo = this.trackGeo(new THREE.BoxGeometry(0.46, 0.085, benchLength));
    const frameGeo = this.trackGeo(new THREE.BoxGeometry(0.5, 0.07, benchLength + 0.04));
    const legGeo = this.trackGeo(new THREE.BoxGeometry(0.04, 0.36, 0.04));
    const riserGeo = this.trackGeo(new THREE.BoxGeometry(0.88, 0.22, benchLength + 0.4));

    for (const side of [-1, 1] as const) {
      // Front-row VIP bench (x = ±2.95m)
      const row1 = new THREE.Group();
      row1.position.set(side * 2.95, floorY, -1.55);

      const frame1 = new THREE.Mesh(frameGeo, woodMat);
      frame1.position.y = 0.38;
      row1.add(frame1);

      const cushion1 = new THREE.Mesh(cushionGeo, leatherMat);
      cushion1.position.y = 0.455;
      row1.add(cushion1);

      for (let z = -3.8; z <= 3.8; z += 1.9) {
        for (const lx of [-0.18, 0.18] as const) {
          const leg = new THREE.Mesh(legGeo, brassMat);
          leg.position.set(lx, 0.18, z);
          row1.add(leg);
        }
      }
      seatingGroup.add(row1);

      // Second-row tiered riser & bench (x = ±3.82m)
      const row2 = new THREE.Group();
      row2.position.set(side * 3.82, floorY, -1.55);

      const riser = new THREE.Mesh(riserGeo, woodMat);
      riser.position.y = 0.11;
      row2.add(riser);

      const frame2 = new THREE.Mesh(frameGeo, woodMat);
      frame2.position.y = 0.6;
      row2.add(frame2);

      const cushion2 = new THREE.Mesh(cushionGeo, leatherMat);
      cushion2.position.y = 0.675;
      row2.add(cushion2);

      for (let z = -3.8; z <= 3.8; z += 1.9) {
        for (const lx of [-0.18, 0.18] as const) {
          const leg = new THREE.Mesh(legGeo, brassMat);
          leg.position.set(lx, 0.4, z);
          row2.add(leg);
        }
      }
      seatingGroup.add(row2);

      // Brushed brass gallery stanchions with draped velvet rope along the seating edge
      const postBaseGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.125, 0.032, 16));
      const postPoleGeo = this.trackGeo(new THREE.CylinderGeometry(0.017, 0.017, 0.78, 12));
      const postFinialGeo = this.trackGeo(new THREE.SphereGeometry(0.03, 12, 10));
      const stanchionZ = [-5.2, -3.3, -1.4, 0.5, 2.4];

      for (let idx = 0; idx < stanchionZ.length; idx++) {
        const z = stanchionZ[idx];
        const post = new THREE.Group();
        post.position.set(side * 2.42, floorY, z);

        const base = new THREE.Mesh(postBaseGeo, brassMat);
        base.position.y = 0.016;
        post.add(base);

        const pole = new THREE.Mesh(postPoleGeo, brassMat);
        pole.position.y = 0.405;
        post.add(pole);

        const finial = new THREE.Mesh(postFinialGeo, brassMat);
        finial.position.y = 0.81;
        post.add(finial);
        seatingGroup.add(post);

        // Catenary velvet rope connecting adjacent stanchions
        if (idx < stanchionZ.length - 1) {
          const zNext = stanchionZ[idx + 1];
          const curve = new THREE.QuadraticBezierCurve3(
            new THREE.Vector3(side * 2.42, floorY + 0.74, z),
            new THREE.Vector3(side * 2.42, floorY + 0.54, (z + zNext) * 0.5),
            new THREE.Vector3(side * 2.42, floorY + 0.74, zNext)
          );
          const ropeGeo = this.trackGeo(new THREE.TubeGeometry(curve, 14, 0.014, 8, false));
          const rope = new THREE.Mesh(ropeGeo, velvetMat);
          seatingGroup.add(rope);
        }
      }
    }

    this.group.add(seatingGroup);
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public setFloorFinish(finish: StageFloorFinishId): void {
    if (finish === 'mirror') {
      this.runwayDeckMat.roughness = 0.14;
      this.runwayDeckMat.clearcoat = 0.72;
      this.runwayDeckMat.clearcoatRoughness = 0.08;
      this.runwayDeckMat.envMapIntensity = 0.62;
    } else if (finish === 'matte') {
      this.runwayDeckMat.roughness = 0.78;
      this.runwayDeckMat.clearcoat = 0.04;
      this.runwayDeckMat.clearcoatRoughness = 0.52;
      this.runwayDeckMat.envMapIntensity = 0.14;
    } else {
      // Default 'satin' — rich dark honed smoked Nero Marquina marble
      this.runwayDeckMat.roughness = 0.36;
      this.runwayDeckMat.clearcoat = 0.26;
      this.runwayDeckMat.clearcoatRoughness = 0.24;
      this.runwayDeckMat.envMapIntensity = 0.3;
    }
    this.runwayDeckMat.needsUpdate = true;
  }

  public update(dt: number): void {
    if (!this.group.visible || this.isSoftwareGl) return;
    this.elapsedSec += Math.min(0.05, Math.max(0.001, dt));
    // Ultra-subtle live editorial spotlight warmth breath (barely perceptible 4% atmospheric drift)
    for (let i = 0; i < this.beamMats.length; i++) {
      const baseOp = i < 2 ? 0.044 : 0.035;
      this.beamMats[i].opacity = baseOp + Math.sin(this.elapsedSec * 0.45 + i * 1.1) * 0.003;
    }
    for (let i = 0; i < this.uplightMats.length; i++) {
      this.uplightMats[i].opacity = 0.21 + Math.sin(this.elapsedSec * 0.35 + i * 0.7) * 0.014;
    }
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  private trackTex<T extends THREE.Texture>(tex: T): T {
    this.textures.push(tex);
    return tex;
  }

  /**
   * High-resolution procedural Smoked Nero Marquina marble PBR maps (albedo + roughness + bump)
   * with architectural slab grout joints and subtle calcite/champagne mineral veining.
   */
  private createSmokedMarbleTextures(): {
    readonly map: THREE.CanvasTexture;
    readonly roughnessMap: THREE.CanvasTexture;
    readonly bumpMap: THREE.CanvasTexture;
  } {
    const w = 512;
    const h = 1024;
    const albedoC = document.createElement('canvas');
    albedoC.width = w;
    albedoC.height = h;
    const aCtx = albedoC.getContext('2d');

    const roughC = document.createElement('canvas');
    roughC.width = w;
    roughC.height = h;
    const rCtx = roughC.getContext('2d');

    const bumpC = document.createElement('canvas');
    bumpC.width = w;
    bumpC.height = h;
    const bCtx = bumpC.getContext('2d');

    if (aCtx && rCtx && bCtx) {
      // Base deep obsidian-charcoal Nero Marquina marble stone
      const baseGrad = aCtx.createLinearGradient(0, 0, w, h);
      baseGrad.addColorStop(0, '#121114');
      baseGrad.addColorStop(0.5, '#18171B');
      baseGrad.addColorStop(1, '#100F12');
      aCtx.fillStyle = baseGrad;
      aCtx.fillRect(0, 0, w, h);

      // Roughness base (~0.28 honed satin)
      rCtx.fillStyle = '#4B4B4B';
      rCtx.fillRect(0, 0, w, h);

      // Neutral bump base
      bCtx.fillStyle = '#808080';
      bCtx.fillRect(0, 0, w, h);

      // Deterministic PRNG for repeatable, crisp mineral clouding & veins
      let seed = 48151623;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };

      // Subtle cloudy graphite patches
      for (let i = 0; i < 65; i++) {
        const cx = rand() * w;
        const cy = rand() * h;
        const rad = 45 + rand() * 140;
        const g = aCtx.createRadialGradient(cx, cy, 2, cx, cy, rad);
        const shade = rand() > 0.5 ? 'rgba(54,51,58,0.16)' : 'rgba(14,13,16,0.22)';
        g.addColorStop(0, shade);
        g.addColorStop(1, 'rgba(28,27,30,0)');
        aCtx.fillStyle = g;
        aCtx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);

        const rg = rCtx.createRadialGradient(cx, cy, 2, cx, cy, rad);
        rg.addColorStop(0, rand() > 0.5 ? 'rgba(105,105,105,0.22)' : 'rgba(42,42,42,0.22)');
        rg.addColorStop(1, 'rgba(75,75,75,0)');
        rCtx.fillStyle = rg;
        rCtx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
      }

      // Authentic diagonal calcite & champagne-mineral hairline veins
      for (let v = 0; v < 26; v++) {
        let vx = rand() * w;
        let vy = rand() * h;
        const isWarmGold = v % 4 === 0;
        const mainWidth = 0.6 + rand() * 1.6;
        aCtx.beginPath();
        rCtx.beginPath();
        bCtx.beginPath();
        aCtx.moveTo(vx, vy);
        rCtx.moveTo(vx, vy);
        bCtx.moveTo(vx, vy);
        const steps = 18 + Math.floor(rand() * 20);
        const dirX = (rand() > 0.5 ? 1 : -1) * (10 + rand() * 16);
        const dirY = 12 + rand() * 22;
        for (let s = 0; s < steps; s++) {
          vx += dirX + (rand() - 0.5) * 26;
          vy += dirY + (rand() - 0.5) * 18;
          aCtx.lineTo(vx, vy);
          rCtx.lineTo(vx, vy);
          bCtx.lineTo(vx, vy);
        }
        aCtx.strokeStyle = isWarmGold
          ? `rgba(196, 172, 134, ${0.14 + rand() * 0.16})`
          : `rgba(218, 215, 224, ${0.12 + rand() * 0.18})`;
        aCtx.lineWidth = mainWidth;
        aCtx.stroke();

        rCtx.strokeStyle = 'rgba(148,148,148,0.45)';
        rCtx.lineWidth = mainWidth + 1.0;
        rCtx.stroke();

        bCtx.strokeStyle = 'rgba(95,95,95,0.45)';
        bCtx.lineWidth = mainWidth;
        bCtx.stroke();
      }

      // Large-format honed marble slab tile bevel seams (2 columns x 6 rows per repeat)
      const colStep = w / 2;
      const rowStep = h / 6;
      aCtx.strokeStyle = 'rgba(10, 10, 12, 0.72)';
      aCtx.lineWidth = 2;
      rCtx.strokeStyle = 'rgba(215, 215, 215, 0.85)';
      rCtx.lineWidth = 3;
      bCtx.strokeStyle = 'rgba(30, 30, 30, 0.9)';
      bCtx.lineWidth = 3;

      for (let x = 0; x <= w; x += colStep) {
        aCtx.beginPath();
        aCtx.moveTo(x, 0);
        aCtx.lineTo(x, h);
        aCtx.stroke();
        rCtx.beginPath();
        rCtx.moveTo(x, 0);
        rCtx.lineTo(x, h);
        rCtx.stroke();
        bCtx.beginPath();
        bCtx.moveTo(x, 0);
        bCtx.lineTo(x, h);
        bCtx.stroke();
      }
      for (let y = 0; y <= h; y += rowStep) {
        aCtx.beginPath();
        aCtx.moveTo(0, y);
        aCtx.lineTo(w, y);
        aCtx.stroke();
        rCtx.beginPath();
        rCtx.moveTo(0, y);
        rCtx.lineTo(w, y);
        rCtx.stroke();
        bCtx.beginPath();
        bCtx.moveTo(0, y);
        bCtx.lineTo(w, y);
        bCtx.stroke();
      }
    }

    const map = this.trackTex(new THREE.CanvasTexture(albedoC));
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(1, 2.2);
    map.anisotropy = 8;

    const roughnessMap = this.trackTex(new THREE.CanvasTexture(roughC));
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.repeat.set(1, 2.2);
    roughnessMap.anisotropy = 8;

    const bumpMap = this.trackTex(new THREE.CanvasTexture(bumpC));
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.repeat.set(1, 2.2);
    bumpMap.anisotropy = 8;

    return { map, roughnessMap, bumpMap };
  }

  /**
   * Carved Parisian travertine / fluted architectural limestone maps for columns & walls.
   */
  private createFlutedLimestoneTextures(): {
    readonly map: THREE.CanvasTexture;
    readonly bumpMap: THREE.CanvasTexture;
  } {
    const w = 256;
    const h = 512;
    const albedoC = document.createElement('canvas');
    albedoC.width = w;
    albedoC.height = h;
    const aCtx = albedoC.getContext('2d');

    const bumpC = document.createElement('canvas');
    bumpC.width = w;
    bumpC.height = h;
    const bCtx = bumpC.getContext('2d');

    if (aCtx && bCtx) {
      aCtx.fillStyle = '#6B635B';
      aCtx.fillRect(0, 0, w, h);
      bCtx.fillStyle = '#808080';
      bCtx.fillRect(0, 0, w, h);

      // Vertical classical fluting channels
      const flutes = 16;
      const fw = w / flutes;
      for (let i = 0; i < flutes; i++) {
        const x = i * fw;
        const grad = aCtx.createLinearGradient(x, 0, x + fw, 0);
        grad.addColorStop(0.0, '#787067');
        grad.addColorStop(0.18, '#534C45');
        grad.addColorStop(0.5, '#605850');
        grad.addColorStop(0.82, '#7B736A');
        grad.addColorStop(1.0, '#6C645C');
        aCtx.fillStyle = grad;
        aCtx.fillRect(x, 0, fw, h);

        const bGrad = bCtx.createLinearGradient(x, 0, x + fw, 0);
        bGrad.addColorStop(0.0, '#D4D4D4');
        bGrad.addColorStop(0.5, '#424242');
        bGrad.addColorStop(1.0, '#D4D4D4');
        bCtx.fillStyle = bGrad;
        bCtx.fillRect(x, 0, fw, h);
      }

      // Subtle horizontal travertine stone courses
      aCtx.strokeStyle = 'rgba(30, 26, 22, 0.32)';
      aCtx.lineWidth = 2;
      for (let y = 64; y < h; y += 128) {
        aCtx.beginPath();
        aCtx.moveTo(0, y);
        aCtx.lineTo(w, y);
        aCtx.stroke();
      }
    }

    const map = this.trackTex(new THREE.CanvasTexture(albedoC));
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 4;

    const bumpMap = this.trackTex(new THREE.CanvasTexture(bumpC));
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.anisotropy = 4;

    return { map, bumpMap };
  }

  /**
   * Dark architectural basalt gallery floor tiles flanking the raised catwalk.
   */
  private createBasaltFloorTextures(): {
    readonly map: THREE.CanvasTexture;
    readonly bumpMap: THREE.CanvasTexture;
  } {
    const size = 256;
    const albedoC = document.createElement('canvas');
    albedoC.width = size;
    albedoC.height = size;
    const aCtx = albedoC.getContext('2d');

    const bumpC = document.createElement('canvas');
    bumpC.width = size;
    bumpC.height = size;
    const bCtx = bumpC.getContext('2d');

    if (aCtx && bCtx) {
      aCtx.fillStyle = '#201F21';
      aCtx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#808080';
      bCtx.fillRect(0, 0, size, size);

      // Subtle tonal variation per stone paver
      const step = size / 2;
      const shades = ['#242326', '#1E1D20', '#1F1E22', '#262528'];
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 2; c++) {
          aCtx.fillStyle = shades[r * 2 + c];
          aCtx.fillRect(c * step + 2, r * step + 2, step - 4, step - 4);
        }
      }

      aCtx.strokeStyle = '#121113';
      aCtx.lineWidth = 3;
      aCtx.strokeRect(1, 1, size - 2, size - 2);
      aCtx.beginPath();
      aCtx.moveTo(step, 0);
      aCtx.lineTo(step, size);
      aCtx.moveTo(0, step);
      aCtx.lineTo(size, step);
      aCtx.stroke();

      bCtx.strokeStyle = '#383838';
      bCtx.lineWidth = 4;
      bCtx.beginPath();
      bCtx.moveTo(step, 0);
      bCtx.lineTo(step, size);
      bCtx.moveTo(0, step);
      bCtx.lineTo(size, step);
      bCtx.stroke();
    }

    const map = this.trackTex(new THREE.CanvasTexture(albedoC));
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(12, 12);
    map.anisotropy = 4;

    const bumpMap = this.trackTex(new THREE.CanvasTexture(bumpC));
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.repeat.set(12, 12);
    bumpMap.anisotropy = 4;

    return { map, bumpMap };
  }

  private createSoftConeTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0.0, '#FFFFFF');
      grad.addColorStop(0.28, '#B8B8B8');
      grad.addColorStop(0.68, '#383838');
      grad.addColorStop(1.0, '#000000');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 64, 256);
    }
    return this.trackTex(new THREE.CanvasTexture(canvas));
  }

  private createPortalGlowTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0D0B0A';
      ctx.fillRect(0, 0, 256, 512);
      const rad = ctx.createRadialGradient(128, 220, 12, 128, 240, 220);
      rad.addColorStop(0.0, 'rgba(255, 240, 215, 0.95)');
      rad.addColorStop(0.42, 'rgba(224, 192, 148, 0.52)');
      rad.addColorStop(0.8, 'rgba(92, 74, 58, 0.14)');
      rad.addColorStop(1.0, 'rgba(20, 17, 16, 0.0)');
      ctx.fillStyle = rad;
      ctx.fillRect(0, 0, 256, 512);
    }
    const tex = this.trackTex(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createWallWashTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(64, 250, 8, 64, 210, 195);
      grad.addColorStop(0.0, 'rgba(255, 232, 196, 1.0)');
      grad.addColorStop(0.45, 'rgba(235, 198, 148, 0.36)');
      grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 256);
    }
    const tex = this.trackTex(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
}
