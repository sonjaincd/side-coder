import tempfile
import unittest
from pathlib import Path

import side_server


class TestPatchAndIntegrity(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name).resolve()
        self._orig_root = side_server.ROOT_DIR
        self._orig_proj = side_server.PROJECT_NAME
        side_server.ROOT_DIR = self.root
        side_server.PROJECT_NAME = "demo-proj"

    def tearDown(self):
        side_server.ROOT_DIR = self._orig_root
        side_server.PROJECT_NAME = self._orig_proj
        self._tmp.cleanup()

    def test_parse_patch_tolerates_trailing_spaces(self):
        raw = (
            "PROJECT: demo-proj\n"
            "FILE: a.py\n"
            "MODE: PATCH\n"
            "<<<< SEARCH   \n"
            "x = 1\n"
            "====  \n"
            "x = 2\n"
            ">>>> REPLACE\n"
        )
        parsed = side_server.parse_patch_payload(raw)
        self.assertEqual(parsed["project"], "demo-proj")
        self.assertEqual(len(parsed["operations"]), 1)
        self.assertEqual(parsed["operations"][0]["blocks"][0]["replace"], "x = 2")

    def test_parse_patch_tolerates_marker_variants(self):
        raw_short = (
            "PROJECT: demo-proj\n"
            "=== FILE: a.py ===\n"
            "MODE: PATCH\n"
            "<<<SEARCH\n"
            "x = 1\n"
            "===\n"
            "x = 2\n"
            ">>>REPLACE\n"
        )
        parsed_short = side_server.parse_patch_payload(raw_short)
        self.assertEqual(parsed_short["operations"][0]["file"], "a.py")
        self.assertEqual(parsed_short["operations"][0]["blocks"][0]["replace"], "x = 2")

        raw_long = (
            "PROJECT: demo-proj\n"
            "FILE: b.py\n"
            "MODE: PATCH\n"
            "<<<<<<< SEARCH\n"
            "y = 1\n"
            "=======\n"
            "y = 9\n"
            ">>>>>>> REPLACE\n"
        )
        parsed_long = side_server.parse_patch_payload(raw_long)
        self.assertEqual(parsed_long["operations"][0]["file"], "b.py")
        self.assertEqual(parsed_long["operations"][0]["blocks"][0]["replace"], "y = 9")

    def test_parse_patch_allows_empty_replace(self):
        raw = (
            "PROJECT: demo-proj\n"
            "FILE: a.py\n"
            "MODE: PATCH\n"
            "<<<< SEARCH\n"
            "x = 1\n"
            "====\n"
            ">>>> REPLACE\n"
        )
        parsed = side_server.parse_patch_payload(raw)
        self.assertEqual(len(parsed["operations"][0]["blocks"]), 1)
        self.assertEqual(parsed["operations"][0]["blocks"][0]["search"], "x = 1")
        self.assertEqual(parsed["operations"][0]["blocks"][0]["replace"], "")
        updated = side_server.apply_single_block("x = 1\ny = 2\n", "x = 1", "")
        self.assertNotIn("x = 1", updated)
        self.assertIn("y = 2", updated)

    def test_apply_single_block_relaxed_and_ambiguous(self):
        content = "def foo():  \n    return 1\n"
        updated = side_server.apply_single_block(content, "def foo():\n    return 1", "def foo():\n    return 2")
        self.assertIn("return 2", updated)

        dup = "a = 1\na = 1\n"
        with self.assertRaises(ValueError):
            side_server.apply_single_block(dup, "a = 1", "a = 2")

    def test_integrity_warnings_for_python_json_and_markdown(self):
        py_warns = side_server.check_patch_integrity("bad.py", "PATCH", "", "def broken(:\n    pass\n")
        self.assertTrue(any("Python syntax error" in w for w in py_warns))

        json_warns = side_server.check_patch_integrity("bad.json", "FULL", "", '{"a": 1,}')
        self.assertTrue(any("JSON syntax error" in w for w in json_warns))

        old_md = "a" * 300
        md_warns = side_server.check_patch_integrity("README.md", "FULL", old_md, "```bash\necho hi\n")
        self.assertTrue(any("shrank by over 50%" in w for w in md_warns))
        self.assertTrue(any("Unclosed Markdown code fence" in w for w in md_warns))

    def test_mismatch_diagnostic_and_report_all_blocks(self):
        target = self.root / "sample.py"
        target.write_text(
            "def alpha():\n"
            "    value = 100\n"
            "    return value\n"
            "\n"
            "def beta():\n"
            "    name = 'ok'\n"
            "    return name\n",
            encoding="utf-8",
        )
        raw = (
            "PROJECT: demo-proj\n"
            "FILE: sample.py\n"
            "MODE: PATCH\n"
            "<<<< SEARCH\n"
            "def alpha():\n"
            "    value = 999\n"
            "====\n"
            "def alpha():\n"
            "    value = 200\n"
            ">>>> REPLACE\n"
            "<<<< SEARCH\n"
            "def beta():\n"
            "    name = 'bad'\n"
            "====\n"
            "def beta():\n"
            "    name = 'good'\n"
            ">>>> REPLACE\n"
        )
        res = side_server.preview_operations(raw)
        item = res["items"][0]
        self.assertFalse(item["ok"])
        err = item["error"]
        self.assertIn("Block #1 failed", err)
        self.assertIn("Block #2 failed", err)
        self.assertIn("closest to line 1, diverges at line 2", err)
        self.assertIn("closest to line 5, diverges at line 6", err)

    def test_empty_replace_followed_by_another_patch(self):
        target = self.root / "a.py"
        target.write_text("old = 1\nkeep = 2\n", encoding="utf-8")
        raw = (
            "PROJECT: demo-proj\n"
            "FILE: a.py\n"
            "MODE: PATCH\n"
            "<<<< SEARCH\n"
            "old = 1\n"
            "====\n"
            ">>>> REPLACE\n"
            "<<<< SEARCH\n"
            "keep = 2\n"
            "====\n"
            "keep = 3\n"
            ">>>> REPLACE\n"
        )
        parsed = side_server.parse_patch_payload(raw)
        blocks = parsed["operations"][0]["blocks"]
        self.assertEqual(len(blocks), 2)
        self.assertEqual(blocks[0]["replace"], "")
        self.assertEqual(blocks[1]["search"], "keep = 2")
        self.assertEqual(blocks[1]["replace"], "keep = 3")
        res = side_server.preview_operations(raw)
        item = res["items"][0]
        self.assertTrue(item["ok"])
        self.assertEqual(item["new_content"].strip(), "keep = 3")

    def test_multiple_empty_replace_blocks(self):
        target = self.root / "multi.py"
        target.write_text("a = 1\nb = 2\nc = 3\n", encoding="utf-8")
        raw = (
            "PROJECT: demo-proj\n"
            "FILE: multi.py\n"
            "MODE: PATCH\n"
            "<<<< SEARCH\n"
            "a = 1\n"
            "====\n"
            ">>>> REPLACE\n"
            "<<<< SEARCH\n"
            "c = 3\n"
            "====\n"
            ">>>> REPLACE\n"
        )
        parsed = side_server.parse_patch_payload(raw)
        self.assertEqual(len(parsed["operations"][0]["blocks"]), 2)
        res = side_server.preview_operations(raw)
        item = res["items"][0]
        self.assertTrue(item["ok"])
        self.assertEqual(item["new_content"].strip(), "b = 2")

    def test_empty_replace_between_normal_blocks(self):
        target = self.root / "mid.py"
        target.write_text("a = 1\nb = 2\nc = 3\n", encoding="utf-8")
        raw = (
            "PROJECT: demo-proj\n"
            "FILE: mid.py\n"
            "MODE: PATCH\n"
            "<<<< SEARCH\n"
            "a = 1\n"
            "====\n"
            "a = 10\n"
            ">>>> REPLACE\n"
            "<<<< SEARCH\n"
            "b = 2\n"
            "====\n"
            ">>>> REPLACE\n"
            "<<<< SEARCH\n"
            "c = 3\n"
            "====\n"
            "c = 30\n"
            ">>>> REPLACE\n"
        )
        parsed = side_server.parse_patch_payload(raw)
        self.assertEqual(len(parsed["operations"][0]["blocks"]), 3)
        res = side_server.preview_operations(raw)
        item = res["items"][0]
        self.assertTrue(item["ok"])
        self.assertIn("a = 10", item["new_content"])
        self.assertNotIn("b = 2", item["new_content"])
        self.assertIn("c = 30", item["new_content"])

    def test_end_marker_detection_and_stripping(self):
        raw = (
            "PROJECT: demo-proj\n"
            "FILE: hello.py\n"
            "MODE: FULL\n"
            "print('hi')\n"
            "=== END ===\n"
        )
        parsed = side_server.parse_patch_payload(raw)
        self.assertTrue(parsed["has_end_marker"])
        self.assertEqual(parsed["operations"][0]["full_content"], "print('hi')")

        raw_no_end = (
            "PROJECT: demo-proj\n"
            "FILE: hello.py\n"
            "MODE: FULL\n"
            "print('hi')\n"
        )
        parsed_no_end = side_server.parse_patch_payload(raw_no_end)
        self.assertFalse(parsed_no_end["has_end_marker"])

    def test_end_marker_only_valid_on_last_non_empty_line(self):
        raw_trailing_text = (
            "PROJECT: demo-proj\n"
            "FILE: guide.md\n"
            "MODE: FULL\n"
            "第一段正文\n"
            "=== END ===\n"
            "这是一段额外说明\n"
        )
        parsed_trailing = side_server.parse_patch_payload(raw_trailing_text)
        self.assertFalse(parsed_trailing["has_end_marker"])
        self.assertIn("=== END ===", parsed_trailing["operations"][0]["full_content"])

        raw_embedded = (
            "PROJECT: demo-proj\n"
            "FILE: guide.md\n"
            "MODE: FULL\n"
            "示例标记：\n"
            "=== END ===\n"
            "正文结束\n"
            "=== END ===\n"
            "\n"
        )
        parsed_embedded = side_server.parse_patch_payload(raw_embedded)
        self.assertTrue(parsed_embedded["has_end_marker"])
        self.assertEqual(
            parsed_embedded["operations"][0]["full_content"],
            "示例标记：\n=== END ===\n正文结束",
        )

    def test_unclosed_search_block_rejected(self):
        raw = (
            "PROJECT: demo-proj\n"
            "FILE: a.py\n"
            "MODE: PATCH\n"
            "<<<< SEARCH\n"
            "x = 1\n"
            "====\n"
            "x = 2\n"
            ">>>> REPLACE\n"
            "<<<< SEARCH\n"
            "y = 1\n"
            "====\n"
            "y = 2\n"
        )
        with self.assertRaises(ValueError) as ctx:
            side_server.parse_patch_payload(raw)
        self.assertIn("unclosed SEARCH/REPLACE", str(ctx.exception))

    def test_multi_file_patch_rejects_ambiguous_boundary_markers(self):
        raw_same = (
            "PROJECT: demo-proj\n"
            "FILE: hi.txt\n"
            "MODE: FULL\n"
            "hello\n"
            "PROJECT: demo-proj\n"
            "FILE: next.txt\n"
            "MODE: FULL\n"
            "world\n"
            "=== END ===\n"
        )
        with self.assertRaises(ValueError) as ctx:
            side_server.parse_patch_payload(raw_same)
        self.assertIn("repeated PROJECT declaration", str(ctx.exception))

        raw_conflict = (
            "PROJECT: demo-proj\n"
            "FILE: hi.txt\n"
            "MODE: FULL\n"
            "hello\n"
            "PROJECT: other-proj\n"
            "FILE: other.txt\n"
            "MODE: FULL\n"
            "bye\n"
            "=== END ===\n"
        )
        with self.assertRaises(ValueError) as ctx:
            side_server.parse_patch_payload(raw_conflict)
        self.assertIn("repeated PROJECT declaration", str(ctx.exception))

        raw_concat = (
            "PROJECT: demo-proj\n"
            "FILE: first.md\n"
            "MODE: FULL\n"
            "# Hello\n"
            "=== END ===\n"
            "FILE: second.md\n"
            "MODE: FULL\n"
            "# Next\n"
            "=== END ===\n"
        )
        with self.assertRaises(ValueError) as ctx:
            side_server.parse_patch_payload(raw_concat)
        self.assertIn("END marker before FILE", str(ctx.exception))

    def test_full_mode_preserves_trailing_newline_and_skips_unchanged(self):
        unchanged = self.root / "keep.txt"
        unchanged.write_text("hello\n", encoding="utf-8", newline="\n")
        other = self.root / "edit.txt"
        other.write_text("old\n", encoding="utf-8", newline="\n")

        raw = (
            "PROJECT: demo-proj\n"
            "FILE: keep.txt\n"
            "MODE: FULL\n"
            "hello\n"
            "FILE: edit.txt\n"
            "MODE: FULL\n"
            "new\n"
            "=== END ===\n"
        )
        preview = side_server.preview_operations(raw)
        keep_item, edit_item = preview["items"]
        self.assertFalse(keep_item["has_change"])
        self.assertEqual(keep_item["diff"], [])
        self.assertEqual(keep_item["new_content"], "hello\n")
        self.assertTrue(edit_item["has_change"])

        res = side_server.backup_and_write([
            {
                "file": keep_item["file"],
                "mode": keep_item["mode"],
                "new_content": keep_item["new_content"],
                "base_hash": keep_item["base_hash"],
            },
            {
                "file": edit_item["file"],
                "mode": edit_item["mode"],
                "new_content": edit_item["new_content"],
                "base_hash": edit_item["base_hash"],
            },
        ])
        self.assertEqual(res["written"], ["edit.txt"])
        self.assertEqual(unchanged.read_text(encoding="utf-8"), "hello\n")
        self.assertEqual(other.read_text(encoding="utf-8"), "new")


if __name__ == "__main__":
    unittest.main()