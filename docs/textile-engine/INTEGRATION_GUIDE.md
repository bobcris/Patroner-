# Integration Guide — Patroner 3D Studio & Garment Simulation

## 1. Non-Breaking Integration Philosophy
The FSSE engine (`src/engine/textile/`) and Textile Laboratory UI (`src/features/simulation-3d/textile-lab/`) integrate directly into Patroner's existing **3D Studio** (`Simulation3DWorkspace.tsx`) without altering existing garment presets, 2D pattern drafting, or built-in fabric libraries.

## 2. Runtime Integration Points
1. **Dynamic Fabric Registry (`src/engine/fabric/simulation-fabric-library.ts`)**:
   - `registerDynamicSimulationFabric(preset)` registers any FSSE-calibrated `SimulationFabricPreset` in an isolated runtime map.
   - `getSimulationFabricById(fabricId)` checks dynamic FSSE presets before falling back to `EXTENDED_SIMULATION_FABRICS`.
2. **Scale 2 → Scale 3 Bridge (`src/engine/textile/garment-bridge.ts`)**:
   - `mapMaterialProfileToSimulationFabric(profile, { grainAngleDeg })` rotates orthotropic stiffnesses $(E_1, E_2, G_{12}, B_1, B_2)$ by the cutting grain angle $\theta_{\text{grain}}$, maps knitted course/wale axes to garment weft/warp axes, converts SI bending and shear moduli to Kawabata KES-F units (`kesBendingGfCm`, `kesShearGfCmDeg`), derives `CloFabricPhysicsSpec` and procedural PBR shader parameters (`plain`, `twill`, `satin`, `knit`), and preserves full calibration revision metadata.
3. **3D Studio Runtime Context (`src/features/simulation-3d/runtime/SimulationRuntimeContext.tsx`)**:
   - `textileLabOpen` & `toggleTextileLab()`: Controls visibility of the integrated Textile Laboratory drawer.
   - `applyTextileLabFabric(preset, pieceId?)`: Registers the calibrated FSSE fabric and applies it either to the entire active 3D garment (`setSelectedFabricId`) or to an individual pattern piece (`setPattern2DPieceMaterial`).
4. **3D Studio Entry Point (`SimulationTransportHud.tsx` & `Simulation3DWorkspace.tsx`)**:
   - Top HUD button `Textile Lab` (`data-testid="sim3d-open-textile-lab-btn"`) opens `TextileLaboratoryDrawer` directly inside the 3D Studio.

## 3. Programmatic Usage Example
```ts
import {
  getReferenceSampleById,
  buildCalibratedMaterialProfile,
  mapMaterialProfileToSimulationFabric
} from './src/engine/textile';

const sample = getReferenceSampleById('ref-woven-twill-cotton')!;
const profile = buildCalibratedMaterialProfile(sample.definition);
const garmentFabric = mapMaterialProfileToSimulationFabric(profile, { grainAngleDeg: 45 });
// Apply to Patroner 3D Studio via sim.applyTextileLabFabric(garmentFabric);
```
