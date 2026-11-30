"""PKG-M00-06 (OPP-1 / DEC-W1-03A) Option C / Alternative B Isolated M00 TypeScript Bridge Verification Suite.

Tests:
1. Isolated bridge manifest (`package.json`) and lockfile v3 (`package-lock.json`) exact pin integrity,
   `@types/node` declaration-only placement, and zero nested duplicate `esbuild` copies.
2. Live `node tools/m00-ts-bridge/bridge-runner.mjs --probe-provenance` execution and strict cross-validation
   against `provenance.verify_ts_bridge_manifest_and_probe(..., strict=True)`.
3. Fail-closed negative isolation tests under `module.registerHooks` (even when `NODE_PATH` is explicitly
   pointed at root `node_modules/`):
   - Allowlisted bare specifiers (`@noble/ed25519`, `@noble/hashes/sha2.js`) resolve strictly inside
     `tools/m00-ts-bridge/node_modules/`.
   - Unallowlisted bare specifier present in root `node_modules/` (`react`) is rejected fail-closed.
   - Relative path escape into root `node_modules/` (`../../node_modules/react/index.js`) is rejected fail-closed.
   - Unallowlisted script (`scripts/test-runner.ts`) is rejected fail-closed.
4. Isolated execution of all three normative M00 TypeScript entry points through `bridge-runner.mjs`
   strictly into `tmp_path` / stdout (zero workspace mutations), proving bit-exact determinism across two runs.
5. Updated `discover_m00_source_inputs()`, `audit_ci_workflow_strict()`, `verify_m00_manifest.py`
   `node_modules` leak rejection, and `check_oracle_independence.py` compliance (zero `subprocess` in `provenance.py`).
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[3]
SCRIPTS_DIR = REPO_ROOT / "scripts"
BRIDGE_DIR = REPO_ROOT / "tools" / "m00-ts-bridge"
BRIDGE_RUNNER = BRIDGE_DIR / "bridge-runner.mjs"

if str(REPO_ROOT / "services" / "geometry-engine") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "services" / "geometry-engine"))
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from check_oracle_independence import audit_repository_oracle_independence  # noqa: E402
from patroner_geometry.provenance import (  # noqa: E402
    EXPECTED_TS_BRIDGE_DECLARATION_PINS,
    EXPECTED_TS_BRIDGE_NODE_VERSION,
    EXPECTED_TS_BRIDGE_RUNTIME_PINS,
    audit_ci_workflow_strict,
    discover_m00_source_inputs,
    verify_ts_bridge_manifest_and_probe,
)
from verify_m00_manifest import verify_manifest_file  # noqa: E402


def _node_exe() -> str:
    return shutil.which("node") or "node"


def _run_bridge(args: list[str], *, env_override: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
    env = dict(os.environ)
    env.pop("NODE_PATH", None)
    if env_override:
        env.update(env_override)
    return subprocess.run(
        [_node_exe(), str(BRIDGE_RUNNER), *args],
        cwd=str(REPO_ROOT),
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )


def test_pkg_m00_06_bridge_manifest_lockfile_and_live_provenance_probe() -> None:
    """Validates static bridge manifest/lockfile pins and live `--probe-provenance` containment."""
    static_res = verify_ts_bridge_manifest_and_probe(REPO_ROOT, runtime_probe=None, strict=True)
    assert static_res["verified"] is True
    assert static_res["expectedNodeVersion"] == EXPECTED_TS_BRIDGE_NODE_VERSION
    assert static_res["expectedRuntimePins"] == dict(sorted(EXPECTED_TS_BRIDGE_RUNTIME_PINS.items()))
    assert static_res["expectedDeclarationPins"] == dict(sorted(EXPECTED_TS_BRIDGE_DECLARATION_PINS.items()))

    proc = _run_bridge(["--probe-provenance"])
    assert proc.returncode == 0, f"--probe-provenance failed:\nSTDOUT:{proc.stdout}\nSTDERR:{proc.stderr}"
    probe = json.loads(proc.stdout)
    assert probe["allPassed"] is True
    assert probe["nodeVersion"] == f"v{EXPECTED_TS_BRIDGE_NODE_VERSION}"
    assert probe["runnerContainedInBridge"] is True
    assert probe["nodePathEnvIgnored"] is True
    assert probe["esbuildIntegrity"]["esbuildSingleCopyVerified"] is True
    assert probe["esbuildIntegrity"]["esbuildCopyCount"] == 1
    assert probe["esbuildIntegrity"]["tsxResolvedVersion"] == "0.28.2"
    assert probe["declarationPackages"]["@types/node"]["packageRole"] == "COMPILE_TIME_DECLARATION_ONLY"
    assert probe["declarationPackages"]["@types/node"]["runtimeImported"] is False

    combined = verify_ts_bridge_manifest_and_probe(REPO_ROOT, runtime_probe=probe, strict=True)
    assert combined["verified"] is True
    assert combined["runtimeProbeSupplied"] is True
    assert combined["runtimeProbeVerified"] is True

    # Negative check: tampered probe claiming root node_modules escape must fail closed
    tampered = json.loads(proc.stdout)
    tampered["runtimePackages"]["@noble/ed25519"]["resolvedPackageJson"] = "node_modules/@noble/ed25519/package.json"
    tampered["runtimePackages"]["@noble/ed25519"]["escapedToRoot"] = True
    with pytest.raises(RuntimeError, match="provenance verification failed"):
        verify_ts_bridge_manifest_and_probe(REPO_ROOT, runtime_probe=tampered, strict=True)


def test_pkg_m00_06_fail_closed_module_resolution_and_root_escape_rejection() -> None:
    """Proves `module.registerHooks` permits allowlisted bridge specs and blocks unallowlisted/root escapes."""
    poison_env = {"NODE_PATH": str(REPO_ROOT / "node_modules")}

    # 1. Allowlisted bare specifiers succeed strictly from tools/m00-ts-bridge/node_modules
    for spec in ("@noble/ed25519", "@noble/hashes/sha2.js"):
        ok_proc = _run_bridge(["--probe-specifier", spec], env_override=poison_env)
        assert ok_proc.returncode == 0, f"Allowlisted specifier '{spec}' failed:\n{ok_proc.stderr}"
        payload = json.loads(ok_proc.stdout)
        assert payload["resolved"] is True
        assert payload["exportKeysCount"] > 0

    # 2. Unallowlisted bare specifier (present in root node_modules) fails closed even with NODE_PATH set
    blocked_bare = _run_bridge(["--probe-specifier", "react"], env_override=poison_env)
    assert blocked_bare.returncode != 0
    assert "blocked unallowlisted bare import" in blocked_bare.stderr

    # 3. Direct relative path escape into root node_modules fails closed
    blocked_escape = _run_bridge(["--probe-specifier", "../../node_modules/react/index.js"], env_override=poison_env)
    assert blocked_escape.returncode != 0
    assert "blocked root node_modules resolution" in blocked_escape.stderr

    # 4. Unallowlisted entry script fails closed
    blocked_script = _run_bridge(["scripts/test-runner.ts"], env_override=poison_env)
    assert blocked_script.returncode != 0
    assert "refused unallowlisted entry script" in blocked_script.stderr


def test_pkg_m00_06_all_three_m00_ts_entry_points_execute_deterministically_via_bridge(tmp_path: Path) -> None:
    """Executes all 3 normative M00 TS entry points via bridge-runner.mjs into tmp_path/stdout (zero repo writes)."""
    poison_env = {"NODE_PATH": str(REPO_ROOT / "node_modules")}

    # Entry point 1: scripts/m00_capture_c0_legacy.ts (--out into tmp_path, 2 runs bit-exact)
    c0_run1 = tmp_path / "c0_run1.json"
    c0_run2 = tmp_path / "c0_run2.json"
    for out_path in (c0_run1, c0_run2):
        proc = _run_bridge(["scripts/m00_capture_c0_legacy.ts", "--out", str(out_path)], env_override=poison_env)
        assert proc.returncode == 0, f"m00_capture_c0_legacy.ts failed:\n{proc.stderr}"
    assert c0_run1.read_bytes() == c0_run2.read_bytes()
    assert len(c0_run1.read_bytes()) > 100

    # Entry point 2: scripts/m00_export_canonical_63_contours.ts (--out into tmp_path, 2 runs bit-exact)
    c63_run1 = tmp_path / "contours63_run1.json"
    c63_run2 = tmp_path / "contours63_run2.json"
    for out_path in (c63_run1, c63_run2):
        proc = _run_bridge(
            ["scripts/m00_export_canonical_63_contours.ts", "--out", str(out_path)],
            env_override=poison_env,
        )
        assert proc.returncode == 0, f"m00_export_canonical_63_contours.ts failed:\n{proc.stderr}"
    assert c63_run1.read_bytes() == c63_run2.read_bytes()
    contours_doc = json.loads(c63_run1.read_text(encoding="utf-8"))
    assert len(contours_doc.get("contours", [])) == 63

    # Entry point 3: scripts/m00_export_canonical_pieces.ts (exercises @noble/ed25519 + @noble/hashes/sha2.js)
    p_run1 = _run_bridge(["scripts/m00_export_canonical_pieces.ts"], env_override=poison_env)
    p_run2 = _run_bridge(["scripts/m00_export_canonical_pieces.ts"], env_override=poison_env)
    assert p_run1.returncode == 0, f"m00_export_canonical_pieces.ts failed:\n{p_run1.stderr}"
    assert p_run2.returncode == 0, f"m00_export_canonical_pieces.ts run 2 failed:\n{p_run2.stderr}"
    assert p_run1.stdout == p_run2.stdout
    pieces_doc = json.loads(p_run1.stdout)
    assert len(pieces_doc.get("sizeBundles", [])) >= 3


def test_pkg_m00_06_provenance_discovery_ci_workflow_manifest_and_oracle_independence(tmp_path: Path) -> None:
    """Verifies source-input discovery, CI workflow structural audit, manifest node_modules guard, and AST independence."""
    # 1. Source inputs discovery includes all 3 bridge files and excludes bridge node_modules
    disc = discover_m00_source_inputs(REPO_ROOT)
    paths = set(disc["paths"])
    assert "tools/m00-ts-bridge/package.json" in paths
    assert "tools/m00-ts-bridge/package-lock.json" in paths
    assert "tools/m00-ts-bridge/bridge-runner.mjs" in paths
    assert "services/geometry-engine/tests/test_pkg_m00_06_remediation.py" in paths
    assert not any("node_modules" in Path(p).parts for p in paths)

    # 2. Structural CI workflow audit passes on live workflow and rejects root npm ci / npx tsx regressions
    real_wf = REPO_ROOT / ".github" / "workflows" / "m00-verification.yml"
    wf_audit = audit_ci_workflow_strict(real_wf)
    assert wf_audit["verified"] is True, f"Workflow audit failed: {wf_audit}"
    assert wf_audit["checks"]["hasIsolatedTsBridgeInstall"] is True
    assert wf_audit["checks"]["hasBridgeRunnerContoursExport"] is True
    assert wf_audit["checks"]["noRootNpmCiOrNpxTsxInPythonM00Job"] is True

    regressed_wf = tmp_path / "regressed_root_npm_ci.yml"
    regressed_wf.write_text(
        real_wf.read_text(encoding="utf-8").replace("npm --prefix tools/m00-ts-bridge ci", "npm ci"),
        encoding="utf-8",
    )
    reg_audit = audit_ci_workflow_strict(regressed_wf)
    assert reg_audit["verified"] is False
    assert reg_audit["checks"]["hasIsolatedTsBridgeInstall"] is False
    assert reg_audit["checks"]["noRootNpmCiOrNpxTsxInPythonM00Job"] is False

    # 3. Manifest verifier rejects tools/m00-ts-bridge/node_modules leakage fail-closed
    fake_nm_file = tmp_path / "tools" / "m00-ts-bridge" / "node_modules" / "x.json"
    fake_nm_file.parent.mkdir(parents=True)
    raw = b"{}\n"
    fake_nm_file.write_bytes(raw)
    fake_manifest = tmp_path / "M00_ARTIFACT_HASH_VERIFICATION.json"
    fake_manifest.write_text(
        json.dumps(
            {
                "summary": {"totalFilesAudited": 1},
                "allAuditedFiles": [
                    {
                        "path": "tools/m00-ts-bridge/node_modules/x.json",
                        "sha256": hashlib.sha256(raw).hexdigest(),
                        "bytes": str(len(raw)),
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    man_res = verify_manifest_file(fake_manifest, tmp_path)
    assert man_res["passed"] is False
    assert "tools/m00-ts-bridge/node_modules/x.json" in man_res["nodeModulesLeaked"]

    # 4. Oracle-independence AST audit still passes with 0 violations (confirming no subprocess in provenance.py)
    ind_res = audit_repository_oracle_independence(REPO_ROOT)
    assert ind_res["allPassed"] is True, f"Oracle independence audit failed: {ind_res['violations']}"
    assert ind_res["violationsCount"] == 0
