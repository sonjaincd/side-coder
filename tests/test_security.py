import tempfile
import unittest
from pathlib import Path

import side_server


class TestSecurityAndLimits(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name).resolve()
        self._orig_root = side_server.ROOT_DIR
        side_server.ROOT_DIR = self.root

    def tearDown(self):
        side_server.ROOT_DIR = self._orig_root
        self._tmp.cleanup()

    def test_sensitive_files_excluded_and_blocked(self):
        (self.root / ".env").write_text("SECRET=123\n", encoding="utf-8")
        (self.root / ".env.local").write_text("SECRET=456\n", encoding="utf-8")
        (self.root / ".env.example").write_text("SECRET=\n", encoding="utf-8")
        (self.root / "private.key").write_text("KEY\n", encoding="utf-8")
        (self.root / "app.py").write_text("print(1)\n", encoding="utf-8")

        files, _ = side_server.list_project_entries()
        self.assertIn("app.py", files)
        self.assertIn(".env.example", files)
        self.assertNotIn(".env", files)
        self.assertNotIn(".env.local", files)
        self.assertNotIn("private.key", files)

        with self.assertRaises(ValueError):
            side_server.read_text_file(".env")
        with self.assertRaises(ValueError):
            side_server.read_text_file("private.key")
        self.assertEqual(side_server.read_text_file(".env.example"), "SECRET=\n")

    def test_backup_pruning_keeps_max_limit(self):
        (self.root / "a.txt").write_text("0", encoding="utf-8")
        orig_max = side_server.MAX_BACKUPS
        try:
            side_server.MAX_BACKUPS = 3
            for i in range(5):
                side_server.backup_and_write([{"file": "a.txt", "new_content": str(i + 1)}])
            bak_base = self.root / ".code_desk_bak"
            dirs = [p for p in bak_base.iterdir() if p.is_dir()]
            self.assertEqual(len(dirs), 3)
        finally:
            side_server.MAX_BACKUPS = orig_max

    def test_dangerous_commands_blocked(self):
        for bad_cmd in ["rm -rf /", "del /s /q C:\\temp", "shutdown /s /t 0"]:
            with self.assertRaises(ValueError):
                side_server.run_project_command(bad_cmd)

    def test_image_text_edit_blocked(self):
        png_bytes = bytes.fromhex("89504e470d0a1a0a0000000d49484452deadbeef")
        img = self.root / "logo.png"
        img.write_bytes(png_bytes)

        placeholder = side_server.read_text_file("logo.png")
        self.assertIn("Binary image file", placeholder)

        with self.assertRaises(ValueError):
            side_server.backup_and_write([{"file": "logo.png", "new_content": placeholder}])
        self.assertEqual(img.read_bytes(), png_bytes)

    def test_image_patch_and_full_rejected(self):
        png_bytes = bytes.fromhex("89504e470d0a1a0a0000000d4948445201020304")
        img = self.root / "logo.png"
        img.write_bytes(png_bytes)
        proj = side_server.PROJECT_NAME

        full_raw = "\n".join([f"PROJECT: {proj}", "FILE: logo.png", "MODE: FULL", "not-a-png", ""])
        res_full = side_server.preview_operations(full_raw)
        self.assertFalse(res_full["items"][0]["ok"])
        self.assertIn("Blocked", res_full["items"][0]["error"])

        patch_raw = "\n".join([
            f"PROJECT: {proj}",
            "FILE: logo.png",
            "MODE: PATCH",
            "<<<< SEARCH",
            "PNG",
            "====",
            "TXT",
            ">>>> REPLACE",
            "",
        ])
        res_patch = side_server.preview_operations(patch_raw)
        self.assertFalse(res_patch["items"][0]["ok"])
        self.assertIn("Blocked", res_patch["items"][0]["error"])
        self.assertEqual(img.read_bytes(), png_bytes)

    def test_image_delete_and_restore_binary_integrity(self):
        png_bytes = bytes.fromhex("89504e470d0a1a0a0000000d49484452feedface")
        img = self.root / "logo.png"
        img.write_bytes(png_bytes)
        proj = side_server.PROJECT_NAME

        del_raw = "\n".join([f"PROJECT: {proj}", "FILE: logo.png", "MODE: DELETE", ""])
        res_del = side_server.preview_operations(del_raw)
        item = res_del["items"][0]
        self.assertTrue(item["ok"])
        self.assertTrue(any("binary image file" in line for line in item["diff"]))

        side_server.backup_and_write([{"file": "logo.png", "mode": "DELETE", "new_content": None}])
        self.assertFalse(img.exists())

        saved = list((self.root / ".code_desk_bak").rglob("logo.png"))
        self.assertTrue(saved, "Expected binary backup of deleted image")
        self.assertEqual(saved[0].read_bytes(), png_bytes)


if __name__ == "__main__":
    unittest.main()