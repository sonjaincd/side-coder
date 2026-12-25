import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import side_server


class TestBackupRollbackAndUndo(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name).resolve()
        self._orig_root = side_server.ROOT_DIR
        side_server.ROOT_DIR = self.root

    def tearDown(self):
        side_server.ROOT_DIR = self._orig_root
        self._tmp.cleanup()

    def test_rapid_saves_create_distinct_backups(self):
        (self.root / "a.txt").write_text("v1", encoding="utf-8")
        (self.root / "b.txt").write_text("v1", encoding="utf-8")

        res1 = side_server.backup_and_write([{"file": "a.txt", "new_content": "v2"}])
        res2 = side_server.backup_and_write([{"file": "b.txt", "new_content": "v2"}])
        self.assertNotEqual(res1["backup_dir"], res2["backup_dir"])

        undo_res = side_server.undo_last_change()
        self.assertEqual(undo_res["restored"], ["b.txt"])
        self.assertEqual((self.root / "a.txt").read_text(encoding="utf-8"), "v2")
        self.assertEqual((self.root / "b.txt").read_text(encoding="utf-8"), "v1")

    def test_atomic_rollback_on_mid_write_failure(self):
        (self.root / "first.txt").write_text("orig", encoding="utf-8")
        orig_write_text = Path.write_text

        def flaky_write(path_obj, *args, **kwargs):
            if path_obj.name == "second.txt":
                raise OSError("disk full")
            return orig_write_text(path_obj, *args, **kwargs)

        with patch.object(Path, "write_text", autospec=True, side_effect=flaky_write):
            with self.assertRaises(OSError):
                side_server.backup_and_write([
                    {"file": "first.txt", "new_content": "modified"},
                    {"file": "second.txt", "new_content": "new"},
                ])

        self.assertEqual((self.root / "first.txt").read_text(encoding="utf-8"), "orig")
        self.assertFalse((self.root / "second.txt").exists())
        bak_base = self.root / ".code_desk_bak"
        remaining = list(bak_base.iterdir()) if bak_base.exists() else []
        self.assertEqual(remaining, [])

    def test_duplicate_file_in_single_patch_undoes_to_original(self):
        target = self.root / "dup.txt"
        target.write_text("original", encoding="utf-8")

        side_server.backup_and_write([
            {"file": "dup.txt", "new_content": "first"},
            {"file": "dup.txt", "new_content": "second"},
        ])
        self.assertEqual(target.read_text(encoding="utf-8"), "second")

        side_server.undo_last_change()
        self.assertEqual(target.read_text(encoding="utf-8"), "original")

    def test_partial_write_failure_restores_corrupted_target_file(self):
        (self.root / "a.txt").write_text("original", encoding="utf-8")
        (self.root / "b.txt").write_text("old", encoding="utf-8")
        orig_write_text = Path.write_text

        def partial_then_fail(path_obj, *args, **kwargs):
            if path_obj.name == "b.txt":
                orig_write_text(path_obj, "pa", encoding="utf-8")
                raise OSError("disk full mid-write")
            return orig_write_text(path_obj, *args, **kwargs)

        with patch.object(Path, "write_text", autospec=True, side_effect=partial_then_fail):
            with self.assertRaises(OSError):
                side_server.backup_and_write([
                    {"file": "a.txt", "new_content": "new_a"},
                    {"file": "b.txt", "new_content": "new_b"},
                ])

        self.assertEqual((self.root / "a.txt").read_text(encoding="utf-8"), "original")
        self.assertEqual((self.root / "b.txt").read_text(encoding="utf-8"), "old")

    def test_same_microsecond_timestamp_still_creates_distinct_backups(self):
        from datetime import datetime as real_datetime

        (self.root / "a.txt").write_text("v1", encoding="utf-8")
        (self.root / "b.txt").write_text("v1", encoding="utf-8")

        class FixedDateTime:
            @classmethod
            def now(cls):
                return real_datetime(2026, 12, 24, 4, 53, 58, 663507)

        with patch.object(side_server, "datetime", FixedDateTime):
            res1 = side_server.backup_and_write([{"file": "a.txt", "new_content": "v2"}])
            res2 = side_server.backup_and_write([{"file": "b.txt", "new_content": "v2"}])

        self.assertNotEqual(res1["backup_dir"], res2["backup_dir"])
        undo_res = side_server.undo_last_change()
        self.assertEqual(undo_res["restored"], ["b.txt"])
        self.assertEqual((self.root / "a.txt").read_text(encoding="utf-8"), "v2")
        self.assertEqual((self.root / "b.txt").read_text(encoding="utf-8"), "v1")

    def test_rollback_failure_preserves_backup_and_reports_details(self):
        (self.root / "a.txt").write_text("original", encoding="utf-8")
        (self.root / "b.txt").write_text("old", encoding="utf-8")
        orig_write_text = Path.write_text
        orig_copy2 = side_server.shutil.copy2

        def partial_then_fail(path_obj, *args, **kwargs):
            if path_obj.name == "b.txt":
                orig_write_text(path_obj, "pa", encoding="utf-8")
                raise OSError("disk full mid-write")
            return orig_write_text(path_obj, *args, **kwargs)

        def flaky_copy2(src, dst, *args, **kwargs):
            if Path(dst).name == "b.txt" and ".code_desk_bak" in str(src):
                raise OSError("permission denied on rollback")
            return orig_copy2(src, dst, *args, **kwargs)

        with patch.object(Path, "write_text", autospec=True, side_effect=partial_then_fail), \
             patch.object(side_server.shutil, "copy2", side_effect=flaky_copy2):
            with self.assertRaises(RuntimeError) as ctx:
                side_server.backup_and_write([
                    {"file": "a.txt", "new_content": "new_a"},
                    {"file": "b.txt", "new_content": "new_b"},
                ])

        self.assertIn("b.txt", str(ctx.exception))
        self.assertIn(".code_desk_bak", str(ctx.exception))
        bak_base = self.root / ".code_desk_bak"
        bak_dirs = [p for p in bak_base.iterdir() if p.is_dir()]
        self.assertEqual(len(bak_dirs), 1)
        self.assertEqual((bak_dirs[0] / "b.txt").read_text(encoding="utf-8"), "old")

    def test_manifest_write_failure_triggers_full_rollback(self):
        (self.root / "a.txt").write_text("original", encoding="utf-8")
        orig_write_text = Path.write_text

        def fail_on_manifest(path_obj, *args, **kwargs):
            if path_obj.name == "_manifest.json":
                raise OSError("disk full on manifest")
            return orig_write_text(path_obj, *args, **kwargs)

        with patch.object(Path, "write_text", autospec=True, side_effect=fail_on_manifest):
            with self.assertRaises(OSError):
                side_server.backup_and_write([
                    {"file": "a.txt", "new_content": "modified"},
                    {"file": "c.txt", "new_content": "created"},
                ])

        self.assertEqual((self.root / "a.txt").read_text(encoding="utf-8"), "original")
        self.assertFalse((self.root / "c.txt").exists())
        bak_base = self.root / ".code_desk_bak"
        remaining = [p for p in bak_base.iterdir() if p.is_dir()] if bak_base.exists() else []
        self.assertEqual(remaining, [])

    def test_undo_detects_external_modification_and_supports_force(self):
        target = self.root / "a.txt"
        target.write_text("original", encoding="utf-8")

        side_server.backup_and_write([{"file": "a.txt", "new_content": "new"}])
        target.write_text("external", encoding="utf-8")

        with self.assertRaises(ValueError) as ctx:
            side_server.undo_last_change()
        self.assertIn("Undo conflict", str(ctx.exception))
        self.assertIn("a.txt", str(ctx.exception))
        self.assertEqual(target.read_text(encoding="utf-8"), "external")

        side_server.undo_last_change(force=True)
        self.assertEqual(target.read_text(encoding="utf-8"), "original")


    def test_undo_deleted_file_conflicts_with_recreated_file(self):
        target = self.root / "a.txt"
        target.write_text("A", encoding="utf-8")

        side_server.delete_project_entry("a.txt")
        self.assertFalse(target.exists())

        target.write_text("recreated", encoding="utf-8")
        with self.assertRaises(ValueError) as ctx:
            side_server.undo_last_change()
        self.assertIn("Undo conflict", str(ctx.exception))
        self.assertIn("a.txt", str(ctx.exception))
        self.assertEqual(target.read_text(encoding="utf-8"), "recreated")

        side_server.undo_last_change(force=True)
        self.assertEqual(target.read_text(encoding="utf-8"), "A")

    def test_undo_deleted_directory_conflicts_with_recreated_directory(self):
        sub = self.root / "sub"
        sub.mkdir()
        (sub / "item.txt").write_text("old", encoding="utf-8")

        side_server.delete_project_entry("sub")
        self.assertFalse(sub.exists())

        sub.mkdir()
        (sub / "new.txt").write_text("recreated", encoding="utf-8")
        with self.assertRaises(ValueError) as ctx:
            side_server.undo_last_change()
        self.assertIn("Undo conflict", str(ctx.exception))
        self.assertIn("sub", str(ctx.exception))
        self.assertEqual((sub / "new.txt").read_text(encoding="utf-8"), "recreated")

        side_server.undo_last_change(force=True)
        self.assertEqual((sub / "item.txt").read_text(encoding="utf-8"), "old")

    def test_undo_unlink_failure_preserves_backup(self):
        side_server.backup_and_write([{"file": "locked.txt", "new_content": "hello"}])
        orig_unlink = Path.unlink

        def fail_unlink(path_obj, *args, **kwargs):
            if path_obj.name == "locked.txt":
                raise PermissionError("file in use")
            return orig_unlink(path_obj, *args, **kwargs)

        with patch.object(Path, "unlink", autospec=True, side_effect=fail_unlink):
            with self.assertRaises(RuntimeError) as ctx:
                side_server.undo_last_change()

        self.assertIn("locked.txt", str(ctx.exception))
        self.assertTrue((self.root / "locked.txt").exists())
        bak_base = self.root / ".code_desk_bak"
        bak_dirs = [p for p in bak_base.iterdir() if p.is_dir()]
        self.assertEqual(len(bak_dirs), 1)


    def test_retry_partial_undo_without_false_conflict(self):
        existing = self.root / "existing.txt"
        existing.write_text("orig", encoding="utf-8")

        side_server.backup_and_write([
            {"file": "existing.txt", "new_content": "modified"},
            {"file": "created.txt", "new_content": "new"},
        ])

        orig_unlink = Path.unlink

        def fail_once_unlink(path_obj, *args, **kwargs):
            if path_obj.name == "created.txt":
                raise PermissionError("file in use")
            return orig_unlink(path_obj, *args, **kwargs)

        with patch.object(Path, "unlink", autospec=True, side_effect=fail_once_unlink):
            with self.assertRaises(RuntimeError):
                side_server.undo_last_change()

        self.assertEqual(existing.read_text(encoding="utf-8"), "orig")
        self.assertTrue((self.root / "created.txt").exists())

        res = side_server.undo_last_change()
        self.assertEqual(res["deleted"], ["created.txt"])
        self.assertFalse((self.root / "created.txt").exists())
        self.assertEqual(existing.read_text(encoding="utf-8"), "orig")

    def test_undo_deleted_empty_directory(self):
        empty_dir = self.root / "folder"
        empty_dir.mkdir()

        side_server.delete_project_entry("folder")
        self.assertFalse(empty_dir.exists())

        side_server.undo_last_change()
        self.assertTrue(empty_dir.is_dir())

    def test_undo_preserves_nested_empty_directories(self):
        nested = self.root / "pkg" / "sub" / "empty_leaf"
        nested.mkdir(parents=True)
        (self.root / "pkg" / "keep.txt").write_text("hi", encoding="utf-8")

        side_server.delete_project_entry("pkg")
        self.assertFalse((self.root / "pkg").exists())

        side_server.undo_last_change()
        self.assertTrue(nested.is_dir())
        self.assertEqual((self.root / "pkg" / "keep.txt").read_text(encoding="utf-8"), "hi")


if __name__ == "__main__":
    unittest.main()