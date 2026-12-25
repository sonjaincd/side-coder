import tempfile
import unittest
from pathlib import Path

import side_server


class TestConflictDetection(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name).resolve()
        self._orig_root = side_server.ROOT_DIR
        side_server.ROOT_DIR = self.root

    def tearDown(self):
        side_server.ROOT_DIR = self._orig_root
        self._tmp.cleanup()

    def test_conflict_blocks_stale_base_hash(self):
        target = self.root / "alpha.py"
        target.write_text("x = 1\n", encoding="utf-8")
        old_hash = side_server.calc_file_hash(target)

        target.write_text("x = 999\n", encoding="utf-8")

        with self.assertRaises(ValueError) as ctx:
            side_server.backup_and_write([
                {"file": "alpha.py", "new_content": "x = 2\n", "base_hash": old_hash}
            ])
        self.assertIn("Write conflict", str(ctx.exception))
        self.assertEqual(target.read_text(encoding="utf-8"), "x = 999\n")

    def test_matching_base_hash_writes_successfully(self):
        target = self.root / "alpha.py"
        target.write_text("x = 1\n", encoding="utf-8")
        cur_hash = side_server.calc_file_hash(target)

        side_server.backup_and_write([
            {"file": "alpha.py", "new_content": "x = 2\n", "base_hash": cur_hash}
        ])
        self.assertEqual(target.read_text(encoding="utf-8"), "x = 2\n")


if __name__ == "__main__":
    unittest.main()