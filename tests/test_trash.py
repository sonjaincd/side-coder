import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import side_server


class TestTrashAndDelete(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name).resolve()
        self._orig_root = side_server.ROOT_DIR
        side_server.ROOT_DIR = self.root

    def tearDown(self):
        side_server.ROOT_DIR = self._orig_root
        self._tmp.cleanup()

    def test_delete_file_moves_to_trash_and_restores(self):
        target = self.root / "note.txt"
        target.write_text("hello trash", encoding="utf-8")

        side_server.delete_project_entry("note.txt")
        self.assertFalse(target.exists())

        items = side_server.list_trash_items()
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["path"], "note.txt")
        self.assertFalse(items[0]["is_dir"])

        res = side_server.restore_trash_item(items[0]["id"])
        self.assertTrue(res["ok"])
        self.assertEqual(target.read_text(encoding="utf-8"), "hello trash")
        self.assertEqual(side_server.list_trash_items(), [])

    def test_empty_trash_single_and_all(self):
        (self.root / "a.txt").write_text("a", encoding="utf-8")
        (self.root / "b.txt").write_text("b", encoding="utf-8")
        side_server.delete_project_entry("a.txt")
        side_server.delete_project_entry("b.txt")

        items = side_server.list_trash_items()
        self.assertEqual(len(items), 2)

        res_one = side_server.empty_trash(items[0]["id"])
        self.assertEqual(res_one["removed"], 1)
        self.assertEqual(len(side_server.list_trash_items()), 1)

        res_all = side_server.empty_trash()
        self.assertEqual(res_all["removed"], 1)
        self.assertEqual(side_server.list_trash_items(), [])

    def test_mode_delete_directory_preview_summary_and_apply(self):
        docs = self.root / "docs"
        (docs / "sub").mkdir(parents=True)
        (docs / "a.txt").write_text("hello", encoding="utf-8")
        (docs / "sub" / "b.txt").write_text("world", encoding="utf-8")

        raw = "FILE: docs\nMODE: DELETE\n"
        preview = side_server.preview_operations(raw)
        item = preview["items"][0]
        self.assertTrue(item["ok"])
        diff_text = "\n".join(item["diff"])
        self.assertIn("Files: 2", diff_text)
        self.assertIn("Subdirs: 1", diff_text)

        res = side_server.backup_and_write([{
            "file": item["file"],
            "mode": item["mode"],
            "new_content": item["new_content"],
            "base_hash": item["base_hash"],
        }])
        self.assertEqual(res["deleted"], ["docs"])
        self.assertFalse(docs.exists())
        trash_items = side_server.list_trash_items()
        self.assertEqual(len(trash_items), 1)
        self.assertTrue(trash_items[0]["is_dir"])

    def test_delete_directory_conflict_detection(self):
        docs = self.root / "docs"
        docs.mkdir()
        (docs / "a.txt").write_text("v1", encoding="utf-8")

        preview = side_server.preview_operations("FILE: docs\nMODE: DELETE\n")
        item = preview["items"][0]
        self.assertTrue(item["ok"])

        (docs / "new.txt").write_text("external", encoding="utf-8")

        with self.assertRaises(ValueError) as ctx:
            side_server.backup_and_write([{
                "file": item["file"],
                "mode": item["mode"],
                "new_content": item["new_content"],
                "base_hash": item["base_hash"],
            }])
        self.assertIn("Write conflict", str(ctx.exception))
        self.assertTrue((docs / "new.txt").exists())

    def test_mixed_delete_and_modify_rejected(self):
        docs = self.root / "docs"
        docs.mkdir()
        (docs / "a.txt").write_text("keep me", encoding="utf-8")

        raw_mixed = (
            "FILE: docs\nMODE: DELETE\n"
            "FILE: other.txt\nMODE: FULL\nhello\n"
        )
        with self.assertRaises(ValueError) as ctx1:
            side_server.preview_operations(raw_mixed)
        self.assertIn("Mixed DELETE", str(ctx1.exception))

        with self.assertRaises(ValueError) as ctx2:
            side_server.backup_and_write([
                {"file": "docs", "mode": "DELETE", "new_content": None},
                {"file": "other.txt", "mode": "FULL", "new_content": "hello"},
            ])
        self.assertIn("Mixed DELETE", str(ctx2.exception))
        self.assertTrue(docs.is_dir())
        self.assertFalse((self.root / "other.txt").exists())

    def test_parent_child_path_conflict_rejected(self):
        docs = self.root / "docs"
        docs.mkdir()
        (docs / "a.txt").write_text("old", encoding="utf-8")

        raw_parent_then_child = (
            "FILE: docs\nMODE: DELETE\n"
            "FILE: docs/a.txt\nMODE: DELETE\n"
        )
        with self.assertRaises(ValueError) as ctx1:
            side_server.preview_operations(raw_parent_then_child)
        self.assertIn("Patch path conflict", str(ctx1.exception))

        raw_child_then_parent = (
            "FILE: docs/a.txt\nMODE: DELETE\n"
            "FILE: docs\nMODE: DELETE\n"
        )
        with self.assertRaises(ValueError) as ctx2:
            side_server.preview_operations(raw_child_then_parent)
        self.assertIn("Patch path conflict", str(ctx2.exception))

        with self.assertRaises(ValueError) as ctx3:
            side_server.backup_and_write([
                {"file": "docs", "mode": "DELETE", "new_content": None},
                {"file": "docs/a.txt", "mode": "DELETE", "new_content": None},
            ])
        self.assertIn("Patch path conflict", str(ctx3.exception))


if __name__ == "__main__":
    unittest.main()