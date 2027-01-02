# Material Data Schema (`textile-schema.ts`)

## 1. Schema Version & Serialization
- Current version: `TEXTILE_SCHEMA_VERSION = "1.0.0"`.
- Deterministic canonical hashing: `computeDeterministicHash()` (two-lane 64-bit FNV-1a over key-sorted JSON).
- Serialization / deserialization: `serializeMaterialProfile()` and `deserializeMaterialProfile()`, strictly validating schema version, positive SI bounds, friction ordering ($\mu_k \le \mu_s$), and weave/knit topological validity before import.

## 2. Top-Level `MaterialProfileRecord`
```json
{
  "schemaVersion": "1.0.0",
  "id": "ref-woven-plain-cotton",
  "version": 1,
  "createdAtIso": "2027-01-02T00:00:00.000Z",
  "updatedAtIso": "2027-01-02T00:00:00.000Z",
  "defaultGrainAngleDeg": 0,
  "tags": ["reference", "woven", "plain"],
  "definition": { "...TextileDefinition..." },
  "constitutive": { "...HomogenizedConstitutiveParams..." },
  "calibration": { "...CalibrationMetadata..." }
}
```

## 3. Complete SI Unit Dictionary
| Block | Field | Unit | Physical Meaning |
| :--- | :--- | :--- | :--- |
| `FiberMaterialSpec` | `fiberModulusPa` | Pa ($\text{N/m}^2$) | Effective fiber axial Young's modulus $E_f$ |
| `FiberMaterialSpec` | `fiberDensityKgM3` | $\text{kg/m}^3$ | Bulk polymer/cellulose density $\rho_f$ |
| `FiberMaterialSpec` | `packingFraction` | dimensionless $(0.2, 0.96]$ | Fiber solid volume fraction $\phi$ |
| `FiberMaterialSpec` | `surfaceStaticFriction`, `surfaceKineticFriction` | dimensionless | Yarn-to-yarn Coulomb coefficients $\mu_s \ge \mu_k$ |
| `YarnDefinition` | `linearDensityTex` | tex ($10^{-6}\text{ kg/m}$) | Mass per 1,000 m of yarn |
| `YarnDefinition` | `radiusMajorM`, `radiusMinorM` | m | Elliptical/circular cross-section semi-axes $a \ge b$ |
| `YarnDefinition` | `twistTurnsPerM` | $\text{turns/m}$ | Physical Z/S yarn twist $T$ |
| `YarnDefinition` | `axialStiffnessN` | N | Effective axial rigidity $EA$ |
| `YarnDefinition` | `bendingStiffnessNm2` | $\text{N}\cdot\text{m}^2$ | Effective yarn bending rigidity $EI$ |
| `YarnDefinition` | `torsionStiffnessNm2` | $\text{N}\cdot\text{m}^2$ | Effective yarn torsional rigidity $GJ$ |
| `YarnDefinition` | `transverseModulusPa` | Pa | Transverse compaction modulus $E_{\text{trans}}$ |
| `WovenConstructionSpec` | `warpDensityPerM`, `weftDensityPerM` | $\text{yarns/m}$ | Ends/m and picks/m |
| `KnittedConstructionSpec` | `waleDensityPerM`, `courseDensityPerM` | $\text{loops/m}$ | Wales/m and courses/m |
| `HomogenizedConstitutiveParams` | `e1NM`, `e2NM`, `g12NM` | $\text{N/m}$ | Membrane Young's and shear moduli |
| `HomogenizedConstitutiveParams` | `b1Nm`, `b2Nm`, `b12Nm` | $\text{N}\cdot\text{m}$ | Bending rigidity per unit fabric width |
| `HomogenizedConstitutiveParams` | `arealDensityKgM2` | $\text{kg/m}^2$ | Fabric areal mass ($1\text{ kg/m}^2 = 1000\text{ g/m}^2$) |
| `HomogenizedConstitutiveParams` | `thicknessM` | m | Effective fabric caliper thickness |
| `HomogenizedConstitutiveParams` | `relaxationTimeS` | s | Generalized Maxwell time constant $\tau_1$ |
