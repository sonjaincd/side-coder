import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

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

    def test_set_identity_rolls_back_existing_local_name_on_email_failure(self):
        real_run_git_cmd = side_server.run_git_cmd

        def fake_run_git_cmd(args, timeout=25, strip=True):
            if args[:3] == ["config", "--local", "user.email"]:
                return 1, "", "simulated email write failure"
            return real_run_git_cmd(args, timeout=timeout, strip=strip)

        with mock.patch.object(side_server, "run_git_cmd", side_effect=fake_run_git_cmd):
            with self.assertRaisesRegex(ValueError, "simulated email write failure"):
                side_server.git_set_identity("New Name", "new@example.com")

        rc_name, local_name, _ = real_run_git_cmd(["config", "--local", "--get", "user.name"])
        rc_email, local_email, _ = real_run_git_cmd(["config", "--local", "--get", "user.email"])
        self.assertEqual(rc_name, 0)
        self.assertEqual(local_name, "Test User")
        self.assertEqual(rc_email, 0)
        self.assertEqual(local_email, "test@example.com")

    def test_set_identity_unsets_local_name_when_inherited_on_email_failure(self):
        real_run_git_cmd = side_server.run_git_cmd
        real_run_git_cmd(["config", "--local", "--unset", "user.name"])
        real_run_git_cmd(["config", "--local", "--unset", "user.email"])

        rc_before, _, _ = real_run_git_cmd(["config", "--local", "--get", "user.name"])
        self.assertNotEqual(rc_before, 0)

        def fake_run_git_cmd(args, timeout=25, strip=True):
            if args[:3] == ["config", "--local", "user.email"]:
                return 1, "", "simulated email write failure"
            return real_run_git_cmd(args, timeout=timeout, strip=strip)

        with mock.patch.object(side_server, "run_git_cmd", side_effect=fake_run_git_cmd):
            with self.assertRaisesRegex(ValueError, "simulated email write failure"):
                side_server.git_set_identity("New Name", "new@example.com")

        rc_after, _, _ = real_run_git_cmd(["config", "--local", "--get", "user.name"])
        self.assertNotEqual(rc_after, 0)

    def test_subdir_workspace_status_commit_and_rename(self):
        sub = self.root / "subproj"
        sub.mkdir()
        (self.root / "outer.txt").write_text("outer1\n", encoding="utf-8")
        (sub / "inside.txt").write_text("in1\n", encoding="utf-8")
        (sub / "old_name.txt").write_text("old1\n", encoding="utf-8")
        side_server.run_git_cmd(["add", "-A"])
        side_server.run_git_cmd(["commit", "-m", "add subdir files"])

        side_server.ROOT_DIR = sub.resolve()
        (self.root / "outer.txt").write_text("outer2\n", encoding="utf-8")
        (sub / "inside.txt").write_text("in2\n", encoding="utf-8")

        status_map = side_server.get_git_file_status_map()
        self.assertEqual(status_map, {"inside.txt": "M"})

        status = side_server.get_git_status()
        self.assertEqual([it["path"] for it in status["items"]], ["inside.txt"])

        side_server.git_commit_and_push("update inside", push=False, files=["inside.txt"])
        _, committed_files, _ = side_server.run_git_cmd(["show", "--name-only", "--pretty=format:", "HEAD"])
        self.assertEqual(committed_files.splitlines(), ["subproj/inside.txt"])

        side_server.run_git_cmd(["mv", "old_name.txt", "new_name.txt"])
        ren_status = side_server.get_git_status()
        ren_items = [it for it in ren_status["items"] if it["path"] == "new_name.txt"]
        self.assertEqual(len(ren_items), 1)
        self.assertEqual(ren_items[0].get("old_path"), "old_name.txt")

        side_server.git_commit_and_push("rename inside", push=False, files=["old_name.txt", "new_name.txt"])
        _, ls_files, _ = side_server.run_git_cmd(["ls-files"])
        tracked = set(ls_files.splitlines())
        self.assertIn("new_name.txt", tracked)
        self.assertNotIn("old_name.txt", tracked)


if __name__ == "__main__":
    unittest.main()