/* eslint-disable */
/* prettier-ignore */
// @ts-nocheck
window.__AI_WORKFLOW_DATA__ = {
  "schema_version": 2,
  "project_slug": "cabinet-configurator",
  "project_name": "Parametric Cabinet Configurator (truhlarske-prirezy.cz)",
  "plan_kind": "flat",
  "plan_state": "complete",
  "domain": "software",
  "est_budget_hours": 124,
  "prompt_for_telemetry": false,
  "generated_at": "2026-12-31T15:43:39Z",
  "summary": {
    "total_parts": 14,
    "passed_parts": 12,
    "awaiting_human_parts": 0,
    "total_est_human_hours": 124,
    "passed_est_human_hours": 106,
    "unplanned_reserved_hours": 0,
    "progress_pct": 85.48,
    "plan_state": "complete",
    "is_staged": false,
    "has_subplans": false,
    "totals": {
      "ai_credits": null,
      "tokens_in": null,
      "tokens_out": null,
      "tokens_total": null,
      "ai_minutes": null,
      "human_minutes": null
    },
    "warnings": []
  },
  "parts": {
    "part-01": {
      "schema_version": 2,
      "part_id": "part-01",
      "title": "Catalog Parser & React/Vite/Tailwind/Vitest App Scaffold",
      "tier": "Balanced",
      "effort": "Medium",
      "depends_on": [],
      "est_human_hours": 6,
      "status": "passed",
      "branch": "feat/cabinet-configurator",
      "handover_ids": [],
      "verified_cmd": "node scripts/parse-catalog.mjs && npm run typecheck && npm run lint && npm test && npm run build",
      "updated_at": "2026-12-29T14:23:18Z",
      "attempts": [
        {
          "attempt": 1,
          "outcome": "passed",
          "ai_credits": null,
          "tokens_in": null,
          "tokens_out": null,
          "tokens_total": null,
          "ai_minutes": null,
          "human_minutes": null,
          "note": "Catalog parser (528 materials, 70 hardware), Vite/React/TS/Tailwind/Vitest/ESLint scaffold, domain types, hardware profiles, and Czech verification UI",
          "timestamp": "2026-12-29T14:23:18Z"
        }
      ],
      "totals": {
        "ai_credits": null,
        "tokens_in": null,
        "tokens_out": null,
        "tokens_total": null,
        "ai_minutes": null,
        "human_minutes": null
      },
      "subplan": null,
      "qualified_id": "part-01"
    },
    "part-02": {
      "schema_version": 2,
      "part_id": "part-02",
      "title": "Core Geometry, Carcass/Back/Joinery Engine & Collision Validator",
      "tier": "Heavy",
      "effort": "Max",
      "depends_on": [
        "part-01"
      ],
      "est_human_hours": 14,
      "status": "passed",
      "branch": "feat/cabinet-configurator",
      "handover_ids": [
        "HO-P02-to-P03-engine-api"
      ],
      "verified_cmd": "npm run typecheck && npm run lint && npm test",
      "updated_at": "2026-12-29T15:33:45Z",
      "attempts": [
        {
          "attempt": 1,
          "outcome": "passed",
          "ai_credits": null,
          "tokens_in": null,
          "tokens_out": null,
          "tokens_total": null,
          "ai_minutes": null,
          "human_minutes": null,
          "note": "Implemented pure TypeScript carcass, CNC, 3D joinery, Czech collision validator, and multi-cabinet BOM engine with 23/23 Vitest tests passing.",
          "timestamp": "2026-12-29T15:33:45Z"
        }
      ],
      "totals": {
        "ai_credits": null,
        "tokens_in": null,
        "tokens_out": null,
        "tokens_total": null,
        "ai_minutes": null,
        "human_minutes": null
      },
      "subplan": null,
      "qualified_id": "part-02"
    },
    "part-03": {
      "schema_version": 2,
      "part_id": "part-03",
      "title": "Barebone Configurator UI, 2D Elevation, CNC SVG Viewer & Order/BOM View",
      "tier": "Balanced",
      "effort": "Medium",
      "depends_on": [
        "part-02"
      ],
      "est_human_hours": 12,
      "status": "passed",
      "branch": "feat/cabinet-configurator",
      "handover_ids": [],
      "verified_cmd": "npm run typecheck && npm run lint && npm test && npm run build && human bench/review verified",
      "updated_at": "2026-12-29T18:16:37Z",
      "attempts": [
        {
          "attempt": 1,
          "outcome": "needs_amendment",
          "ai_credits": null,
          "tokens_in": null,
          "tokens_out": null,
          "tokens_total": null,
          "ai_minutes": null,
          "human_minutes": null,
          "note": "Blocked on out-of-scope Part 01 App placeholder assertion in src/data/__tests__/catalog.test.ts",
          "timestamp": "2026-12-29T15:49:41Z"
        },
        {
          "attempt": 2,
          "outcome": "passed",
          "ai_credits": null,
          "tokens_in": null,
          "tokens_out": null,
          "tokens_total": null,
          "ai_minutes": null,
          "human_minutes": null,
          "note": "Implemented Fusion 360-style Czech configurator UI with 3D BSP orbit/2D technical drawing, zoomable CNC SVG viewer, material swatches, whole-board BOM, and persistence",
          "timestamp": "2026-12-29T17:06:29Z"
        },
        {
          "attempt": 3,
          "outcome": "passed",
          "ai_credits": null,
          "tokens_in": null,
          "tokens_out": null,
          "tokens_total": null,
          "ai_minutes": null,
          "human_minutes": null,
          "note": "Polished viewport sizing, inspector layout, boky-na-zem bottom constraint, auto edge rabbet sizing, header hardware settings, per-part joinery controls with 3D hardware visuals, and interactive multi-cabinet/multi-quantity set view with back-wall climbing and snapping",
          "timestamp": "2026-12-29T18:16:37Z"
        }
      ],
      "totals": {
        "ai_credits": null,
        "tokens_in": null,
        "tokens_out": null,
        "tokens_total": null,
        "ai_minutes": null,
        "human_minutes": null
      },
      "subplan": null,
      "qualified_id": "part-03"
    },
    "part-04": {
      "schema_version": 2,
      "part_id": "part-04",
      "title": "Pure Interior Layout Engine (Dividers, Shelves, System 32 & Shared-Divider Collisions)",
      "tier": "Heavy",
      "effort": "Max",
      "depends_on": [
        "part-03"
      ],
      "est_human_hours": 10,
      "status": "passed",
      "branch": "feat/cabinet-configurator",
      "handover_ids": [
        "HO-P04-to-P05-interior-api"
      ],
      "verified_cmd": "npm run typecheck && npm run lint && npm test",
      "updated_at": "2026-12-29T18:38:30Z",
      "attempts": [
        {
          "attempt": 1,
          "outcome": "passed",
          "ai_credits": null,
          "tokens_in": null,
          "tokens_out": null,
          "tokens_total": null,
          "ai_minutes": null,
          "human_minutes": null,
          "note": "Implemented pure interior layout engine, System 32 pin rows, shared-divider collision prevention, BOM shelf-pin aggregation, and 8 Vitest suites (37/37 total passing).",
          "timestamp": "2026-12-29T18:38:30Z"
        }
      ],
      "totals": {
        "ai_credits": null,
        "tokens_in": null,
        "tokens_out": null,
        "tokens_total": null,
        "ai_minutes": null,
        "human_minutes": null
      },
      "subplan": null,
      "qualified_id": "part-04"
    },
    "part-05": {
      "schema_version": 2,
      "part_id": "part-05",
      "title": "Interior Layout Editor UI, 3D/2D & CNC Visuals + Storage Migration",
      "tier": "Balanced",
      "effort": "Medium",
      "depends_on": [
        "part-04"
      ],
      "est_human_hours": 8,
      "status": "passed",
      "branch": "feat/cabinet-configurator",
      "handover_ids": [],
      "verified_cmd": "npm run typecheck && npm run lint && npm test && npm run build && human bench/review verified",
      "updated_at": "2026-12-29T22:20:43Z",
      "attempts": [
        {
          "attempt": 1,
          "outcome": "passed",
          "ai_credits": null,
          "tokens_in": null,
          "tokens_out": null,
          "tokens_total": null,
          "ai_minutes": null,
          "human_minutes": null,
          "note": "InteriorLayoutEditor UI, Skříňka/Vnitřní členění inspector tabs, shelf drilling presets (0/±1/±2/±3/full-zone), contextual inspector, 3D/2D/set hardware visuals, hardware modal shelf-pin settings, Stage 1 storage migration, browser visual review verified",
          "timestamp": "2026-12-29T22:20:43Z"
        }
      ],
      "totals": {
        "ai_credits": null,
        "tokens_in": null,
        "tokens_out": null,
        "tokens_total": null,
        "ai_minutes": null,
        "human_minutes": null
      },
      "subplan": null,
      "qualified_id": "part-05"
    },
    "part-06": {
      "schema_version": 2,
      "part_id": "part-06",
      "title": "Pure Fronts Engine (Doors with 4-Side Overlays/Hinges & StrongBox/StrongRoll Drawers)",
      "tier": "Heavy",
      "effort": "Max",
      "depends_on": [
        "part-05"
      ],
      "est_human_hours": 8,
      "status": "passed",
      "branch": "feat/cabinet-configurator",
      "handover_ids": [
        "HO-P06-to-P07-fronts-api"
      ],
      "verified_cmd": "npm run typecheck && npm run lint && npm test",
      "updated_at": "2026-12-29T22:36:08Z",
      "attempts": [
        {
          "attempt": 1,
          "outcome": "passed",
          "ai_credits": null,
          "tokens_in": null,
          "tokens_out": null,
          "tokens_total": null,
          "ai_minutes": null,
          "human_minutes": null,
          "note": "Implemented pure fronts engine (4-side doors/hinges and StrongBox/StrongRoll drawers), validator diagnostics, BOM aggregation, and Vitest suite.",
          "timestamp": "2026-12-29T22:36:08Z"
        }
      ],
      "totals": {
        "ai_credits": null,
        "tokens_in": null,
        "tokens_out": null,
        "tokens_total": null,
        "ai_minutes": null,
        "human_minutes": null
      },
      "subplan": null,
      "qualified_id": "part-06"
    },
    "part-07": {
      "schema_version": 2,
      "part_id": "part-07",
      "title": "Doors & Drawers UI, Front/Drawer Material Pickers, 3D/2D & CNC Visuals + Storage Migration",
      "tier": "Balanced",
      "effort": "Medium",
      "depends_on": [
        "part-06"
      ],
      "est_human_hours": 6,
      "status": "passed",
      "branch": "feat/cabinet-configurator",
      "handover_ids": [],
      "verified_cmd": "npm run typecheck && npm run lint && npm test && npm run build && human bench/review verified",
      "updated_at": "2026-12-30T11:59:38Z",
      "attempts": [
        {
          "attempt": 1,
          "outcome": "passed",
          "ai_credits": null,
          "tokens_in": null,
          "tokens_out": null,
          "tokens_total": null,
          "ai_minutes": null,
          "human_minutes": null,
          "note": "Doors and drawers UI, front/drawer material pickers, 3D/2D/CNC visuals, hardware settings, and Stage 2 storage migration verified.",
          "timestamp": "2026-12-30T11:59:38Z"
        }
      ],
      "totals": {
        "ai_credits": null,
        "tokens_in": null,
        "tokens_out": null,
        "tokens_total": null,
        "ai_minutes": null,
        "human_minutes": null
      },
      "subplan": null,
      "qualified_id": "part-07"
    },
    "part-08": {
      "schema_version": 2,
      "part_id": "part-08",
      "title": "Outer Carcass Per-Side Framing (vložené/naložené) & Mixed-Front Depth-Recess",
      "tier": "Heavy",
      "effort": "Max",
      "depends_on": [
        "part-07"
      ],
      "est_human_hours": 10,
      "status": "passed",
      "branch": "feat/cabinet-configurator",
      "handover_ids": [],
      "verified_cmd": "npm run typecheck && npm run lint && npm test && npm run build && human bench/review verified",
      "updated_at": "2026-12-30T17:04:30Z",
      "attempts": [
        {
          "attempt": 1,
          "outcome": "passed",
          "ai_credits": null,
          "tokens_in": null,
          "tokens_out": null,
          "tokens_total": null,
          "ai_minutes": null,
          "human_minutes": null,
          "note": "Implemented per-side outer carcass framing (vložené/naložené), mixed-front depth recess, 0.0 mm overlapping Z-seam joinery, PANEL_3D_COLLISION validation, StrongBox B-86 back height fix (70 mm), boky-na-zem Sokl přední/zadní CNC joinery + anti-kick top dowels into Dno, and synced configurator UX.",
          "timestamp": "2026-12-30T17:04:30Z"
        }
      ],
      "totals": {
        "ai_credits": null,
        "tokens_in": null,
        "tokens_out": null,
        "tokens_total": null,
        "ai_minutes": null,
        "human_minutes": null
      },
      "subplan": null,
      "qualified_id": "part-08"
    },
    "part-09": {
      "schema_version": 2,
      "part_id": "part-09",
      "title": "Manufacturer Material Textures & Surface Finishes Pipeline + 3D/2D & Picker Visualization",
      "tier": "Balanced",
      "effort": "Medium",
      "depends_on": [
        "part-08"
      ],
      "est_human_hours": 10,
      "status": "passed",
      "branch": "feat/cabinet-configurator",
      "handover_ids": [],
      "verified_cmd": "npm run fetch-textures && npm run typecheck && npm run lint && npm test && npm run build",
      "updated_at": "2026-12-30T20:30:19Z",
      "attempts": [
        {
          "attempt": 1,
          "outcome": "passed",
          "ai_credits": null,
          "tokens_in": null,
          "tokens_out": null,
          "tokens_total": null,
          "ai_minutes": null,
          "human_minutes": null,
          "note": "Offline Egger/Kronospan texture pipeline, 2-triangle affine 3D/2D/Set renderer, and MaterialPicker swatches implemented and verified",
          "timestamp": "2026-12-30T20:30:19Z"
        }
      ],
      "totals": {
        "ai_credits": null,
        "tokens_in": null,
        "tokens_out": null,
        "tokens_total": null,
        "ai_minutes": null,
        "human_minutes": null
      },
      "subplan": null,
      "qualified_id": "part-09"
    },
    "part-10": {
      "schema_version": 2,
      "part_id": "part-10",
      "title": "Order Entry Polish, Persistent \"Zadáno\" Checkboxes & Clean @media print Workshop Sheets",
      "tier": "Balanced",
      "effort": "Medium",
      "depends_on": [
        "part-11"
      ],
      "est_human_hours": 8,
      "status": "passed",
      "branch": "feat/cabinet-configurator",
      "handover_ids": [],
      "verified_cmd": "npm run typecheck && npm run lint && npm test && npm run build && human bench/review verified",
      "updated_at": "2026-12-31T12:44:48Z",
      "attempts": [
        {
          "attempt": 1,
          "outcome": "needs_amendment",
          "ai_credits": null,
          "tokens_in": null,
          "tokens_out": null,
          "tokens_total": null,
          "ai_minutes": null,
          "human_minutes": null,
          "note": "Visual check found carcass/front material coupling in App.tsx and missing per-panel material override support in upstream CabinetConfig/engine/inspector.",
          "timestamp": "2026-12-30T21:40:56Z"
        },
        {
          "attempt": 2,
          "outcome": "passed",
          "ai_credits": null,
          "tokens_in": null,
          "tokens_out": null,
          "tokens_total": null,
          "ai_minutes": null,
          "human_minutes": null,
          "note": "Verified Stage 4 Zadáno tracking, polished WorkshopPrintSheet per-panel override summary and Czech formatting, expanded integration tests for CNC auto-reset and print sheet material overrides, and passed Automated Fast Gate + Human/Bench verification.",
          "timestamp": "2026-12-31T12:44:48Z"
        }
      ],
      "totals": {
        "ai_credits": null,
        "tokens_in": null,
        "tokens_out": null,
        "tokens_total": null,
        "ai_minutes": null,
        "human_minutes": null
      },
      "subplan": null,
      "qualified_id": "part-10"
    },
    "part-11": {
      "schema_version": 2,
      "part_id": "part-11",
      "title": "Carcass/Front Material Decoupling & Per-Panel Material Overrides",
      "tier": "Heavy",
      "effort": "Max",
      "depends_on": [
        "part-09"
      ],
      "est_human_hours": 6,
      "status": "passed",
      "branch": "feat/cabinet-configurator",
      "handover_ids": [],
      "verified_cmd": "npm run typecheck && npm run lint && npm test && npm run build",
      "updated_at": "2026-12-30T21:57:30Z",
      "attempts": [
        {
          "attempt": 1,
          "outcome": "passed",
          "ai_credits": null,
          "tokens_in": null,
          "tokens_out": null,
          "tokens_total": null,
          "ai_minutes": null,
          "human_minutes": null,
          "note": "Decoupled carcass/front material selection and implemented per-panel material overrides across engine, storage, Vybraný dílec inspector, 2D/3D previews, and tests",
          "timestamp": "2026-12-30T21:57:30Z"
        }
      ],
      "totals": {
        "ai_credits": null,
        "tokens_in": null,
        "tokens_out": null,
        "tokens_total": null,
        "ai_minutes": null,
        "human_minutes": null
      },
      "subplan": null,
      "qualified_id": "part-11"
    },
    "part-12": {
      "schema_version": 2,
      "part_id": "part-12",
      "title": "Embedded truhlarske-prirezy.cz Auto-Upload & 1:1 Verification Bridge",
      "tier": "Heavy",
      "effort": "Max",
      "depends_on": [
        "part-14"
      ],
      "est_human_hours": 12,
      "status": "pending",
      "branch": "feat/cabinet-configurator",
      "handover_ids": [],
      "verified_cmd": null,
      "updated_at": "2026-12-31T14:20:00Z",
      "attempts": [
        {
          "attempt": 1,
          "outcome": "needs_amendment",
          "ai_credits": null,
          "tokens_in": null,
          "tokens_out": null,
          "tokens_total": null,
          "ai_minutes": null,
          "human_minutes": null,
          "note": "Automated Fast Gate passed (11 files, 81 tests); live portal bench test (#53778) discovered upstream src/engine/ CNC short-X rotation bug (portal rotates sirka < vyska to max x min) and portal pricing/labor model gaps.",
          "timestamp": "2026-12-31T14:14:52Z"
        }
      ],
      "totals": {
        "ai_credits": null,
        "tokens_in": null,
        "tokens_out": null,
        "tokens_total": null,
        "ai_minutes": null,
        "human_minutes": null
      },
      "subplan": null,
      "qualified_id": "part-12"
    },
    "part-13": {
      "schema_version": 2,
      "part_id": "part-13",
      "title": "Exact truhlarske-prirezy.cz CNC Machine Frame (sirka < vyska -> max x min)",
      "tier": "Heavy",
      "effort": "Max",
      "depends_on": [
        "part-10"
      ],
      "est_human_hours": 8,
      "status": "passed",
      "branch": "feat/cabinet-configurator",
      "handover_ids": [],
      "verified_cmd": "npm run typecheck && npm run lint && npm test && npm run build",
      "updated_at": "2026-12-31T15:43:30Z",
      "attempts": [
        {
          "attempt": 1,
          "outcome": "passed",
          "ai_credits": null,
          "tokens_in": null,
          "tokens_out": null,
          "tokens_total": null,
          "ai_minutes": null,
          "human_minutes": null,
          "note": "Empirically verified 90 deg CCW CNC frame on truhlarske-prirezy.cz; implemented dual CNC frame (cncFrame3D/cncLengthMm/cncWidthMm/cncRotated90/cncEdges), solid-color Libovolne grain default, UI/print notices, and tests.",
          "timestamp": "2026-12-31T15:43:30Z"
        }
      ],
      "totals": {
        "ai_credits": null,
        "tokens_in": null,
        "tokens_out": null,
        "tokens_total": null,
        "ai_minutes": null,
        "human_minutes": null
      },
      "subplan": null,
      "qualified_id": "part-13"
    },
    "part-14": {
      "schema_version": 2,
      "part_id": "part-14",
      "title": "Accurate truhlarske-prirezy.cz Pricing & Labor Model in BOM",
      "tier": "Balanced",
      "effort": "Medium",
      "depends_on": [
        "part-13"
      ],
      "est_human_hours": 6,
      "status": "pending",
      "branch": null,
      "handover_ids": [],
      "verified_cmd": null,
      "updated_at": null,
      "attempts": [],
      "totals": {
        "ai_credits": null,
        "tokens_in": null,
        "tokens_out": null,
        "tokens_total": null,
        "ai_minutes": null,
        "human_minutes": null
      },
      "subplan": null,
      "qualified_id": "part-14"
    }
  }
};
