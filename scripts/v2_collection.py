"""Publish the compact metadata index used by the minimal collection viewer."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Mapping


def _iv_total(record: Mapping[str, Any]) -> int | None:
    ivs = record.get("ivs") or {}
    value = ivs.get("total")
    if value is not None:
        try:
            total = int(value)
            return total if 0 <= total <= 45 else None
        except (TypeError, ValueError):
            return None
    values = [ivs.get("attack"), ivs.get("defense"), ivs.get("stamina")]
    if any(value is None for value in values):
        return None
    try:
        total = sum(int(value) for value in values)
    except (TypeError, ValueError):
        return None
    return total if 0 <= total <= 45 else None


def _stars(total: int | None) -> int | None:
    if total is None:
        return None
    if total == 45:
        return 4
    if total >= 37:
        return 3
    if total >= 30:
        return 2
    if total >= 23:
        return 1
    return 0


def publish_v2_index(output_dir: Path, shard_index: Mapping[str, Any]) -> dict[str, Any]:
    """Create a small searchable record index while keeping full records in lazy shards."""
    data_dir = output_dir / "data"
    records: list[dict[str, Any]] = []
    seen: set[str] = set()
    for shard_entry in shard_index.get("shards", []):
        shard_path = output_dir / str(shard_entry["path"])
        shard = json.loads(shard_path.read_text(encoding="utf-8"))
        if shard.get("build_id") != shard_index.get("build_id"):
            raise ValueError(f"V2 index encountered a stale shard: {shard_path.name}")
        for record in shard.get("records", []):
            record_id = str((record.get("identity") or {}).get("record_id") or "")
            if not record_id or record_id in seen:
                raise ValueError("V2 index requires unique canonical record IDs")
            seen.add(record_id)
            total = _iv_total(record)
            ivs = record.get("ivs") or {}
            dates = record.get("dates") or {}
            entry = {
                "id": record_id,
                "dex": int(record.get("pokemon_number") or 0),
                "name": str(record.get("name") or ""),
                "form": str(record.get("form") or ""),
                "stars": _stars(total),
                "ivPercent": ivs.get("average_percent"),
                "shiny": bool(record.get("shiny") or (record.get("status") or {}).get("shiny")),
                "cp": record.get("cp"),
                "caughtDate": dates.get("catch"),
                "shard": str(shard_entry["path"]),
            }
            if not entry["dex"] or not entry["name"]:
                raise ValueError(f"V2 index record {record_id} lacks species identity")
            records.append(entry)

    if len(records) != int(shard_index.get("normalized_record_count") or -1):
        raise ValueError("V2 index record count differs from canonical shard index")

    payload = {
        "schemaVersion": 1,
        "buildId": str(shard_index["build_id"]),
        "recordCount": len(records),
        "records": records,
    }
    target = data_dir / "v2-index.json"
    target.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    return payload
