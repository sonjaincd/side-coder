import shutil
import tempfile
import unittest
from pathlib import Path

import side_server


@unittest.skipUnless(shutil.which("git"), "git not installed")
class TestGitIntegration(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name).resolve()
        self._orig_root = side_server.ROOT_DIR
        side_server.ROOT_DIR = self.root

        side_server.run_git_cmd(["init"])
        side_server.run_git_cmd(["config", "user.name", "Test User"])
        side_server.run_git_cmd(["config", "user.email", "test@example.com"])

        (self.root / "alpha.py").write_text("a = 1\n", encoding="utf-8")
        (self.root / "beta.py").write_text("b = 1\n", encoding="utf-8")
        side_server.run_git_cmd(["add", "-A"])
        side_server.run_git_cmd(["commit", "-m", "init"])

    def tearDown(self):
        side_server.ROOT_DIR = self._orig_root
        self._tmp.cleanup()

    def test_status_preserves_first_char_and_filters_backup_dir(self):
        (self.root / "alpha.py").write_text("a = 2\n", encoding="utf-8")
        bak_file = self.root / ".code_desk_bak" / "20261224_000000_000001" / "alpha.py"
        bak_file.parent.mkdir(parents=True, exist_ok=True)
        bak_file.write_text("a = 1\n", encoding="utf-8")

        status = side_server.get_git_status()
        paths = [it["path"] for it in status["items"]]
        self.assertIn("alpha.py", paths)
        self.assertNotIn("lpha.py", paths)
        self.assertFalse(any(".code_desk_bak" in p for p in paths))

    def test_commit_only_selected_files_ignores_pre_staged(self):
        (self.root / "alpha.py").write_text("a = 2\n", encoding="utf-8")
        (self.root / "beta.py").write_text("b = 2\n", encoding="utf-8")
        side_server.run_git_cmd(["add", "beta.py"])

        side_server.git_commit_and_push("only alpha", push=False, files=["alpha.py"])
        _, committed_files, _ = side_server.run_git_cmd(["show", "--name-only", "--pretty=format:", "HEAD"])
        self.assertEqual(committed_files.splitlines(), ["alpha.py"])

    def test_rename_commits_both_old_and_new_path(self):
        side_server.run_git_cmd(["mv", "beta.py", "gamma.py"])
        status = side_server.get_git_status()
        ren = [it for it in status["items"] if it["path"] == "gamma.py"]
        self.assertEqual(len(ren), 1)
        self.assertEqual(ren[0].get("old_path"), "beta.py")

        side_server.git_commit_and_push("rename beta", push=False, files=["beta.py", "gamma.py"])
        _, ls_files, _ = side_server.run_git_cmd(["ls-files"])
        tracked = set(ls_files.splitlines())
        self.assertIn("gamma.py", tracked)
        self.assertNotIn("beta.py", tracked)


if __name__ == "__main__":
    unittest.main()