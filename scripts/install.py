#!/usr/bin/env python3
# Date: 2026-12-14
# Editor: weimingli (weimingli@chaocanshu.ai)
# Model: GPT-6
# Agent: codex
#
# Description: 通过桌面或远端 IDE 的 CLI 安装并验证 Folio Markdown。
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from typing import NamedTuple, Optional
from zipfile import BadZipFile, ZipFile


PROJECT = Path(__file__).resolve().parents[1]
EXTENSION_ID = "weimingli.folio-markdown"
# 目标名、桌面命令、默认远端目录、服务端命令。
PRODUCTS = (
    ("vscode", "code", ".vscode-server", "code-server"),
    ("vscode-insiders", "code-insiders", ".vscode-server-insiders", "code-server-insiders"),
    ("trae", "trae", ".trae-server", "trae-server"),
    ("trae-cn", "trae-cn", ".trae-cn-server", "trae-cn-server"),
    ("cursor", "cursor", ".cursor-server", "cursor-server"),
    ("windsurf", "windsurf", ".windsurf-server", "windsurf-server"),
    ("codium", "codium", ".vscodium-server", "codium-server"),
    ("antigravity", "antigravity", ".antigravity-server", "antigravity-server"),
)


class Target(NamedTuple):
    cli: Path
    extensions: Optional[Path] = None


def find_desktop(command):
    cli = shutil.which(command)
    if cli:
        return Path(cli)
    if sys.platform == "darwin":
        roots = [Path("/Applications"), Path.home() / "Applications"]
        pattern = f"*.app/Contents/Resources/app/bin/{command}"
    elif os.name == "nt":
        roots = [Path(os.environ[key]) for key in ("ProgramFiles", "ProgramFiles(x86)") if key in os.environ]
        if "LOCALAPPDATA" in os.environ:
            roots.insert(0, Path(os.environ["LOCALAPPDATA"]) / "Programs")
        pattern = f"*/bin/{command}.cmd"
    else:
        return None
    return next((p for root in roots for p in root.glob(pattern)
                 if p.is_file() and os.access(p, os.X_OK)), None)


def find_server(root, command):
    layouts = ("cli/servers/*/server/bin/", "bin/*/bin/")
    candidates = (cli for layout in layouts for cli in root.glob(layout + command))
    return max((p for p in candidates if p.is_file() and os.access(p, os.X_OK)),
               key=lambda p: p.parent.parent.stat().st_mtime, default=None)


def discover_targets():
    targets = {}
    shared_cli = find_server(Path.home() / ".vscode-server", "code-server")
    for name, command, folder, server_command in PRODUCTS:
        desktop = find_desktop(command)
        remote_client = desktop and "remote-cli" in desktop.resolve().parts
        if desktop and not remote_client:
            targets[name] = Target(desktop)

        root = Path.home() / folder
        server = shared_cli if name == "vscode" else find_server(root, server_command)
        extensions = root / "extensions"
        # Trae 的独立服务端 CLI 在部分版本中依赖客户端初始化。
        is_trae = name in ("trae", "trae-cn")
        connected = remote_client and os.environ.get("VSCODE_IPC_HOOK_CLI")
        if is_trae and shared_cli and (extensions.is_dir() or server):
            targets[name + "-ssh"] = Target(shared_cli, extensions)
        elif connected and (is_trae or not server):
            targets[name + "-ssh"] = Target(desktop)
        elif server:
            targets[name + "-ssh"] = Target(server, extensions)
    return targets


def run_cli(arguments, **options):
    args = [str(arg) for arg in arguments]
    if os.name == "nt" and Path(args[0]).suffix.lower() in (".cmd", ".bat"):
        # 将每个参数作为带引号的环境变量传给批处理入口，保留路径中的空格和 &。
        env = os.environ.copy()
        variables = []
        for index, arg in enumerate(args):
            if any(char in arg for char in ('"', '\r', '\n')):
                raise ValueError("Windows CLI 参数含有无效字符")
            key = f"FOLIO_ARG_{index}"
            env[key] = arg
            variables.append(f'"%{key}%"')
        command = '"' + " ".join(variables) + '"'
        shell = Path(os.environ["SystemRoot"]) / "System32" / "cmd.exe"
        return subprocess.run(f'"{shell}" /d /v:off /s /c {command}', env=env, check=True, **options)
    return subprocess.run(args, check=True, **options)


def read_package_version(package):
    with ZipFile(package) as archive:
        manifest = json.loads(archive.read("extension/package.json"))
    if f"{manifest['publisher']}.{manifest['name']}" != EXTENSION_ID:
        raise ValueError(f"{package} 不是 Folio Markdown 安装包")
    return manifest["version"]


def prepare_package(vsix):
    if vsix:
        package = vsix.expanduser().resolve()
        return package, f"{EXTENSION_ID}@{read_package_version(package)}"
    package = PROJECT / "folio-markdown.vsix"
    version = json.loads((PROJECT / "package.json").read_text(encoding="utf-8"))["version"]
    if not package.exists() or read_package_version(package) != version:
        npm = shutil.which("npm")
        if not npm:
            raise ValueError("从源码打包需要 Node.js 22+ 和 npm，也可用 --vsix 指定现成的安装包。")
        if not (PROJECT / "node_modules").is_dir():
            run_cli([npm, "ci"], cwd=PROJECT)
        run_cli([npm, "run", "package"], cwd=PROJECT)
        if read_package_version(package) != version:
            raise ValueError(f"打包结果与项目版本 {version} 不一致")
    return package, f"{EXTENSION_ID}@{version}"


def install_extension(target, package, expected):
    command = [target.cli]
    if target.extensions:
        command += ["--extensions-dir", target.extensions]
    run_cli([*command, "--install-extension", package, "--force"])
    result = run_cli([*command, "--list-extensions", "--show-versions"], stdout=subprocess.PIPE)
    if expected.encode("utf-8") not in result.stdout.splitlines():
        raise ValueError(f"CLI 已返回，但扩展列表中没有 {expected}")


def main():
    parser = argparse.ArgumentParser(description="安装 Folio Markdown。默认安装到当前主机检测到的所有目标。")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--target", action="append", metavar="NAME", help="指定目标，可重复使用")
    group.add_argument("--cli", help="指定兼容 VS Code 的 CLI 命令或路径")
    group.add_argument("--list", action="store_true", help="列出检测到的目标后退出")
    parser.add_argument("--extensions-dir", type=Path, help="为 --cli 指定扩展目录")
    parser.add_argument("--vsix", type=Path, help="指定已打包的 Folio VSIX")
    args = parser.parse_args()
    if args.extensions_dir and not args.cli:
        parser.error("--extensions-dir 需要配合 --cli 使用")
    if args.cli:
        cli = shutil.which(os.path.expanduser(args.cli))
        if not cli:
            parser.error(f"找不到可执行的 CLI：{args.cli}")
        extensions = args.extensions_dir.expanduser().resolve() if args.extensions_dir else None
        targets = {args.cli: Target(Path(cli), extensions)}
    else:
        targets = discover_targets()
    if args.list:
        for name, target in targets.items():
            print(f"{name}\t{target.cli}\t{target.extensions or 'IDE 默认扩展目录'}")
        if not targets:
            print("未检测到目标。可用 --cli 指定 IDE 命令或路径。")
        return 0
    if args.target:
        missing = sorted(set(args.target) - targets.keys())
        if missing:
            parser.error(f"未检测到目标 {', '.join(missing)}。可用 --list 查看目标或用 --cli 指定命令。")
        targets = {name: targets[name] for name in args.target}
    if not targets:
        parser.error("未检测到目标。请将 IDE 命令加入 PATH，或用 --cli 指定命令路径。")
    package, expected = prepare_package(args.vsix)
    failed = False
    for name, target in targets.items():
        print(f"[{name}] 正在安装 {package.name}", flush=True)
        try:
            install_extension(target, package, expected)
        except (OSError, ValueError, subprocess.CalledProcessError) as error:
            print(f"[{name}] 安装失败：{error}", file=sys.stderr)
            failed = True
            continue
        print(f"[{name}] 已验证 {expected}", flush=True)
    return int(failed)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, KeyError, BadZipFile, subprocess.CalledProcessError) as error:
        sys.exit(f"安装失败：{error}")
