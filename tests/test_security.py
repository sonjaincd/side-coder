import tempfile
import threading
import unittest
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import side_server


def _find_handler_class():
    for obj in vars(side_server).values():
        if (
            isinstance(obj, type)
            and issubclass(obj, BaseHTTPRequestHandler)
            and obj is not BaseHTTPRequestHandler
        ):
            return obj
    raise RuntimeError("No BaseHTTPRequestHandler subclass found in side_server")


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

    def _with_http_server(self, fn):
        base_handler = _find_handler_class()

        class QuietHandler(base_handler):
            def log_message(self, format, *args):
                pass

        server = HTTPServer(("127.0.0.1", 0), QuietHandler)
        port = server.server_address[1]
        t = threading.Thread(target=server.serve_forever, daemon=True)
        t.start()
        try:
            return fn(f"http://127.0.0.1:{port}")
        finally:
            server.shutdown()
            server.server_close()
            t.join(timeout=2)

    def _get_raw(self, base_url, rel_path):
        url = f"{base_url}/api/raw?path={urllib.parse.quote(rel_path)}"
        try:
            with urllib.request.urlopen(url, timeout=5) as resp:
                return resp.status, resp.headers.get("Content-Type", ""), resp.read()
        except urllib.error.HTTPError as e:
            return e.code, e.headers.get("Content-Type", ""), e.read()

    def test_api_raw_serves_allowed_images(self):
        webp_bytes = b"RIFF\x10\x00\x00\x00WEBPVP8 "
        svg_bytes = b'<svg xmlns="http://www.w3.org/2000/svg"></svg>'
        (self.root / "shot.webp").write_bytes(webp_bytes)
        (self.root / "icon.svg").write_bytes(svg_bytes)

        def check(base_url):
            status, ctype, body = self._get_raw(base_url, "shot.webp")
            self.assertEqual(status, 200)
            self.assertIn("image/webp", ctype)
            self.assertEqual(body, webp_bytes)

            status, ctype, body = self._get_raw(base_url, "icon.svg")
            self.assertEqual(status, 200)
            self.assertIn("image/svg+xml", ctype)
            self.assertEqual(body, svg_bytes)

        self._with_http_server(check)

    def test_api_raw_blocks_non_images_and_sensitive_files(self):
        (self.root / "app.py").write_text("print(1)\n", encoding="utf-8")
        (self.root / ".env").write_text("SECRET=123\n", encoding="utf-8")

        def check(base_url):
            status, _, _ = self._get_raw(base_url, "app.py")
            self.assertEqual(status, 403)

            status, _, _ = self._get_raw(base_url, ".env")
            self.assertEqual(status, 403)

        self._with_http_server(check)

    def test_api_raw_blocks_path_traversal_and_missing(self):
        def check(base_url):
            status, _, _ = self._get_raw(base_url, "../outside.png")
            self.assertEqual(status, 400)

            status, _, _ = self._get_raw(base_url, "missing.png")
            self.assertEqual(status, 404)

        self._with_http_server(check)

    def test_api_raw_enforces_size_limit(self):
        (self.root / "big.png").write_bytes(b"\x89PNG\r\n\x1a\n" + b"0" * 32)
        orig_limit = side_server.MAX_IMAGE_LIST_SIZE
        side_server.MAX_IMAGE_LIST_SIZE = 16
        try:
            def check(base_url):
                status, _, _ = self._get_raw(base_url, "big.png")
                self.assertEqual(status, 413)

            self._with_http_server(check)
        finally:
            side_server.MAX_IMAGE_LIST_SIZE = orig_limit


if __name__ == "__main__":
    unittest.main()