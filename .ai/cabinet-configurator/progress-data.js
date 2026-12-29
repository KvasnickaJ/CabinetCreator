/* eslint-disable */
/* prettier-ignore */
// @ts-nocheck
window.__AI_WORKFLOW_DATA__ = {
  "schema_version": 2,
  "project_slug": "cabinet-configurator",
  "project_name": "Parametric Cabinet Configurator (truhlarske-prirezy.cz)",
  "plan_kind": "flat",
  "plan_state": "staged",
  "domain": "software",
  "est_budget_hours": 72,
  "prompt_for_telemetry": false,
  "generated_at": "2026-12-29T10:57:51Z",
  "summary": {
    "total_parts": 3,
    "passed_parts": 0,
    "awaiting_human_parts": 0,
    "total_est_human_hours": 72,
    "passed_est_human_hours": 0,
    "unplanned_reserved_hours": 40,
    "progress_pct": 0,
    "plan_state": "staged",
    "is_staged": true,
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
      "qualified_id": "part-03"
    }
  }
};
