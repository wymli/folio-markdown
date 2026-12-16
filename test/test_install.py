# Date: 2026-12-14
# Editor: weimingli (weimingli@chaocanshu.ai)
# Model: GPT-6
# Agent: codex
#
# Description: 验证安装目标识别、安装包选择与版本校验。
import json
from pathlib import Path
from subprocess import CompletedProcess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from scripts import install


def write_package(path, version, name="folio-markdown"):
    with ZipFile(path, "w") as archive:
        archive.writestr("extension/package.json", json.dumps({
            "publisher": "weimingli", "name": name, "version": version,
        }))


class InstallerTest(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.package = self.root / "folio-markdown.vsix"
        (self.root / "package.json").write_text('{"version":"1.0.0"}', encoding="utf-8")

    def test_remote_targets_keep_separate_directories(self):
        server = self.root / ".vscode-server/cli/servers/Stable-test/server/bin/code-server"
        server.parent.mkdir(parents=True)
        server.touch(mode=0o755)
        trae = self.root / ".trae-server/extensions"
        trae.mkdir(parents=True)
        remote_cli = server.parent / "remote-cli/code"
        with patch.object(Path, "home", return_value=self.root), patch.object(
            install, "find_desktop", side_effect=lambda cmd: remote_cli if cmd == "code" else None
        ), patch.dict("os.environ", {}, clear=True):
            targets = install.discover_targets()
        self.assertEqual(targets, {
            "vscode-ssh": install.Target(server, self.root / ".vscode-server/extensions"),
            "trae-ssh": install.Target(server, trae),
        })

    def test_explicit_package_uses_its_own_version(self):
        write_package(self.package, "0.9.0")
        with patch.object(install, "run_cli") as run:
            _, expected = install.prepare_package(self.package)
        run.assert_not_called()
        self.assertEqual(expected, install.EXTENSION_ID + "@0.9.0")
        write_package(self.package, "0.9.0", "other-extension")
        with self.assertRaises(ValueError):
            install.prepare_package(self.package)

    def test_source_checkout_builds_missing_or_stale_package(self):
        def run_npm(args, cwd):
            if args[1:] == ["run", "package"]:
                write_package(cwd / self.package.name, "1.0.0")
        with patch.object(install, "PROJECT", self.root), patch.object(
            install.shutil, "which", return_value="npm"
        ), patch.object(install, "run_cli", side_effect=run_npm) as run:
            _, expected = install.prepare_package(None)
            self.assertEqual(expected, install.EXTENSION_ID + "@1.0.0")
            self.assertEqual([call.args[0][1:] for call in run.call_args_list], [["ci"], ["run", "package"]])
            run.reset_mock()
            install.prepare_package(None)
            run.assert_not_called()
            (self.root / "node_modules").mkdir()
            write_package(self.package, "0.9.0")
            install.prepare_package(None)
            run.assert_called_once_with(["npm", "run", "package"], cwd=self.root)

    def test_install_verifies_exact_version_in_selected_directory(self):
        directory = self.root / "extensions with spaces"
        target = install.Target(Path("custom-cli"), directory)
        expected = install.EXTENSION_ID + "@1.0.0"
        output = CompletedProcess([], 0, stdout=(expected + "1\n").encode())
        with patch.object(install, "run_cli", return_value=output) as run:
            with self.assertRaises(ValueError):
                install.install_extension(target, self.package, expected)
        common = [target.cli, "--extensions-dir", directory]
        self.assertEqual(run.call_args_list[0].args[0], common + ["--install-extension", self.package, "--force"])
        self.assertEqual(run.call_args.args[0], common + ["--list-extensions", "--show-versions"])
