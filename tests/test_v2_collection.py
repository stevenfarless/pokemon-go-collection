import json
import tempfile
import unittest
from pathlib import Path

from scripts.v2_collection import publish_v2_index


class V2CollectionIndexTests(unittest.TestCase):
    def test_publishes_compact_index_and_maps_records_to_shards(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "data" / "pokemon").mkdir(parents=True)
            shard = {
                "build_id": "abc123def456",
                "records": [
                    {
                        "identity": {"record_id": "pgc_00000000000000000001"},
                        "pokemon_number": 25,
                        "name": "Pikachu",
                        "form": "",
                        "ivs": {"total": 41, "average_percent": 91.1},
                        "cp": 1234,
                        "dates": {"catch": "2026-12-01"},
                    },
                    {
                        "identity": {"record_id": "pgc_00000000000000000002"},
                        "pokemon_number": 1,
                        "name": "Bulbasaur",
                        "ivs": {"attack": 15, "defense": 15, "stamina": 15, "average_percent": 100},
                    },
                ],
            }
            (root / "data" / "pokemon" / "chunk-0001.json").write_text(json.dumps(shard), encoding="utf-8")
            index = {
                "build_id": "abc123def456",
                "normalized_record_count": 2,
                "shards": [{"path": "data/pokemon/chunk-0001.json"}],
            }
            result = publish_v2_index(root, index)
            self.assertEqual(result["recordCount"], 2)
            self.assertEqual(result["records"][0]["stars"], 3)
            self.assertEqual(result["records"][0]["ivPercent"], 91.1)
            self.assertEqual(result["records"][0]["shard"], "data/pokemon/chunk-0001.json")
            self.assertEqual(result["records"][1]["stars"], 4)
            self.assertTrue((root / "data" / "v2-index.json").is_file())

    def test_rejects_duplicate_record_ids(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "data" / "pokemon").mkdir(parents=True)
            record = {
                "identity": {"record_id": "pgc_00000000000000000001"},
                "pokemon_number": 25,
                "name": "Pikachu",
            }
            shard = {"build_id": "abc123def456", "records": [record, record]}
            (root / "data" / "pokemon" / "chunk-0001.json").write_text(json.dumps(shard), encoding="utf-8")
            index = {
                "build_id": "abc123def456",
                "normalized_record_count": 2,
                "shards": [{"path": "data/pokemon/chunk-0001.json"}],
            }
            with self.assertRaisesRegex(ValueError, "unique canonical record IDs"):
                publish_v2_index(root, index)


if __name__ == "__main__":
    unittest.main()
