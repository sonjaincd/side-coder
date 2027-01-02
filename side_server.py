#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Side Coder - 本地代码工作台 (前后端分离版)
用法:
  python side_server.py --root D:\your_project
  python side_server.py --root D:\your_project --port 8801 --no-open
"""

import argparse
import difflib
import fnmatch
import hashlib
import json
import mimetypes
import os
import re
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
import webbrowser
import zipfile
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse
from urllib.request import Request, urlopen

VERSION = "0.3.7"
DEFAULT_PROJECT_VERSION = "0.1.0"

IGNORE_DIRS = {
    ".git", "node_modules", "__pycache__", ".venv", "venv",
    ".code_desk_bak", "dist", "build", ".idea", ".vscode", ".next"
}
IGNORE_FILES = {".code_desk.json", "projects.json", "hub_settings.json"}
CONFIG_FILENAME = ".code_desk.json"
PROJECT_LANG_FILENAME = ".sidecoder-lang.json"
TRASH_DIR_NAME = ".code_desk_trash"
IGNORE_DIRS.add(TRASH_DIR_NAME)
MAX_BACKUPS = 30
MAX_RECENT_CHANGES = 15
SENSITIVE_FILENAMES = {".env", "id_rsa", "id_ed25519", "id_dsa", "id_ecdsa"}
SENSITIVE_SUFFIXES = {".pem", ".key", ".p12", ".pfx", ".jks", ".kdbx"}
SAFE_ENV_NAMES = {".env.example", ".env.sample", ".env.template"}
DANGEROUS_CMD_PATTERNS = [
    r"(?:^|[;&|]\s*)rm\s+-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*\s+[/~\\]",
    r"(?:^|[;&|]\s*)(?:del|erase)\s+.*(?:/s|/q)",
    r"(?:^|[;&|]\s*)(?:rd|rmdir)\s+.*(?:/s|/q)",
    r"(?:^|[;&|]\s*)(?:format|mkfs|fdisk|diskpart)\b",
    r"(?:^|[;&|]\s*)(?:shutdown|reboot|halt|poweroff)\b",
    r"(?:^|[;&|]\s*)dd\s+if=",
    r":\(\)\s*\{\s*:\|:\s*&\s*\}\s*;",
]
APP_DIR: Path = Path(__file__).resolve().parent
REGISTRY_PATH: Path = APP_DIR / "projects.json"
HUB_SETTINGS_PATH: Path = APP_DIR / "hub_settings.json"
BUILTIN_LOCALES_DIR: Path = APP_DIR / "static" / "locales"
CUSTOM_LOCALES_DIR: Path = APP_DIR / "custom_locales"
VALID_THEME_DEPTHS = {"light", "medium", "deep"}
DEFAULT_REGISTRY: dict = {
    "neon-snake": {
        "root": "examples/neon-snake",
        "port": 0,
        "description": "Built-in demo: Neon Snake (examples/neon-snake)",
    }
}
HUB_DEFAULT_PORT = 49999
PORT_RANGE_START = 50000
PORT_RANGE_END = 65000
DEV_PORT_FORBIDDEN_MIN = 49999
DEV_PORT_RECOMMENDED_START = 18000
DEV_PORT_RECOMMENDED_END = 18999
MAX_FILE_SIZE = 512 * 1024  # 512KB，防止误点二进制大文件卡死页面

STATIC_DIR: Path = Path(__file__).resolve().parent / "static"
HELPS_DIR: Path = APP_DIR / "helps"
CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
}
PREVIEW_HTML_SUFFIXES = {".html", ".htm"}
PREVIEW_STRICT_SANDBOX_SUFFIXES = {".svg", ".xml"}
PREVIEW_ALLOWED_SUFFIXES = {
    ".html", ".htm", ".css", ".js", ".mjs", ".json", ".map",
    ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".ico", ".avif",
    ".woff", ".woff2", ".ttf", ".otf", ".eot",
    ".mp3", ".wav", ".ogg", ".mp4", ".webm", ".txt", ".xml",
}
MAX_PREVIEW_FILE_SIZE = 10 * 1024 * 1024  # 10MB

ROOT_DIR: Path = Path.cwd().resolve()
PROJECT_NAME: str = ROOT_DIR.name
READONLY_MODE: bool = False
SESSION_TOKEN: str = secrets.token_urlsafe(24)


def resolve_registry_root(root_str: str) -> Path | None:
    raw = str(root_str or "").strip()
    if not raw:
        return None
    p = Path(raw).expanduser()
    if not p.is_absolute():
        p = APP_DIR / p
    return p.resolve()


def load_registry() -> dict:
    if not REGISTRY_PATH.exists():
        return {k: dict(v) for k, v in DEFAULT_REGISTRY.items()}
    try:
        data = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def save_registry(registry: dict):
    REGISTRY_PATH.write_text(
        json.dumps(registry, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


def load_hub_settings() -> dict:
    defaults = {
        "theme_enabled": True,
        "default_tab": "projects",
        "lang": "auto",
        "custom_ai_rules": "",
        "lang_trial_dismissed": False,
    }
    if not HUB_SETTINGS_PATH.exists():
        return defaults
    try:
        data = json.loads(HUB_SETTINGS_PATH.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            defaults.update(data)
    except Exception:
        pass
    return defaults


def save_hub_settings(updates: dict) -> dict:
    settings = load_hub_settings()
    settings.update(updates)
    HUB_SETTINGS_PATH.write_text(
        json.dumps(settings, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return settings


MAX_CUSTOM_AI_RULES_CHARS = 4000


def save_custom_ai_rules(
    scope: str = "project",
    text: str = "",
    mode: str = "replace",
    clear_project: bool = False,
) -> dict:
    clean_scope = str(scope or "project").strip().lower()
    clean_mode = str(mode or "replace").strip().lower()
    clean_text = str(text or "").replace("\r\n", "\n").strip()
    if len(clean_text) > MAX_CUSTOM_AI_RULES_CHARS:
        raise ValueError(
            f"Custom AI rules exceed {MAX_CUSTOM_AI_RULES_CHARS} characters "
            f"({len(clean_text)}/{MAX_CUSTOM_AI_RULES_CHARS}). Please shorten the text."
        )
    if clean_scope == "global":
        if clean_mode == "append" and clean_text:
            existing = str(load_hub_settings().get("custom_ai_rules", "") or "").strip()
            merged = f"{existing}\n{clean_text}".strip() if existing else clean_text
            if len(merged) > MAX_CUSTOM_AI_RULES_CHARS:
                raise ValueError(
                    f"Merged global AI rules exceed {MAX_CUSTOM_AI_RULES_CHARS} characters "
                    f"({len(merged)}/{MAX_CUSTOM_AI_RULES_CHARS}). Merge aborted; both rules are preserved."
                )
            save_hub_settings({"custom_ai_rules": merged})
        else:
            save_hub_settings({"custom_ai_rules": clean_text})
        if clear_project:
            save_project_config({"custom_ai_rules": ""})
    else:
        save_project_config({"custom_ai_rules": clean_text})
    hub_settings = load_hub_settings()
    cfg = load_project_config()
    return {
        "ok": True,
        "global_rules": str(hub_settings.get("custom_ai_rules", "") or ""),
        "project_rules": str(cfg.get("custom_ai_rules", "") or ""),
    }


def _normalize_locale_code(raw: str) -> str:
    clean = re.sub(r"[^a-zA-Z0-9_-]+", "-", str(raw or "").strip().lower()).strip("-_")
    return clean[:24]


def _parse_locale_file(path: Path, fallback_code: str = "custom") -> dict | None:
    if not path.is_file():
        return None
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None
    if not isinstance(raw, dict):
        return None
    meta = raw.get("_meta") if isinstance(raw.get("_meta"), dict) else {}
    code = _normalize_locale_code(meta.get("code") or fallback_code) or fallback_code
    name = str(meta.get("name") or code).strip()[:40] or code
    msgs = {k: v for k, v in raw.items() if k != "_meta" and isinstance(v, str)}
    return {"code": code, "name": name, "messages": msgs}


def _load_builtin_locales() -> tuple[list[dict], dict[str, dict]]:
    if not BUILTIN_LOCALES_DIR.is_dir():
        return [], {}
    meta_list = []
    bundles: dict[str, dict] = {}
    for p in sorted(BUILTIN_LOCALES_DIR.glob("*.json")):
        parsed = _parse_locale_file(p, fallback_code=p.stem)
        if parsed:
            meta_list.append({"code": parsed["code"], "name": parsed["name"], "file": p.name})
            bundles[parsed["code"]] = parsed["messages"]
    return meta_list, bundles


def list_builtin_locales() -> list[dict]:
    meta_list, _ = _load_builtin_locales()
    return meta_list


def list_global_locales() -> list[dict]:
    if not CUSTOM_LOCALES_DIR.is_dir():
        return []
    items = []
    for p in sorted(CUSTOM_LOCALES_DIR.glob("*.json")):
        parsed = _parse_locale_file(p, fallback_code=p.stem)
        if parsed:
            items.append({"code": parsed["code"], "name": parsed["name"], "file": p.name})
    return items


def get_i18n_boot_payload(root_dir: Path | None = None) -> dict:
    hub_settings = load_hub_settings()
    saved_lang = str(hub_settings.get("lang", "auto") or "auto").strip().lower()
    builtin_list, builtin_bundles = _load_builtin_locales()
    global_list = list_global_locales()
    base = {
        "builtins": builtin_bundles,
        "builtin_locales": builtin_list,
        "global_locales": global_list,
        "saved_lang": saved_lang,
    }

    if root_dir is not None:
        proj_lang_path = root_dir / PROJECT_LANG_FILENAME
        parsed = _parse_locale_file(proj_lang_path, fallback_code="project")
        if parsed:
            return {
                **base,
                "source": "project",
                "file": PROJECT_LANG_FILENAME,
                "code": parsed["code"],
                "name": parsed["name"],
                "messages": parsed["messages"],
            }

    if saved_lang != "auto" and saved_lang not in builtin_bundles and CUSTOM_LOCALES_DIR.is_dir():
        target = CUSTOM_LOCALES_DIR / f"{_normalize_locale_code(saved_lang)}.json"
        parsed = _parse_locale_file(target, fallback_code=saved_lang)
        if parsed:
            return {
                **base,
                "source": "global",
                "file": target.name,
                "code": parsed["code"],
                "name": parsed["name"],
                "messages": parsed["messages"],
            }

    return {
        **base,
        "source": "builtin",
        "file": "",
        "code": saved_lang,
        "name": "",
        "messages": None,
    }


def init_project_lang_file(
    messages: dict,
    code: str = "",
    name: str = "",
    overwrite: bool = False,
) -> dict:
    if not isinstance(messages, dict) or not messages:
        raise ValueError("Base locale messages are required.")
    norm_code = _normalize_locale_code(code) or "custom"
    clean_name = str(name or norm_code).strip()[:40] or norm_code
    target = ROOT_DIR / PROJECT_LANG_FILENAME
    backup_dir = None
    if target.exists():
        existing = _parse_locale_file(target, fallback_code="custom")
        if not overwrite:
            return {
                "ok": False,
                "exists": True,
                "file": PROJECT_LANG_FILENAME,
                "code": (existing or {}).get("code") or norm_code,
                "name": (existing or {}).get("name") or clean_name,
            }
        bak_root = create_backup_dir()
        shutil.copy2(target, bak_root / PROJECT_LANG_FILENAME)
        manifest = {"written": [PROJECT_LANG_FILENAME], "created": [], "deleted": []}
        (bak_root / "_manifest.json").write_text(
            json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        prune_old_backups()
        backup_dir = str(bak_root.relative_to(ROOT_DIR))

    payload = {
        "_meta": {
            "code": "draft",
            "name": "Draft",
            "target_code": norm_code,
            "target_name": clean_name,
            "note": "Side Coder draft language pack. Ask AI to translate the values below and update _meta.code & _meta.name to the target language, then refresh.",
        }
    }
    for k, v in messages.items():
        if isinstance(k, str) and k != "_meta" and isinstance(v, str):
            payload[k] = v
    target.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    return {
        "ok": True,
        "file": PROJECT_LANG_FILENAME,
        "code": "draft",
        "name": "Draft",
        "target_code": norm_code,
        "target_name": clean_name,
        "backup_dir": backup_dir,
    }


def promote_project_lang_to_global(delete_project_file: bool = True, overwrite: bool = False) -> dict:
    proj_path = ROOT_DIR / PROJECT_LANG_FILENAME
    parsed = _parse_locale_file(proj_path)
    if not parsed:
        raise ValueError(f"{PROJECT_LANG_FILENAME} not found or invalid JSON.")
    code = parsed["code"]
    if code in ("draft", "custom", "project", ""):
        raise ValueError("Language pack is still a draft. Please ask AI to translate .sidecoder-lang.json and update _meta.code first.")
    _, builtin_bundles = _load_builtin_locales()
    en_msgs = builtin_bundles.get("en") or {}
    if en_msgs:
        comparable = [k for k in parsed["messages"] if k in en_msgs]
        if len(comparable) >= 20:
            identical = sum(1 for k in comparable if parsed["messages"][k] == en_msgs[k])
            if identical / len(comparable) >= 0.8:
                raise ValueError("Language pack appears untranslated (over 80% identical to English). Please ask AI to translate .sidecoder-lang.json first.")
    if code in ("zh", "en", "auto"):
        code = f"custom-{code}"
    CUSTOM_LOCALES_DIR.mkdir(parents=True, exist_ok=True)
    dst = CUSTOM_LOCALES_DIR / f"{code}.json"
    backup_file = None
    if dst.exists():
        existing = _parse_locale_file(dst, fallback_code=code)
        if not overwrite:
            return {
                "ok": False,
                "exists": True,
                "code": code,
                "name": (existing or {}).get("name") or code,
            }
        ts = datetime.now().strftime("%Y%m%d_%H%M%S")
        bak_dst = CUSTOM_LOCALES_DIR / f"{code}.json.bak.{ts}"
        shutil.copy2(dst, bak_dst)
        backup_file = bak_dst.name
    out_obj = {"_meta": {"code": code, "name": parsed["name"]}, **parsed["messages"]}
    dst.write_text(json.dumps(out_obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    save_hub_settings({"lang": code})
    removed = False
    if delete_project_file and proj_path.exists():
        proj_path.unlink()
        removed = True
    return {
        "ok": True,
        "code": code,
        "name": parsed["name"],
        "removed_project_file": removed,
        "backup_file": backup_file,
    }


def import_global_locale(
    raw_data: dict,
    code_override: str = "",
    name_override: str = "",
    overwrite: bool = False,
) -> dict:
    if not isinstance(raw_data, dict):
        raise ValueError("Invalid JSON object for language pack.")
    meta = raw_data.get("_meta") if isinstance(raw_data.get("_meta"), dict) else {}
    code = _normalize_locale_code(code_override or meta.get("code") or "")
    if not code or code in ("zh", "en", "auto"):
        raise ValueError("Please provide a valid language code (e.g. de, ja, fr, es).")
    name = str(name_override or meta.get("name") or code).strip()[:40] or code
    msgs = {k: v for k, v in raw_data.items() if k != "_meta" and isinstance(v, str)}
    if not msgs:
        raise ValueError("Language pack contains no valid string entries.")
    CUSTOM_LOCALES_DIR.mkdir(parents=True, exist_ok=True)
    dst = CUSTOM_LOCALES_DIR / f"{code}.json"
    backup_file = None
    if dst.exists():
        existing = _parse_locale_file(dst, fallback_code=code)
        if not overwrite:
            return {
                "ok": False,
                "exists": True,
                "code": code,
                "name": (existing or {}).get("name") or code,
            }
        ts = datetime.now().strftime("%Y%m%d_%H%M%S")
        bak_dst = CUSTOM_LOCALES_DIR / f"{code}.json.bak.{ts}"
        shutil.copy2(dst, bak_dst)
        backup_file = bak_dst.name
    out_obj = {"_meta": {"code": code, "name": name}, **msgs}
    dst.write_text(json.dumps(out_obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    return {"ok": True, "code": code, "name": name, "count": len(msgs), "backup_file": backup_file}


def delete_global_locale(code: str) -> dict:
    norm = _normalize_locale_code(code)
    if not norm:
        raise ValueError("Invalid language code.")
    target = CUSTOM_LOCALES_DIR / f"{norm}.json"
    if not target.is_file():
        raise FileNotFoundError(f"Language pack '{norm}' not found.")
    target.unlink()
    settings = load_hub_settings()
    if settings.get("lang") == norm:
        save_hub_settings({"lang": "auto"})
    return {"ok": True, "deleted": norm}


def normalize_project_version(raw: str | None) -> str:
    val = str(raw or "").strip().lstrip("vV")
    return val[:32] if val else DEFAULT_PROJECT_VERSION


def get_project_theme_info(root_dir: Path, project_name: str) -> dict:
    registry = load_registry()
    matched = None
    named_entry = registry.get(project_name) if project_name else None
    if isinstance(named_entry, dict):
        named_root = resolve_registry_root(str(named_entry.get("root", "")))
        if named_root is not None and named_root == root_dir:
            matched = named_entry
    if matched is None:
        for name, info in registry.items():
            if not isinstance(info, dict):
                continue
            reg_root = resolve_registry_root(str(info.get("root", "")))
            if reg_root is not None and reg_root == root_dir:
                matched = info
                break
    if matched is None and isinstance(named_entry, dict):
        matched = named_entry
    theme = str((matched or {}).get("theme", "") or "").strip()
    depth = str((matched or {}).get("depth", "light") or "light").strip()
    if depth not in VALID_THEME_DEPTHS:
        depth = "light"
    version = normalize_project_version((matched or {}).get("version"))
    readonly = bool((matched or {}).get("readonly", False))
    return {"theme": theme, "depth": depth, "version": version, "readonly": readonly}


def is_project_readonly() -> bool:
    return bool(READONLY_MODE or get_project_theme_info(ROOT_DIR, PROJECT_NAME).get("readonly", False))


def print_registry():
    registry = load_registry()
    if not registry:
        print("[Side Coder] No registered project aliases yet.")
        print("Example: python side_server.py --root D:\\your_project --name projectA")
        return
    print(f"[Side Coder] Registered projects ({len(registry)}):")
    for name, info in sorted(registry.items()):
        port = info.get("port", "-")
        root = info.get("root", "-")
        print(f"  - {name:<16} port: {port:<6} path: {root}")


def is_port_free(port: int, host: str = "127.0.0.1") -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind((host, port))
            return True
        except OSError:
            return False


def find_free_port(host: str = "127.0.0.1", excluded: set[int] | None = None) -> int:
    skip = excluded or set()
    for port in range(PORT_RANGE_START, PORT_RANGE_END + 1):
        if port in skip:
            continue
        if is_port_free(port, host):
            return port
    raise RuntimeError(f"No free port available in range {PORT_RANGE_START}-{PORT_RANGE_END}.")


def is_same_project_running(port: int, root_dir: Path, host: str = "127.0.0.1") -> bool:
    try:
        with urlopen(f"http://{host}:{port}/api/meta", timeout=0.6) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return Path(data.get("root", "")).resolve() == root_dir
    except Exception:
        return False


def stop_running_project(port: int, root_dir: Path | None = None, host: str = "127.0.0.1") -> bool:
    if root_dir is not None and not is_same_project_running(port, root_dir, host):
        return False
    req = Request(
        f"http://{host}:{port}/api/shutdown",
        data=b"{}",
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urlopen(req, timeout=1.5) as resp:
            return resp.status == 200
    except Exception:
        return False


def launch_in_background(root_dir: Path, port: int, project_name: str, host: str = "127.0.0.1") -> bool:
    py_exe = Path(sys.executable)
    if os.name == "nt":
        pyw = py_exe.with_name("pythonw.exe")
        if pyw.exists():
            py_exe = pyw

    cmd = [
        str(py_exe),
        str(Path(__file__).resolve()),
        "--root", str(root_dir),
        "--port", str(port),
        "--project", project_name,
        "--no-open",
    ]
    kwargs: dict = {
        "stdin": subprocess.DEVNULL,
        "stdout": subprocess.DEVNULL,
        "stderr": subprocess.DEVNULL,
        "close_fds": True,
    }
    if os.name == "nt":
        kwargs["creationflags"] = (
            subprocess.DETACHED_PROCESS
            | subprocess.CREATE_NEW_PROCESS_GROUP
            | subprocess.CREATE_NO_WINDOW
        )
    else:
        kwargs["start_new_session"] = True

    subprocess.Popen(cmd, **kwargs)
    for _ in range(30):
        if is_same_project_running(port, root_dir, host):
            return True
        time.sleep(0.15)
    return False


def load_project_config(root_dir: Path | None = None) -> dict:
    cfg_path = (root_dir or ROOT_DIR) / CONFIG_FILENAME
    if not cfg_path.exists():
        return {}
    try:
        data = json.loads(cfg_path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def save_project_config(updates: dict, root_dir: Path | None = None) -> dict:
    target_root = root_dir or ROOT_DIR
    cfg = load_project_config(target_root)
    cfg.update(updates)
    (target_root / CONFIG_FILENAME).write_text(
        json.dumps(cfg, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return cfg


def get_recent_changes(root_dir: Path | None = None) -> list[dict]:
    cfg = load_project_config(root_dir)
    raw = cfg.get("recent_changes")
    if not isinstance(raw, list):
        return []
    items = []
    for it in raw:
        if isinstance(it, dict) and isinstance(it.get("files"), list):
            items.append({
                "time": str(it.get("time", "") or ""),
                "files": [str(f) for f in it.get("files", []) if str(f).strip()],
                "summary": str(it.get("summary", "") or ""),
                "source": str(it.get("source", "patch") or "patch"),
            })
    return items[-MAX_RECENT_CHANGES:]


def append_recent_change(
    files: list[str],
    summary: str = "",
    source: str = "patch",
    root_dir: Path | None = None,
) -> list[dict]:
    clean_files = [str(f).strip() for f in (files or []) if str(f).strip()]
    if not clean_files:
        return get_recent_changes(root_dir)
    clean_summary = re.sub(r"\s+", " ", str(summary or "").strip())[:200]
    clean_source = str(source or "patch").strip().lower() or "patch"
    items = get_recent_changes(root_dir)
    items.append({
        "time": datetime.now().strftime("%m-%d %H:%M"),
        "files": clean_files,
        "summary": clean_summary,
        "source": clean_source,
    })
    items = items[-MAX_RECENT_CHANGES:]
    save_project_config({"recent_changes": items}, root_dir)
    return items


def clear_recent_changes(root_dir: Path | None = None) -> list[dict]:
    save_project_config({"recent_changes": []}, root_dir)
    return []


def resolve_project_port(
    root_dir: Path,
    requested_port: int = 0,
    preferred_port: int = 0,
    excluded_ports: set[int] | None = None,
    readonly: bool = False,
) -> tuple[int, bool]:
    """返回 (port, already_running)。首次启动写入 .code_desk.json（只读项目不写），后续固定复用。"""
    cfg_path = root_dir / CONFIG_FILENAME
    saved_port = 0
    if cfg_path.exists():
        try:
            saved_port = int(json.loads(cfg_path.read_text(encoding="utf-8")).get("port", 0))
        except Exception:
            saved_port = 0

    skip = excluded_ports or set()
    target_port = requested_port or preferred_port or saved_port
    if target_port:
        if is_same_project_running(target_port, root_dir):
            return target_port, True
        if (requested_port or target_port not in skip) and is_port_free(target_port):
            if target_port != saved_port and not readonly:
                save_project_config({"port": target_port}, root_dir)
            return target_port, False
        if requested_port:
            raise SystemExit(f"Error: requested port {requested_port} is already in use.")

    new_port = find_free_port("127.0.0.1", excluded=excluded_ports)
    if not readonly:
        save_project_config({"port": new_port}, root_dir)
    return new_port, False


def safe_resolve(rel_path: str) -> Path:
    """将相对路径解析为 ROOT_DIR 内的绝对路径，越界则抛出 ValueError。"""
    rel_clean = rel_path.strip().lstrip("/\\").replace("\\", "/")
    target = (ROOT_DIR / rel_clean).resolve()
    try:
        target.relative_to(ROOT_DIR)
    except ValueError:
        raise ValueError(f"Path outside project root blocked: {rel_path}")
    return target


def is_sensitive_file(rel_path: str) -> bool:
    name = Path(rel_path).name.lower()
    if name in SAFE_ENV_NAMES:
        return False
    if name in SENSITIVE_FILENAMES or name.startswith(".env."):
        return True
    return Path(name).suffix.lower() in SENSITIVE_SUFFIXES


def create_backup_dir() -> Path:
    base = ROOT_DIR / ".code_desk_bak"
    base.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    index = 0
    while True:
        path = base / f"{ts}_{index:04d}"
        try:
            path.mkdir(exist_ok=False)
            return path
        except FileExistsError:
            index += 1


def prune_old_backups(max_backups: int | None = None):
    if max_backups is None:
        max_backups = MAX_BACKUPS
    bak_base = ROOT_DIR / ".code_desk_bak"
    if not bak_base.exists():
        return
    dirs = sorted(p for p in bak_base.iterdir() if p.is_dir())
    if len(dirs) > max_backups:
        for old_dir in dirs[: len(dirs) - max_backups]:
            shutil.rmtree(old_dir, ignore_errors=True)


def load_ignore_patterns(root_dir: Path) -> list[tuple[str, bool]]:
    patterns: list[tuple[str, bool]] = []
    for name in (".gitignore", ".sidecoderignore", ".ignore"):
        p = root_dir / name
        if not p.is_file():
            continue
        try:
            lines = p.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            continue
        for raw in lines:
            line = raw.strip()
            if not line or line.startswith("#") or line.startswith("!"):
                continue
            line = line.replace("\\", "/")
            dir_only = line.endswith("/")
            line = line.strip("/")
            if line.startswith("./"):
                line = line[2:]
            if line:
                patterns.append((line, dir_only))
    return patterns


def is_ignored_path(rel_posix: str, name: str, is_dir: bool, patterns: list[tuple[str, bool]]) -> bool:
    for pat, dir_only in patterns:
        if dir_only and not is_dir:
            continue
        if "/" in pat:
            if fnmatch.fnmatch(rel_posix, pat) or fnmatch.fnmatch(rel_posix, pat + "/*"):
                return True
        else:
            if fnmatch.fnmatch(name, pat) or fnmatch.fnmatch(rel_posix, pat):
                return True
    return False


def is_ignored_in_scopes(
    target: Path,
    name: str,
    is_dir: bool,
    scopes: list[tuple[Path, list[tuple[str, bool]]]],
) -> bool:
    for base_dir, patterns in scopes:
        rel_posix = target.relative_to(base_dir).as_posix()
        if is_ignored_path(rel_posix, name, is_dir, patterns):
            return True
    return False


def _collect_dir_scopes(
    cur_dir: Path,
    root_dir: Path,
    scoped_cache: dict[Path, list[tuple[Path, list[tuple[str, bool]]]]],
) -> list[tuple[Path, list[tuple[str, bool]]]]:
    parent_scopes = [] if cur_dir == root_dir else scoped_cache.get(cur_dir.parent, [])
    local_patterns = load_ignore_patterns(cur_dir)
    cur_scopes = [*parent_scopes, (cur_dir, local_patterns)] if local_patterns else parent_scopes
    scoped_cache[cur_dir] = cur_scopes
    return cur_scopes


IMAGE_LIST_SUFFIXES = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".ico"}
MAX_IMAGE_LIST_SIZE = 20 * 1024 * 1024


def list_project_entries_with_mtime() -> tuple[list[str], list[str], dict[str, float]]:
    files = []
    dirs = []
    mtimes: dict[str, float] = {}
    scoped_cache: dict[Path, list[tuple[Path, list[tuple[str, bool]]]]] = {}
    for dirpath, dirnames, filenames in os.walk(ROOT_DIR):
        cur_dir = Path(dirpath)
        cur_scopes = _collect_dir_scopes(cur_dir, ROOT_DIR, scoped_cache)
        kept_dirs = []
        for dname in sorted(dirnames):
            if dname in IGNORE_DIRS:
                continue
            full_dir = cur_dir / dname
            if is_ignored_in_scopes(full_dir, dname, True, cur_scopes):
                continue
            kept_dirs.append(dname)
            rel_dir = full_dir.relative_to(ROOT_DIR).as_posix()
            dirs.append(rel_dir)
            try:
                mtimes[rel_dir] = full_dir.stat().st_mtime
            except OSError:
                pass
        dirnames[:] = kept_dirs
        for fname in sorted(filenames):
            if fname in IGNORE_FILES or is_sensitive_file(fname):
                continue
            full = cur_dir / fname
            if is_ignored_in_scopes(full, fname, False, cur_scopes):
                continue
            size_limit = MAX_IMAGE_LIST_SIZE if full.suffix.lower() in IMAGE_LIST_SUFFIXES else MAX_FILE_SIZE
            try:
                st = full.stat()
                if st.st_size > size_limit:
                    continue
            except OSError:
                continue
            rel_file = full.relative_to(ROOT_DIR).as_posix()
            files.append(rel_file)
            mtimes[rel_file] = st.st_mtime
    return files, dirs, mtimes


def list_project_entries() -> tuple[list[str], list[str]]:
    files, dirs, _ = list_project_entries_with_mtime()
    return files, dirs


def export_project_zip() -> dict:
    """将当前项目打包为干净的发布用 ZIP 并保存到项目根目录（自动排除忽略目录、配置、敏感文件、根级 ZIP 与各级 .gitignore 规则）。"""
    scoped_cache: dict[Path, list[tuple[Path, list[tuple[str, bool]]]]] = {}
    extra_ignore_files = {".DS_Store", "Thumbs.db", PROJECT_LANG_FILENAME}
    safe_base = re.sub(r"[^A-Za-z0-9._-]+", "-", PROJECT_NAME).strip(".-") or "project"
    proj_ver = get_project_theme_info(ROOT_DIR, PROJECT_NAME)["version"]
    safe_ver = re.sub(r"[^A-Za-z0-9._-]+", "-", proj_ver).strip(".-") or DEFAULT_PROJECT_VERSION
    filename = f"{safe_base}-v{safe_ver}.zip"
    out_path = ROOT_DIR / filename
    idx = 2
    while out_path.exists():
        filename = f"{safe_base}-v{safe_ver}-{idx}.zip"
        out_path = ROOT_DIR / filename
        idx += 1

    file_count = 0
    with zipfile.ZipFile(out_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for dirpath, dirnames, filenames in os.walk(ROOT_DIR):
            cur_dir = Path(dirpath)
            cur_scopes = _collect_dir_scopes(cur_dir, ROOT_DIR, scoped_cache)
            kept_dirs = []
            for dname in sorted(dirnames):
                if dname in IGNORE_DIRS:
                    continue
                full_dir = cur_dir / dname
                if is_ignored_in_scopes(full_dir, dname, True, cur_scopes):
                    continue
                kept_dirs.append(dname)
            dirnames[:] = kept_dirs

            for fname in sorted(filenames):
                if fname in IGNORE_FILES or fname in extra_ignore_files or is_sensitive_file(fname):
                    continue
                if cur_dir == ROOT_DIR and fname.lower().endswith(".zip"):
                    continue
                full = cur_dir / fname
                if is_ignored_in_scopes(full, fname, False, cur_scopes):
                    continue
                if not full.is_file():
                    continue
                rel = full.relative_to(ROOT_DIR).as_posix()
                zf.write(full, arcname=f"{safe_base}/{rel}")
                file_count += 1
    return {
        "ok": True,
        "filename": filename,
        "path": str(out_path),
        "file_count": file_count,
        "size_bytes": out_path.stat().st_size,
    }


def create_project_entry(entry_type: str, rel_path: str) -> dict:
    clean = rel_path.strip().strip("/\\").replace("\\", "/")
    if not clean:
        raise ValueError("Name cannot be empty.")
    target = safe_resolve(clean)
    if target.exists():
        raise ValueError(f"File or directory already exists: {clean}")
    if entry_type == "dir":
        target.mkdir(parents=True, exist_ok=False)
    elif entry_type == "file":
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text("", encoding="utf-8", newline="\n")
    else:
        raise ValueError(f"Unsupported entry type: {entry_type}")
    return {"type": entry_type, "path": target.relative_to(ROOT_DIR).as_posix()}


def rename_project_entry(old_rel: str, new_rel: str) -> dict:
    old_clean = old_rel.strip().strip("/\\").replace("\\", "/")
    new_clean = new_rel.strip().strip("/\\").replace("\\", "/")
    if not old_clean or not new_clean:
        raise ValueError("Both old and new paths are required.")
    old_target = safe_resolve(old_clean)
    new_target = safe_resolve(new_clean)
    if old_target == ROOT_DIR or new_target == ROOT_DIR:
        raise ValueError("Cannot rename the project root directory.")
    if not old_target.exists():
        raise FileNotFoundError(f"Target not found: {old_clean}")
    if old_target == new_target:
        return {"old_path": old_clean, "new_path": new_clean}
    if new_target.exists():
        raise ValueError(f"Destination already exists: {new_clean}")
    if old_target.is_dir():
        try:
            new_target.relative_to(old_target)
            raise ValueError("Cannot move a folder into itself.")
        except ValueError as e:
            if "Cannot move a folder" in str(e):
                raise
    new_target.parent.mkdir(parents=True, exist_ok=True)
    old_target.rename(new_target)
    return {
        "old_path": old_clean,
        "new_path": new_target.relative_to(ROOT_DIR).as_posix(),
    }


def _move_target_to_trash(target: Path, norm_rel: str) -> str:
    trash_base = ROOT_DIR / TRASH_DIR_NAME
    trash_base.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    idx = 0
    while True:
        item_id = f"{ts}_{idx:04d}"
        item_dir = trash_base / item_id
        try:
            item_dir.mkdir(exist_ok=False)
            break
        except FileExistsError:
            idx += 1
    is_dir = target.is_dir()
    shutil.move(str(target), str(item_dir / "payload"))
    meta = {
        "id": item_id,
        "path": norm_rel,
        "is_dir": is_dir,
        "deleted_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
    }
    (item_dir / "_meta.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return item_id


def list_trash_items() -> list[dict]:
    trash_base = ROOT_DIR / TRASH_DIR_NAME
    if not trash_base.exists():
        return []
    items = []
    for p in sorted(trash_base.iterdir(), reverse=True):
        if not p.is_dir():
            continue
        meta_path = p / "_meta.json"
        if not meta_path.is_file():
            continue
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            if isinstance(meta, dict) and meta.get("path"):
                items.append(meta)
        except Exception:
            continue
    return items


def restore_trash_item(trash_id: str) -> dict:
    tid = str(trash_id or "").strip()
    if not tid or "/" in tid or "\\" in tid or ".." in tid:
        raise ValueError("Invalid trash entry ID.")
    item_dir = ROOT_DIR / TRASH_DIR_NAME / tid
    meta_path = item_dir / "_meta.json"
    payload = item_dir / "payload"
    if not meta_path.is_file() or not payload.exists():
        raise FileNotFoundError(f"Trash entry not found or corrupted: {tid}")
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    rel_path = str(meta.get("path", "")).strip()
    dst = safe_resolve(rel_path)
    if dst.exists():
        raise ValueError(f"Cannot restore because destination already exists: {rel_path}")
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(str(payload), str(dst))
    shutil.rmtree(item_dir, ignore_errors=True)
    return {"ok": True, "restored": rel_path, "id": tid}


def empty_trash(trash_id: str | None = None) -> dict:
    trash_base = ROOT_DIR / TRASH_DIR_NAME
    if not trash_base.exists():
        return {"ok": True, "removed": 0}
    if trash_id:
        tid = str(trash_id).strip()
        if not tid or "/" in tid or "\\" in tid or ".." in tid:
            raise ValueError("Invalid trash entry ID.")
        item_dir = trash_base / tid
        if not item_dir.exists():
            raise FileNotFoundError(f"Trash entry not found: {tid}")
        shutil.rmtree(item_dir)
        return {"ok": True, "removed": 1}
    count = 0
    for p in list(trash_base.iterdir()):
        if p.is_dir():
            shutil.rmtree(p, ignore_errors=True)
            count += 1
    return {"ok": True, "removed": count}


def delete_project_entry(rel_path: str) -> dict:
    clean = rel_path.strip().strip("/\\").replace("\\", "/")
    if not clean:
        raise ValueError("Path cannot be empty.")
    target = safe_resolve(clean)
    if target == ROOT_DIR:
        raise ValueError("Cannot delete the project root directory.")
    if not target.exists():
        raise FileNotFoundError(f"Target not found: {clean}")

    bak_root = create_backup_dir()
    bak_target = bak_root / target.relative_to(ROOT_DIR)
    bak_target.parent.mkdir(parents=True, exist_ok=True)

    if target.is_dir():
        shutil.copytree(target, bak_target)
    else:
        shutil.copy2(target, bak_target)
    _move_target_to_trash(target, target.relative_to(ROOT_DIR).as_posix())

    manifest = {"written": [], "created": [], "deleted": [clean]}
    (bak_root / "_manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    prune_old_backups()
    return {"deleted": clean, "backup_dir": str(bak_root.relative_to(ROOT_DIR))}


def _calc_dir_hash(target: Path) -> str:
    h = hashlib.sha256()
    h.update(b"DIR\n")
    for dirpath, dirnames, filenames in os.walk(target):
        dirnames.sort()
        filenames.sort()
        cur = Path(dirpath)
        rel_dir = cur.relative_to(target).as_posix()
        h.update(f"D:{rel_dir}\n".encode("utf-8", errors="replace"))
        for fname in filenames:
            fpath = cur / fname
            rel_f = fpath.relative_to(target).as_posix()
            try:
                st = fpath.stat()
                h.update(f"F:{rel_f}:{st.st_size}:{st.st_mtime_ns}\n".encode("utf-8", errors="replace"))
                if st.st_size <= 2 * 1024 * 1024:
                    h.update(fpath.read_bytes())
            except OSError:
                h.update(f"E:{rel_f}\n".encode("utf-8", errors="replace"))
    return h.hexdigest()


def calc_file_hash(target: Path) -> str:
    if not target.exists():
        return ""
    if target.is_dir():
        return _calc_dir_hash(target)
    if not target.is_file():
        return ""
    return hashlib.sha256(target.read_bytes()).hexdigest()


def read_text_file(rel_path: str) -> str:
    if is_sensitive_file(rel_path):
        raise ValueError(f"Blocked reading sensitive file (to prevent secret leakage to AI): {rel_path}")
    target = safe_resolve(rel_path)
    if not target.exists():
        raise FileNotFoundError(f"File not found: {rel_path}")
    if target.suffix.lower() in IMAGE_LIST_SUFFIXES:
        size_label = _format_size(target.stat().st_size)
        return f"[Binary image file: {rel_path} ({size_label}) — listed for management/deletion, not loaded as text]"
    return target.read_text(encoding="utf-8", errors="replace")


def parse_patch_payload(raw_text: str) -> dict:
    """
    解析约定格式：
    PROJECT: xxx (可选)
    FILE: path/to/file.py
    MODE: PATCH | FULL | DELETE
    <<<< SEARCH
    ...
    ====
    ...
    >>>> REPLACE
    """
    text = raw_text.replace("\r\n", "\n")
    text = re.sub(r"^`{3,}[a-zA-Z0-9_-]*\n", "", text.strip())
    text = re.sub(r"\n`{3,}$", "", text.strip())

    lines = text.split("\n")
    last_non_empty_idx = -1
    for i in range(len(lines) - 1, -1, -1):
        if lines[i].strip():
            last_non_empty_idx = i
            break

    end_marker_re = re.compile(r"^={3,}\s*END(?:\s+PATCH)?\s*={3,}$", flags=re.IGNORECASE)
    has_end_marker = (
        last_non_empty_idx >= 0
        and bool(end_marker_re.match(lines[last_non_empty_idx].strip()))
    )
    if has_end_marker:
        text = "\n".join(lines[:last_non_empty_idx]).rstrip()

    file_splits = list(re.finditer(r"^(?:===+\s*)?FILE:\s*(.+?)(?:\s*===+)?\s*$", text, flags=re.MULTILINE))
    if not file_splits:
        raise ValueError("No FILE: marker found. Please check the patch format.")

    header_text = text[:file_splits[0].start()]
    proj_match = re.search(r"^PROJECT:[ \t]*(.+)$", header_text, flags=re.MULTILINE)
    declared_project = proj_match.group(1).strip() if proj_match else None

    summary_match = re.search(r"^SUMMARY:[ \t]*(.+)$", header_text, flags=re.MULTILINE)
    declared_summary = summary_match.group(1).strip() if summary_match else ""

    operations = []
    for idx, m in enumerate(file_splits):
        file_path = m.group(1).strip()
        start = m.end()
        end = file_splits[idx + 1].start() if idx + 1 < len(file_splits) else len(text)
        section = text[start:end].strip()
        if idx + 1 < len(file_splits):
            sec_lines = section.split("\n")
            while sec_lines and not sec_lines[-1].strip():
                sec_lines.pop()
            if sec_lines:
                tail_line = sec_lines[-1].strip()
                next_file = file_splits[idx + 1].group(1).strip()
                if re.match(r"^PROJECT:\s*(.+)$", tail_line):
                    raise ValueError(
                        f"Ambiguous multi-file patch: found repeated PROJECT declaration before FILE: {next_file}. "
                        "Ask AI to output a single valid multi-file patch with only one PROJECT header at the top."
                    )
                if end_marker_re.match(tail_line):
                    raise ValueError(
                        f"Ambiguous multi-file patch: found END marker before FILE: {next_file}. "
                        "Do not paste multiple patches together; apply one patch at a time or ask AI for a single combined patch."
                    )

        mode_match = re.search(r"^MODE:\s*(PATCH|FULL|DELETE)\s*$", section, flags=re.MULTILINE | re.IGNORECASE)
        mode = mode_match.group(1).upper() if mode_match else "PATCH"
        body = section[mode_match.end():].lstrip("\n") if mode_match else section

        if mode == "DELETE":
            operations.append({
                "file": file_path,
                "mode": "DELETE",
                "full_content": None,
                "blocks": []
            })
        elif mode == "FULL":
            operations.append({
                "file": file_path,
                "mode": "FULL",
                "full_content": body,
                "blocks": []
            })
        else:
            block_pattern = re.compile(
                r"^<{3,}\s*SEARCH[ \t]*\n(.*?)\n^={3,}[ \t]*\n(?:(.*?)\n)??^>{3,}\s*REPLACE",
                flags=re.DOTALL | re.MULTILINE
            )
            blocks = [
                {"search": b.group(1), "replace": b.group(2) or ""}
                for b in block_pattern.finditer(body)
            ]
            search_starts = len(re.findall(r"^<{3,}\s*SEARCH[ \t]*$", body, flags=re.MULTILINE))
            if search_starts > len(blocks):
                raise ValueError(
                    f"File {file_path} has an unclosed SEARCH/REPLACE block; the patch appears truncated or incomplete."
                )
            if not blocks:
                raise ValueError(f"File {file_path} is in PATCH mode, but no valid SEARCH/REPLACE block was found.")
            operations.append({
                "file": file_path,
                "mode": "PATCH",
                "full_content": None,
                "blocks": blocks
            })

    return {
        "project": declared_project,
        "summary": declared_summary,
        "operations": operations,
        "has_end_marker": has_end_marker,
    }


def apply_single_block(content: str, search: str, replace: str) -> str:
    """先精确匹配，失败则退回忽略行尾空格的按行宽松匹配。"""
    norm_content = content.replace("\r\n", "\n")
    norm_search = search.replace("\r\n", "\n")
    norm_replace = replace.replace("\r\n", "\n")

    count = norm_content.count(norm_search)
    if count == 1:
        return norm_content.replace(norm_search, norm_replace, 1)
    if count > 1:
        raise ValueError("SEARCH block matched multiple locations. Add more context lines to disambiguate.")

    c_lines = norm_content.split("\n")
    s_lines = norm_search.split("\n")
    r_lines = norm_replace.split("\n")
    s_stripped = [line.rstrip() for line in s_lines]

    matches = []
    n_s = len(s_lines)
    for i in range(len(c_lines) - n_s + 1):
        window = [c_lines[i + j].rstrip() for j in range(n_s)]
        if window == s_stripped:
            matches.append(i)

    if len(matches) == 1:
        idx = matches[0]
        new_lines = c_lines[:idx] + r_lines + c_lines[idx + n_s:]
        return "\n".join(new_lines)
    if len(matches) > 1:
        raise ValueError("Loose match hit multiple locations. Add more context lines.")

    diag = _diagnose_search_mismatch(c_lines, s_lines)
    if diag:
        raise ValueError(f"SEARCH block not found in file. ({diag})")
    raise ValueError("SEARCH block not found in file.")


def _diagnose_search_mismatch(c_lines: list[str], s_lines: list[str]) -> str:
    """找到原文件中最接近 SEARCH 块的位置，并定位首个不一致的行与列。"""
    if not c_lines or not s_lines:
        return ""
    n_c = len(c_lines)
    n_s = len(s_lines)
    c_stripped = [line.rstrip() for line in c_lines]
    s_stripped = [line.rstrip() for line in s_lines]
    s_text = "\n".join(s_stripped)

    best_idx = 0
    best_ratio = 0.0
    max_start = max(1, n_c - n_s + 1)
    for i in range(max_start):
        window = c_stripped[i:i + n_s]
        sm = difflib.SequenceMatcher(None, s_text, "\n".join(window))
        if sm.quick_ratio() <= best_ratio:
            continue
        r = sm.ratio()
        if r > best_ratio:
            best_ratio = r
            best_idx = i

    if best_ratio < 0.35:
        return ""

    window = c_stripped[best_idx:best_idx + n_s]
    diff_offset = 0
    for j in range(max(len(s_stripped), len(window))):
        s_line = s_stripped[j] if j < len(s_stripped) else "<EOF>"
        c_line = window[j] if j < len(window) else "<EOF>"
        if s_line != c_line:
            diff_offset = j
            break

    file_lineno = best_idx + diff_offset + 1
    s_line = s_stripped[diff_offset] if diff_offset < len(s_stripped) else "<EOF>"
    c_line = window[diff_offset] if diff_offset < len(window) else "<EOF>"

    col = 1
    for ch_s, ch_c in zip(s_line, c_line):
        if ch_s != ch_c:
            break
        col += 1

    def _clip(text: str, limit: int = 80) -> str:
        t = text.strip()
        return t if len(t) <= limit else t[:limit] + "…"

    return (
        f"closest to line {best_idx + 1}, diverges at line {file_lineno} col {col}: "
        f"file has `{_clip(c_line)}`, patch has `{_clip(s_line)}`"
    )


def check_patch_integrity(rel_path: str, mode: str, old_content: str, new_content: str) -> list[str]:
    warnings: list[str] = []
    lower = rel_path.lower()
    if mode == "FULL":
        if len(old_content) >= 200 and len(new_content) < len(old_content) * 0.5:
            warnings.append("File length shrank by over 50% in FULL mode; verify content is not truncated.")
        if lower.endswith(".md"):
            fence_count = sum(1 for line in new_content.splitlines() if re.match(r"^\s*(?:```|~~~)", line))
            if fence_count % 2 == 1:
                warnings.append("Unclosed Markdown code fence detected; output may be truncated.")
        if re.search(
            r"(?:#|//|/\*)\s*(?:\.\.\.|…|其余.*省略|此处省略|省略.*代码|rest of .* omitted)",
            new_content,
            flags=re.IGNORECASE,
        ):
            warnings.append("Placeholder omission comment detected; please inspect the diff carefully.")
    if lower.endswith(".py"):
        try:
            compile(new_content, rel_path, "exec")
        except SyntaxError as e:
            warnings.append(f"Python syntax error (line {e.lineno or '?'}): {e.msg}")
    elif lower.endswith(".json"):
        try:
            json.loads(new_content)
        except json.JSONDecodeError as e:
            warnings.append(f"JSON syntax error (line {e.lineno}): {e.msg}")
    return warnings


def _format_size(num_bytes: int) -> str:
    val = float(num_bytes)
    for unit in ("B", "KB", "MB", "GB"):
        if val < 1024 or unit == "GB":
            return f"{int(val)} B" if unit == "B" else f"{val:.1f} {unit}"
        val /= 1024
    return f"{val:.1f} GB"


def _summarize_dir_for_delete(target: Path, rel_path: str, max_scan: int = 10000) -> list[str]:
    file_count = 0
    dir_count = 0
    total_bytes = 0
    samples: list[str] = []
    capped = False
    for dirpath, dirnames, filenames in os.walk(target):
        dir_count += len(dirnames)
        for fname in filenames:
            file_count += 1
            fpath = Path(dirpath) / fname
            try:
                total_bytes += fpath.stat().st_size
            except OSError:
                pass
            if len(samples) < 10:
                samples.append(fpath.relative_to(target).as_posix())
            if file_count + dir_count >= max_scan:
                capped = True
                break
        if capped:
            break
    suffix = "+" if capped else ""
    lines = [
        f"--- a/{rel_path}/",
        "+++ /dev/null",
        f"-[Move to Trash: entire directory {rel_path}/]",
        f"-  Files: {file_count}{suffix} | Subdirs: {dir_count}{suffix} | Total size: {_format_size(total_bytes)}{suffix}",
    ]
    if samples:
        lines.append("-  Sample contents:")
        for s in samples:
            lines.append(f"-    • {s}")
        if file_count > len(samples) or capped:
            lines.append(f"-    … and {file_count}{suffix} files total")
    return lines


def _validate_operation_path_conflicts(ops: list[dict]):
    modes = {str(op.get("mode") or "PATCH").upper() for op in ops if str(op.get("file") or "").strip()}
    if "DELETE" in modes and len(modes) > 1:
        raise ValueError(
            "Mixed DELETE and modify/create operations in one patch are not allowed. "
            "Please split DELETE operations into a separate patch."
        )
    normalized: list[tuple[str, str]] = []
    for op in ops:
        raw_file = str(op.get("file") or "").strip()
        if not raw_file:
            continue
        try:
            norm = safe_resolve(raw_file).relative_to(ROOT_DIR).as_posix()
        except Exception:
            continue
        mode = str(op.get("mode") or "").upper()
        normalized.append((norm, mode))

    delete_paths = [p for p, m in normalized if m == "DELETE"]
    for del_path in delete_paths:
        prefix = del_path + "/"
        for other_path, _ in normalized:
            if other_path.startswith(prefix):
                raise ValueError(
                    f"Patch path conflict: {del_path} is marked for DELETE, while {other_path} is also modified. "
                    "Split into two patches or delete individual files instead."
                )


def preview_operations(raw_text: str) -> dict:
    parsed = parse_patch_payload(raw_text)
    _validate_operation_path_conflicts(parsed["operations"])
    declared_project = parsed["project"]
    project_warning = None
    if declared_project and declared_project != PROJECT_NAME:
        project_warning = f"Project mismatch! Patch declares '{declared_project}', but current workspace is '{PROJECT_NAME}'."

    results = []
    for op in parsed["operations"]:
        rel_path = op["file"]
        item = {
            "file": rel_path,
            "mode": op["mode"],
            "ok": False,
            "error": None,
            "warnings": [],
            "syntax_errors": [],
            "diff": [],
            "new_content": None,
            "is_new_file": False,
            "has_change": False,
            "base_hash": None,
        }
        try:
            target = safe_resolve(rel_path)
            item["base_hash"] = calc_file_hash(target)
            if op["mode"] == "DELETE":
                if target == ROOT_DIR:
                    raise ValueError("Cannot delete the project root directory.")
                if not target.exists():
                    raise FileNotFoundError(f"Target not found, cannot move to trash: {rel_path}")
                if target.is_dir():
                    diff_lines = _summarize_dir_for_delete(target, rel_path)
                elif target.suffix.lower() in IMAGE_LIST_SUFFIXES:
                    size_label = _format_size(target.stat().st_size)
                    diff_lines = [
                        f"--- a/{rel_path}",
                        "+++ /dev/null",
                        f"-[Move to Trash: binary image file {rel_path} ({size_label})]",
                    ]
                else:
                    old_content = target.read_text(encoding="utf-8", errors="replace").replace("\r\n", "\n")
                    diff_lines = list(difflib.unified_diff(
                        old_content.splitlines(),
                        [],
                        fromfile=f"a/{rel_path}",
                        tofile="/dev/null",
                        lineterm=""
                    ))
                item["ok"] = True
                item["has_change"] = True
                item["diff"] = diff_lines
                item["new_content"] = None
            else:
                if target.suffix.lower() in IMAGE_LIST_SUFFIXES:
                    raise ValueError(f"Blocked modifying binary image file as text: {rel_path}")
                if target.exists():
                    old_content = target.read_text(encoding="utf-8", errors="replace").replace("\r\n", "\n")
                else:
                    if op["mode"] == "FULL":
                        old_content = ""
                        item["is_new_file"] = True
                    else:
                        raise FileNotFoundError(f"Target file not found, cannot apply PATCH: {rel_path}")

                if op["mode"] == "FULL":
                    new_content = op["full_content"].replace("\r\n", "\n")
                    if (
                        not item["is_new_file"]
                        and old_content.endswith("\n")
                        and not new_content.endswith("\n")
                        and (new_content + "\n") == old_content
                    ):
                        new_content = old_content
                else:
                    new_content = old_content
                    block_errors = []
                    for idx, blk in enumerate(op["blocks"], 1):
                        try:
                            new_content = apply_single_block(new_content, blk["search"], blk["replace"])
                        except ValueError as e:
                            block_errors.append(f"Block #{idx} failed: {e}")
                    if block_errors:
                        raise ValueError("\n".join(block_errors))

                has_change = item["is_new_file"] or (new_content != old_content)
                diff_lines = list(difflib.unified_diff(
                    old_content.splitlines(),
                    new_content.splitlines(),
                    fromfile=f"a/{rel_path}",
                    tofile=f"b/{rel_path}",
                    lineterm=""
                ))
                if has_change and not diff_lines and not item["is_new_file"]:
                    old_nl = len(old_content) - len(old_content.rstrip("\n"))
                    new_nl = len(new_content) - len(new_content.rstrip("\n"))
                    diff_lines = [
                        f"--- a/{rel_path}",
                        f"+++ b/{rel_path}",
                        "@@ -1 +1 @@",
                        f"-(trailing newlines: {old_nl})",
                        f"+(trailing newlines: {new_nl})",
                    ]
                item["ok"] = True
                item["has_change"] = has_change
                item["warnings"] = check_patch_integrity(rel_path, op["mode"], old_content, new_content)
                item["syntax_errors"] = [
                    w for w in item["warnings"]
                    if w.startswith(("Python syntax error", "JSON syntax error"))
                ]
                item["diff"] = diff_lines
                item["new_content"] = new_content
        except Exception as e:
            item["error"] = str(e)
        results.append(item)

    return {
        "declared_project": declared_project or "",
        "summary": str(parsed.get("summary", "") or ""),
        "project_mismatch": bool(project_warning),
        "project_warning": project_warning,
        "has_end_marker": bool(parsed.get("has_end_marker", False)),
        "items": results
    }


def backup_and_write(changes: list[dict], summary: str = "", source: str = "patch") -> dict:
    _validate_operation_path_conflicts(changes)
    for ch in changes:
        expected_hash = ch.get("base_hash")
        if expected_hash is not None:
            rel_path = ch["file"]
            target = safe_resolve(rel_path)
            if calc_file_hash(target) != expected_hash:
                raise ValueError(f"Write conflict: {rel_path} was modified externally after preview. Please preview again.")
    if not changes:
        return {"written": [], "backup_dir": None}
    bak_root = create_backup_dir()
    written = []
    created = []
    deleted = []
    touched = []
    seen: set[str] = set()

    try:
        for ch in changes:
            rel_path = ch["file"]
            mode = str(ch.get("mode") or "").upper()
            target = safe_resolve(rel_path)
            norm_rel = target.relative_to(ROOT_DIR).as_posix()
            if mode == "DELETE":
                if target == ROOT_DIR:
                    raise ValueError("Cannot delete the project root directory.")
                if not target.exists():
                    raise FileNotFoundError(f"Target not found, cannot move to trash: {rel_path}")
                if norm_rel not in seen:
                    seen.add(norm_rel)
                    bak_path = bak_root / norm_rel
                    bak_path.parent.mkdir(parents=True, exist_ok=True)
                    if target.is_dir():
                        shutil.copytree(target, bak_path)
                    else:
                        shutil.copy2(target, bak_path)
                    touched.append(norm_rel)
                _move_target_to_trash(target, norm_rel)
                if norm_rel not in deleted:
                    deleted.append(norm_rel)
                continue
            if target.suffix.lower() in IMAGE_LIST_SUFFIXES:
                raise ValueError(f"Blocked writing text to binary image file: {rel_path}")
            new_content = ch["new_content"]
            if target.exists() and target.is_file():
                cur_content = target.read_text(encoding="utf-8", errors="replace").replace("\r\n", "\n")
                if cur_content == new_content.replace("\r\n", "\n"):
                    continue
            if norm_rel not in seen:
                seen.add(norm_rel)
                if target.exists():
                    bak_path = bak_root / norm_rel
                    bak_path.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(target, bak_path)
                else:
                    created.append(norm_rel)
                touched.append(norm_rel)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(new_content, encoding="utf-8", newline="\n")
            if norm_rel not in written:
                written.append(norm_rel)
        if written or deleted:
            after_hashes = {
                rel_path: calc_file_hash(safe_resolve(rel_path))
                for rel_path in written
            }
            manifest = {
                "written": written,
                "created": created,
                "deleted": deleted,
                "after_hashes": after_hashes,
            }
            (bak_root / "_manifest.json").write_text(
                json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
            )
    except Exception as write_err:
        created_set = set(created)
        rollback_errors = []
        for rel_path in reversed(touched):
            try:
                target = safe_resolve(rel_path)
                if rel_path in created_set:
                    if target.exists():
                        target.unlink()
                else:
                    bak_path = bak_root / target.relative_to(ROOT_DIR)
                    if bak_path.exists():
                        if bak_path.is_dir():
                            if target.exists() and not target.is_dir():
                                target.unlink()
                            target.parent.mkdir(parents=True, exist_ok=True)
                            shutil.copytree(bak_path, target, dirs_exist_ok=True)
                        else:
                            if target.exists() and target.is_dir():
                                shutil.rmtree(target)
                            target.parent.mkdir(parents=True, exist_ok=True)
                            shutil.copy2(bak_path, target)
            except Exception as rb_err:
                rollback_errors.append(f"{rel_path} ({rb_err})")
        if rollback_errors:
            manifest = {
                "written": written,
                "created": created,
                "rollback_failed": rollback_errors,
            }
            try:
                (bak_root / "_manifest.json").write_text(
                    json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
                )
            except Exception:
                pass
            bak_rel = str(bak_root.relative_to(ROOT_DIR))
            raise RuntimeError(
                f"Write failed ({write_err}) and auto-rollback partially failed: {', '.join(rollback_errors)}. "
                f"Backup preserved at {bak_rel} (use rollback.py to recover)."
            ) from write_err
        if bak_root.exists():
            shutil.rmtree(bak_root, ignore_errors=True)
        raise

    # _manifest.json 已在 try 块内随写入事务一并落盘

    if written or deleted:
        prune_old_backups()
        try:
            append_recent_change(written + deleted, summary=summary, source=source)
        except Exception:
            pass
    elif bak_root.exists():
        shutil.rmtree(bak_root, ignore_errors=True)
    return {
        "written": written,
        "deleted": deleted,
        "backup_dir": str(bak_root.relative_to(ROOT_DIR)) if (written or deleted) else None,
        "recent_changes": get_recent_changes(),
    }


def undo_last_change(force: bool = False) -> dict:
    bak_base = ROOT_DIR / ".code_desk_bak"
    if not bak_base.exists():
        raise ValueError("No backup available to undo.")
    dirs = sorted(p for p in bak_base.iterdir() if p.is_dir())
    if not dirs:
        raise ValueError("No backup available to undo.")

    latest_dir = dirs[-1]
    restored = []
    deleted = []
    manifest = {}

    manifest_path = latest_dir / "_manifest.json"
    if manifest_path.exists():
        try:
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        except Exception:
            manifest = {}

    if not force:
        after_hashes = manifest.get("after_hashes") or {}
        created_set = set(manifest.get("created") or [])
        conflicts = []
        for rel_path, expected_hash in after_hashes.items():
            target = safe_resolve(rel_path)
            cur_hash = calc_file_hash(target)
            if cur_hash != expected_hash:
                if rel_path in created_set and not target.exists():
                    continue
                bak_path = latest_dir / target.relative_to(ROOT_DIR)
                if bak_path.is_file() and cur_hash == calc_file_hash(bak_path):
                    continue
                conflicts.append(rel_path)
        for rel_path in manifest.get("deleted") or []:
            target = safe_resolve(rel_path)
            if target.exists() and rel_path not in conflicts:
                bak_path = latest_dir / target.relative_to(ROOT_DIR)
                if target.is_file() and bak_path.is_file() and calc_file_hash(target) == calc_file_hash(bak_path):
                    continue
                conflicts.append(rel_path)
        if conflicts:
            raise ValueError(
                f"Undo conflict: the following paths were modified or recreated externally ({', '.join(conflicts)}). Undo aborted to avoid overwriting external changes."
            )

    errors = []
    for rel_path in manifest.get("created", []):
        try:
            target = safe_resolve(rel_path)
            if target.exists():
                target.unlink()
                deleted.append(rel_path)
        except Exception as e:
            errors.append(f"Failed to remove created file {rel_path} ({e})")

    for dirpath, dirnames, filenames in os.walk(latest_dir):
        for dname in dirnames:
            src_dir = Path(dirpath) / dname
            rel_dir = src_dir.relative_to(latest_dir)
            try:
                dst_dir = safe_resolve(rel_dir.as_posix())
                dst_dir.mkdir(parents=True, exist_ok=True)
            except Exception as e:
                errors.append(f"Failed to restore directory {rel_dir.as_posix()} ({e})")
        for fname in filenames:
            if fname == "_manifest.json":
                continue
            src = Path(dirpath) / fname
            rel = src.relative_to(latest_dir)
            try:
                dst = safe_resolve(rel.as_posix())
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dst)
                restored.append(rel.as_posix())
            except Exception as e:
                errors.append(f"Failed to restore file {rel.as_posix()} ({e})")

    if errors:
        bak_rel = str(latest_dir.relative_to(ROOT_DIR))
        raise RuntimeError(
            f"Undo partially failed: {'; '.join(errors)}. Backup preserved at {bak_rel}; release locked files and retry."
        )
    shutil.rmtree(latest_dir)
    reverted_files = list(dict.fromkeys(restored + deleted))
    if reverted_files:
        try:
            append_recent_change(
                reverted_files,
                summary=f"Undo backup {latest_dir.name}",
                source="undo",
            )
        except Exception:
            pass
    return {
        "restored": restored,
        "deleted": deleted,
        "backup_id": latest_dir.name,
        "recent_changes": get_recent_changes(),
    }


def run_git_cmd(args: list[str], timeout: int = 25, strip: bool = True) -> tuple[int, str, str]:
    kwargs: dict = {
        "cwd": str(ROOT_DIR),
        "capture_output": True,
        "text": True,
        "encoding": "utf-8",
        "errors": "replace",
        "timeout": timeout,
    }
    if os.name == "nt":
        kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW
    try:
        proc = subprocess.run(["git", *args], **kwargs)
        out = proc.stdout.strip() if strip else proc.stdout
        err = proc.stderr.strip() if strip else proc.stderr
        return proc.returncode, out, err
    except FileNotFoundError:
        raise ValueError("git command not found. Please install Git and add it to PATH.")
    except subprocess.TimeoutExpired:
        raise ValueError("Git operation timed out. Please check your network or proxy settings.")


def _is_tool_internal_path(path_str: str) -> bool:
    clean = path_str.strip().strip('"').replace("\\", "/")
    if " -> " in clean:
        clean = clean.split(" -> ")[-1].strip().strip('"')
    while clean.startswith("./"):
        clean = clean.removeprefix("./")
    return (
        clean == ".code_desk.json"
        or clean == PROJECT_LANG_FILENAME
        or clean == ".code_desk_bak"
        or clean.startswith(".code_desk_bak/")
        or clean == TRASH_DIR_NAME
        or clean.startswith(TRASH_DIR_NAME + "/")
    )


def _repo_path_to_workspace_rel(repo_root: Path, repo_rel: str) -> str | None:
    clean = str(repo_rel or "").replace("\\", "/")
    if not clean:
        return None
    try:
        return (repo_root / clean).resolve().relative_to(ROOT_DIR.resolve()).as_posix()
    except Exception:
        return None


def get_git_file_status_map() -> dict[str, str]:
    try:
        rc_top, top_out, _ = run_git_cmd(
            ["rev-parse", "--show-toplevel"], timeout=4
        )
        if rc_top != 0 or not top_out:
            return {}
        repo_root = Path(top_out).resolve()
        rc, status_out, _ = run_git_cmd(
            ["status", "--porcelain", "-z", "-uall"], timeout=4, strip=False
        )
    except Exception:
        return {}
    if rc != 0 or not status_out:
        return {}

    status_map: dict[str, str] = {}
    entries = status_out.split("\0")
    i = 0
    while i < len(entries):
        entry = entries[i]
        i += 1
        if not entry or len(entry) < 4:
            continue
        code = entry[:2]
        path_str = entry[3:].replace("\\", "/")
        if code[0] in ("R", "C") and i < len(entries):
            i += 1
        rel_path = _repo_path_to_workspace_rel(repo_root, path_str)
        if not rel_path or _is_tool_internal_path(rel_path):
            continue
        if code == "??":
            badge = "U"
        elif "D" in code:
            badge = "D"
        elif "R" in code:
            badge = "R"
        elif code[0] == "A":
            badge = "A"
        else:
            badge = "M"
        status_map[rel_path] = badge
    return status_map


def get_git_status() -> dict:
    rc, out, _ = run_git_cmd(["rev-parse", "--is-inside-work-tree"], timeout=8)
    if rc != 0 or out != "true":
        return {
            "is_repo": False,
            "message": "This directory is not a Git repository (run `git init` in terminal first).",
        }
    rc_top, top_out, _ = run_git_cmd(["rev-parse", "--show-toplevel"], timeout=8)
    repo_root = Path(top_out).resolve() if (rc_top == 0 and top_out) else ROOT_DIR.resolve()

    rc_b, branch, _ = run_git_cmd(["rev-parse", "--abbrev-ref", "HEAD"], timeout=8)
    if rc_b != 0 or not branch:
        _, branch, _ = run_git_cmd(["symbolic-ref", "--short", "HEAD"], timeout=8)
    branch = branch or "(unnamed branch)"

    _, remote_out, _ = run_git_cmd(["remote"], timeout=8)
    remotes = [r.strip() for r in remote_out.splitlines() if r.strip()]
    remote_url = ""
    if remotes:
        rc_u, url_out, _ = run_git_cmd(["remote", "get-url", remotes[0]], timeout=5)
        if rc_u == 0:
            remote_url = url_out
    _, user_name, _ = run_git_cmd(["config", "user.name"], timeout=5)
    _, user_email, _ = run_git_cmd(["config", "user.email"], timeout=5)

    rc_s, status_out, err_s = run_git_cmd(
        ["status", "--porcelain", "-z", "-uall"], timeout=10, strip=False
    )
    if rc_s != 0:
        raise ValueError(err_s.strip() or "Failed to get git status.")

    large_threshold = 10 * 1024 * 1024  # 10 MB
    changes = []
    items = []
    entries = status_out.split("\0")
    i = 0
    while i < len(entries):
        entry = entries[i]
        i += 1
        if not entry or len(entry) < 4:
            continue
        code = entry[:2]
        path_str = entry[3:]
        old_path = None
        if code[0] in ("R", "C") and i < len(entries):
            old_path = entries[i]
            i += 1
        rel_path = _repo_path_to_workspace_rel(repo_root, path_str)
        if not rel_path:
            continue
        rel_old_path = _repo_path_to_workspace_rel(repo_root, old_path) if old_path else None
        if _is_tool_internal_path(rel_path) and (not rel_old_path or _is_tool_internal_path(rel_old_path)):
            continue
        raw_line = f"{code} {rel_old_path} -> {rel_path}" if rel_old_path else f"{code} {rel_path}"
        changes.append(raw_line)
        item: dict = {"status": code.strip() or "M", "path": rel_path, "raw": raw_line}
        if rel_old_path and not _is_tool_internal_path(rel_old_path):
            item["old_path"] = rel_old_path
        if is_sensitive_file(rel_path):
            item["is_sensitive"] = True
        try:
            fpath = ROOT_DIR / rel_path
            if fpath.is_file():
                fsize = fpath.stat().st_size
                if fsize >= large_threshold:
                    item["is_large"] = True
                    item["size_label"] = _format_size(fsize)
        except OSError:
            pass
        items.append(item)

    gitignore_path = ROOT_DIR / ".gitignore"
    has_gitignore = gitignore_path.is_file()
    missing_gitignore = _check_missing_gitignore_rules(gitignore_path)

    return {
        "is_repo": True,
        "branch": branch,
        "has_remote": len(remotes) > 0,
        "remotes": remotes,
        "remote_url": remote_url,
        "user_name": user_name,
        "user_email": user_email,
        "has_gitignore": has_gitignore,
        "missing_gitignore": missing_gitignore,
        "changes": changes,
        "items": items,
    }


GITIGNORE_CORE_RULES = [
    ".env",
    ".code_desk_bak/",
    ".code_desk_trash/",
    ".code_desk.json",
    "*.zip",
]
GITIGNORE_RECOMMENDED = [
    ".env",
    ".env.*",
    "!.env.example",
    "__pycache__/",
    "node_modules/",
    ".venv/",
    "*.zip",
    ".DS_Store",
    "Thumbs.db",
    ".code_desk_bak/",
    ".code_desk_trash/",
    ".code_desk.json",
]


def _check_missing_gitignore_rules(gitignore_path: Path) -> list[str]:
    if not gitignore_path.is_file():
        return list(GITIGNORE_CORE_RULES)
    try:
        lines = {
            line.strip().rstrip("/")
            for line in gitignore_path.read_text(encoding="utf-8", errors="replace").splitlines()
            if line.strip() and not line.strip().startswith("#")
        }
    except OSError:
        return []
    missing = []
    for rule in GITIGNORE_CORE_RULES:
        if rule.rstrip("/") not in lines and rule not in lines:
            missing.append(rule)
    return missing


def git_ensure_gitignore() -> dict:
    gitignore_path = ROOT_DIR / ".gitignore"
    created = not gitignore_path.is_file()
    if created:
        content = "# Auto-generated by Side Coder\n" + "\n".join(GITIGNORE_RECOMMENDED) + "\n"
        gitignore_path.write_text(content, encoding="utf-8", newline="\n")
        return {"ok": True, "created": True, "added": list(GITIGNORE_RECOMMENDED)}

    existing_text = gitignore_path.read_text(encoding="utf-8", errors="replace")
    existing_norm = {
        line.strip().rstrip("/")
        for line in existing_text.splitlines()
        if line.strip() and not line.strip().startswith("#")
    }
    to_add = [
        r for r in GITIGNORE_CORE_RULES
        if r.rstrip("/") not in existing_norm and r not in existing_norm
    ]
    if not to_add:
        return {"ok": True, "created": False, "added": []}

    sep = "" if (not existing_text or existing_text.endswith("\n")) else "\n"
    addition = f"{sep}\n# Added by Side Coder\n" + "\n".join(to_add) + "\n"
    gitignore_path.write_text(existing_text + addition, encoding="utf-8", newline="\n")
    return {"ok": True, "created": False, "added": to_add}


def git_set_identity(name: str, email: str) -> dict:
    clean_name = str(name or "").strip()
    clean_email = str(email or "").strip()
    if not clean_name or not clean_email:
        raise ValueError("Both Git user.name and user.email are required.")
    rc_prev, prev_local_name, _ = run_git_cmd(["config", "--local", "--get", "user.name"], timeout=8)
    has_prev_local_name = rc_prev == 0

    rc1, out1, err1 = run_git_cmd(["config", "--local", "user.name", clean_name], timeout=8)
    if rc1 != 0:
        raise ValueError(err1 or out1 or "Failed to set git user.name.")

    def _rollback_local_name():
        try:
            if has_prev_local_name:
                run_git_cmd(["config", "--local", "user.name", prev_local_name], timeout=8)
            else:
                run_git_cmd(["config", "--local", "--unset", "user.name"], timeout=8)
        except Exception:
            pass

    try:
        rc2, out2, err2 = run_git_cmd(["config", "--local", "user.email", clean_email], timeout=8)
    except Exception:
        _rollback_local_name()
        raise
    if rc2 != 0:
        _rollback_local_name()
        raise ValueError(err2 or out2 or "Failed to set git user.email.")
    return {"ok": True, "user_name": clean_name, "user_email": clean_email}


def git_commit_and_push(message: str, push: bool = False, files: list[str] | None = None) -> dict:
    msg = message.strip()
    status = get_git_status()
    if not status.get("is_repo"):
        raise ValueError(status.get("message", "Current directory is not a Git repository."))

    committed = False
    if files is not None:
        selected: list[str] = []
        for f in files:
            if not isinstance(f, str) or not f.strip():
                continue
            norm_f = safe_resolve(f).relative_to(ROOT_DIR.resolve()).as_posix()
            if not _is_tool_internal_path(norm_f) and norm_f not in selected:
                selected.append(norm_f)
        if selected:
            if not msg:
                raise ValueError("Commit message is required.")
            to_add = []
            for f in selected:
                if (ROOT_DIR / f).exists():
                    to_add.append(f)
                else:
                    rc_ls, _, _ = run_git_cmd(["ls-files", "--error-unmatch", "--", f], timeout=5)
                    if rc_ls == 0:
                        to_add.append(f)
            if to_add:
                rc_add, _, err_add = run_git_cmd(["add", "-A", "--", *to_add], timeout=15)
                if rc_add != 0:
                    raise ValueError(f"git add failed: {err_add}")
            rc_c, out_c, err_c = run_git_cmd(["commit", "-m", msg, "--only", "--", *selected], timeout=15)
            if rc_c != 0:
                raise ValueError(f"git commit failed: {err_c or out_c}")
            committed = True
        elif not push:
            raise ValueError("No files selected to commit.")
    else:
        workspace_specs = [
            ".",
            ":(exclude).code_desk_bak",
            f":(exclude){TRASH_DIR_NAME}",
            ":(exclude).code_desk.json",
        ]
        rc_add, _, err_add = run_git_cmd(["add", "-A", "--", *workspace_specs], timeout=15)
        if rc_add != 0:
            raise ValueError(f"git add failed: {err_add}")
        _, staged_out, _ = run_git_cmd(["diff", "--cached", "--name-only", "--", *workspace_specs], timeout=10)
        if staged_out.strip():
            if not msg:
                raise ValueError("Commit message is required.")
            rc_c, out_c, err_c = run_git_cmd(["commit", "-m", msg, "--", *workspace_specs], timeout=15)
            if rc_c != 0:
                raise ValueError(f"git commit failed: {err_c or out_c}")
            committed = True
        elif not push:
            raise ValueError("Working tree is clean; nothing to commit.")

    pushed = False
    if push:
        if not status.get("has_remote"):
            raise ValueError("No remote repository configured; cannot push.")
        rc_p, out_p, err_p = run_git_cmd(["push"], timeout=30)
        if rc_p != 0 and ("no upstream branch" in (err_p or "").lower() or "set-upstream" in (err_p or "").lower()):
            remote_name = (status.get("remotes") or ["origin"])[0]
            branch_name = status.get("branch") or "main"
            rc_p, out_p, err_p = run_git_cmd(["push", "-u", remote_name, branch_name], timeout=30)
        if rc_p != 0:
            prefix = "Committed locally, but push failed: " if committed else "Push failed: "
            raise ValueError(f"{prefix}{err_p or out_p}")
        pushed = True

    return {
        "ok": True,
        "committed": committed,
        "pushed": pushed,
        "branch": status.get("branch", ""),
    }


def git_set_remote(url: str, name: str = "origin") -> dict:
    clean_url = str(url or "").strip()
    remote_name = str(name or "origin").strip() or "origin"
    if not clean_url:
        raise ValueError("Remote repository URL is required.")
    status = get_git_status()
    if not status.get("is_repo"):
        raise ValueError(status.get("message", "Current directory is not a Git repository."))
    remotes = status.get("remotes") or []
    if remote_name in remotes:
        rc, out, err = run_git_cmd(["remote", "set-url", remote_name, clean_url], timeout=10)
    else:
        rc, out, err = run_git_cmd(["remote", "add", remote_name, clean_url], timeout=10)
    if rc != 0:
        raise ValueError(err or out or "Failed to configure Git remote.")
    return {"ok": True, "name": remote_name, "url": clean_url}


MAX_CMD_OUTPUT_LINES = 200
MAX_CMD_OUTPUT_CHARS = 20000
ANSI_ESCAPE_RE = re.compile(r"\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])")


def _strip_ansi(text: str) -> str:
    if not text or "\x1b" not in text:
        return text
    return ANSI_ESCAPE_RE.sub("", text)


def _trim_output(text: str) -> tuple[str, bool]:
    truncated = False
    lines = text.splitlines()
    if len(lines) > MAX_CMD_OUTPUT_LINES:
        lines = lines[-MAX_CMD_OUTPUT_LINES:]
        truncated = True
    joined = "\n".join(lines)
    if len(joined) > MAX_CMD_OUTPUT_CHARS:
        joined = joined[-MAX_CMD_OUTPUT_CHARS:]
        truncated = True
    return joined, truncated


def _decode_cmd_bytes(data: bytes | str | None) -> str:
    if not data:
        return ""
    if isinstance(data, str):
        return data
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        pass
    decoded_lines: list[str] = []
    for line in data.splitlines(keepends=True):
        try:
            decoded_lines.append(line.decode("utf-8"))
            continue
        except UnicodeDecodeError:
            pass
        if os.name == "nt":
            m = re.match(rb"^(?:[A-Za-z]:)?[^:\r\n]+:", line)
            if m:
                prefix = line[:m.end()].decode("gb18030", errors="replace")
                rest = line[m.end():]
                try:
                    suffix = rest.decode("utf-8")
                except UnicodeDecodeError:
                    suffix = rest.decode("gb18030", errors="replace")
                decoded_lines.append(prefix + suffix)
                continue
        decoded_lines.append(line.decode("gb18030", errors="replace"))
    return "".join(decoded_lines)


def run_project_command(command: str, timeout: int = 30) -> dict:
    cmd = command.strip()
    if not cmd:
        raise ValueError("Please enter a command to run, e.g. pytest or python -m py_compile side_server.py")
    for pat in DANGEROUS_CMD_PATTERNS:
        if re.search(pat, cmd, flags=re.IGNORECASE):
            raise ValueError(f"Security block: dangerous command pattern rejected -> {cmd}")
    timeout = max(1, min(int(timeout or 30), 120))
    env = {
        **os.environ,
        "PYTHONUTF8": "1",
        "PYTHONIOENCODING": "utf-8",
        "NO_COLOR": "1",
        "FORCE_COLOR": "0",
    }
    kwargs: dict = {
        "cwd": str(ROOT_DIR),
        "shell": True,
        "env": env,
        "capture_output": True,
        "timeout": timeout,
    }
    if os.name == "nt":
        kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW

    t0 = time.monotonic()
    try:
        proc = subprocess.run(cmd, **kwargs)
        duration_ms = int((time.monotonic() - t0) * 1000)
        stdout_str = _strip_ansi(_decode_cmd_bytes(proc.stdout))
        stderr_str = _strip_ansi(_decode_cmd_bytes(proc.stderr))
        parts = []
        if stdout_str and stdout_str.strip():
            parts.append(stdout_str.rstrip())
        if stderr_str and stderr_str.strip():
            if parts:
                parts.append("--- stderr ---")
            parts.append(stderr_str.rstrip())
        merged = "\n".join(parts) if parts else "(no output)"
        trimmed, truncated = _trim_output(merged)
        return {
            "ok": proc.returncode == 0,
            "command": cmd,
            "returncode": proc.returncode,
            "duration_ms": duration_ms,
            "output": trimmed,
            "truncated": truncated,
            "timed_out": False,
        }
    except subprocess.TimeoutExpired as e:
        duration_ms = int((time.monotonic() - t0) * 1000)
        out_str = _strip_ansi(_decode_cmd_bytes(e.stdout))
        err_str = _strip_ansi(_decode_cmd_bytes(e.stderr))
        merged = "\n".join(p for p in [out_str.rstrip(), err_str.rstrip()] if p) or "(no output before timeout)"
        trimmed, truncated = _trim_output(merged)
        return {
            "ok": False,
            "command": cmd,
            "returncode": -1,
            "duration_ms": duration_ms,
            "output": f"[Terminated after {timeout}s timeout]\n{trimmed}",
            "truncated": truncated,
            "timed_out": True,
        }


def read_log_tail(rel_path: str, lines: int = 100) -> dict:
    clean = rel_path.strip().lstrip("/\\").replace("\\", "/")
    if not clean:
        raise ValueError("Please specify a log file path, e.g. /log app.log")
    target = safe_resolve(clean)
    if not target.exists() or not target.is_file():
        raise FileNotFoundError(f"Log file not found: {clean}")
    limit = max(10, min(int(lines or 100), MAX_CMD_OUTPUT_LINES))
    text = target.read_text(encoding="utf-8", errors="replace")
    all_lines = text.splitlines()
    tail_lines = all_lines[-limit:]
    joined, truncated = _trim_output("\n".join(tail_lines))
    return {
        "ok": True,
        "path": target.relative_to(ROOT_DIR).as_posix(),
        "total_lines": len(all_lines),
        "shown_lines": len(tail_lines),
        "output": joined or "(empty file)",
        "truncated": truncated or len(all_lines) > limit,
    }


def list_help_docs() -> list[dict]:
    if not HELPS_DIR.is_dir():
        return []
    docs = []
    for p in sorted(HELPS_DIR.iterdir()):
        if not p.is_file() or p.suffix.lower() not in (".md", ".txt"):
            continue
        title = p.stem
        try:
            for line in p.read_text(encoding="utf-8", errors="replace").splitlines():
                s = line.strip()
                if s.startswith("#"):
                    title = s.lstrip("#").strip() or p.stem
                    break
        except OSError:
            pass
        docs.append({"id": p.stem, "file": p.name, "title": title})
    return docs


def read_help_doc(topic: str = "") -> dict:
    docs = list_help_docs()
    if not docs:
        raise FileNotFoundError("No help documents found in helps/ directory.")
    raw = str(topic or "").strip().lower()
    if raw.endswith(".md"):
        raw = raw[:-3]
    if not raw or raw in ("index", "all", "list"):
        lines = [
            "# Side Coder 内置帮助目录",
            "",
            "在命令面板（Ctrl+/ 或 Ctrl+K）输入 `/help <主题>` 可直接展开对应文档：",
            "",
        ]
        for d in docs:
            lines.append(f"- `/help {d['id']}` — {d['title']} (`helps/{d['file']}`)")
        lines.append("")
        lines.append("---")
        lines.append("")
        first = HELPS_DIR / docs[0]["file"]
        lines.append(first.read_text(encoding="utf-8", errors="replace").strip())
        return {
            "ok": True,
            "topic": docs[0]["id"],
            "title": f"Help Index · {docs[0]['title']}",
            "docs": docs,
            "content": "\n".join(lines),
        }
    matched = None
    for d in docs:
        if d["id"].lower() == raw or d["file"].lower() == raw:
            matched = d
            break
    if matched is None:
        for d in docs:
            if raw in d["id"].lower() or raw in d["title"].lower():
                matched = d
                break
    if matched is None:
        avail = ", ".join(d["id"] for d in docs)
        raise FileNotFoundError(f"Help topic '{topic}' not found. Available topics: {avail}")
    target = (HELPS_DIR / matched["file"]).resolve()
    target.relative_to(HELPS_DIR.resolve())
    text = target.read_text(encoding="utf-8", errors="replace")
    other_topics = " | ".join(f"/help {d['id']}" for d in docs)
    content = f"[可用主题: {other_topics}]\n\n{text.strip()}"
    return {
        "ok": True,
        "topic": matched["id"],
        "title": matched["title"],
        "docs": docs,
        "content": content,
    }


DEV_LOG_MAX_LINES = 400
_DEV_LOCK = threading.Lock()
_DEV_STATE: dict = {
    "proc": None,
    "command": "",
    "started_at": None,
    "exit_code": None,
    "logs": deque(maxlen=DEV_LOG_MAX_LINES),
}


def _kill_proc_tree(proc: subprocess.Popen):
    if proc.poll() is not None:
        return
    try:
        if os.name == "nt":
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                capture_output=True,
                timeout=8,
                creationflags=subprocess.CREATE_NO_WINDOW,
            )
        else:
            os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
            try:
                proc.wait(timeout=3)
            except subprocess.TimeoutExpired:
                os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
    except Exception:
        try:
            proc.kill()
        except Exception:
            pass
    try:
        proc.wait(timeout=3)
    except Exception:
        pass


def _dev_log_reader(proc: subprocess.Popen):
    pipe = proc.stdout
    if pipe is None:
        return
    try:
        for raw_line in iter(pipe.readline, b""):
            if not raw_line:
                break
            text = _strip_ansi(_decode_cmd_bytes(raw_line)).rstrip("\r\n")
            with _DEV_LOCK:
                _DEV_STATE["logs"].append(text)
    except Exception:
        pass
    finally:
        try:
            pipe.close()
        except Exception:
            pass
        rc = proc.poll()
        with _DEV_LOCK:
            if _DEV_STATE["proc"] is proc and rc is not None:
                _DEV_STATE["exit_code"] = rc


def _extract_dev_ports(cmd: str, url: str) -> list[int]:
    ports: list[int] = []
    seen: set[int] = set()

    def _add(raw_val: str | int | None):
        if raw_val is None:
            return
        try:
            p = int(raw_val)
        except (TypeError, ValueError):
            return
        if 1 <= p <= 65535 and p not in seen:
            seen.add(p)
            ports.append(p)

    clean_url = str(url or "").strip()
    if clean_url:
        try:
            parsed = urlparse(clean_url if "://" in clean_url else f"http://{clean_url}")
            if parsed.port:
                _add(parsed.port)
        except Exception:
            pass
        for m in re.finditer(r":(\d{2,5})(?:[/\s?#]|$)", clean_url):
            _add(m.group(1))

    clean_cmd = str(cmd or "").strip()
    if clean_cmd:
        cmd_patterns = [
            r"""(?:--port|-p)(?:\s+|=)["']?(?:(?:\d{1,3}\.){3}\d{1,3}:|localhost:)?(\d{2,5})(?::\d{1,5})?["']?(?=\s|$)""",
            r"""\bPORT=["']?(\d{2,5})["']?(?=\s|$)""",
            r"""(?:127\.0\.0\.1|localhost|0\.0\.0\.0):(\d{2,5})(?::\d{1,5})?(?=\s|["'/]|$)""",
            r"""\bhttp\.server\s+["']?(\d{2,5})["']?(?=\s|$)""",
            r"""\brunserver\s+["']?(?:(?:\d{1,3}\.){3}\d{1,3}:|localhost:)?(\d{2,5})["']?(?=\s|$)""",
        ]
        for pat in cmd_patterns:
            for m in re.finditer(pat, clean_cmd, flags=re.IGNORECASE):
                _add(m.group(1))
    return ports


def get_dev_ports_summary() -> dict:
    registry = load_registry()
    occupied: list[dict] = []
    occupied_ports: set[int] = set()
    seen_pairs: set[tuple[int, str]] = set()
    visited_roots: set[Path] = set()

    def _collect(name: str, root_path: Path | None):
        if root_path is None or not root_path.is_dir():
            return
        resolved = root_path.resolve()
        if resolved in visited_roots:
            return
        visited_roots.add(resolved)
        cfg = load_project_config(resolved)
        cmd_val = str(cfg.get("dev_server_cmd", "") or "").strip()
        url_val = str(cfg.get("dev_server_url", "") or "").strip()
        if not cmd_val and not url_val:
            return
        for p in _extract_dev_ports(cmd_val, url_val):
            occupied_ports.add(p)
            pair = (p, name)
            if pair not in seen_pairs:
                seen_pairs.add(pair)
                occupied.append({"port": p, "project": name})

    for name, info in sorted(registry.items()):
        if not isinstance(info, dict):
            continue
        _collect(name, resolve_registry_root(str(info.get("root", ""))))

    _collect(PROJECT_NAME, ROOT_DIR)
    occupied.sort(key=lambda item: (item["port"], item["project"]))

    next_recommended = None
    for candidate in range(DEV_PORT_RECOMMENDED_START, DEV_PORT_RECOMMENDED_END + 1):
        if candidate not in occupied_ports and is_port_free(candidate, "127.0.0.1"):
            next_recommended = candidate
            break

    return {
        "occupied": occupied,
        "forbidden_from": DEV_PORT_FORBIDDEN_MIN,
        "recommended_range": [DEV_PORT_RECOMMENDED_START, DEV_PORT_RECOMMENDED_END],
        "next_recommended": next_recommended,
    }


def get_dev_server_status() -> dict:
    cfg = load_project_config()
    with _DEV_LOCK:
        proc = _DEV_STATE["proc"]
        running = False
        pid = None
        exit_code = _DEV_STATE["exit_code"]
        if proc is not None:
            rc = proc.poll()
            if rc is None:
                running = True
                pid = proc.pid
                exit_code = None
            else:
                _DEV_STATE["exit_code"] = rc
                exit_code = rc
        log_lines = list(_DEV_STATE["logs"])
        started_at = _DEV_STATE["started_at"]
    cmd_val = str(cfg.get("dev_server_cmd", "")).strip()
    return {
        "running": running,
        "pid": pid,
        "exit_code": exit_code,
        "started_at": started_at,
        "command": cmd_val,
        "url": str(cfg.get("dev_server_url", "")),
        "auto_restart": bool(cfg.get("dev_server_auto_restart", False)),
        "pin_hub": bool(cfg.get("dev_server_pin_hub", False)) and bool(cmd_val),
        "logs": "\n".join(log_lines),
        "log_lines": len(log_lines),
    }


def save_dev_server_config(
    command: str,
    url: str,
    auto_restart: bool,
    pin_hub: bool | None = None,
) -> dict:
    clean_cmd = command.strip()
    updates = {
        "dev_server_cmd": clean_cmd,
        "dev_server_url": url.strip(),
        "dev_server_auto_restart": bool(auto_restart),
    }
    if not clean_cmd:
        updates["dev_server_pin_hub"] = False
    elif pin_hub is not None:
        updates["dev_server_pin_hub"] = bool(pin_hub)
    save_project_config(updates)
    return get_dev_server_status()


def stop_dev_server() -> dict:
    with _DEV_LOCK:
        proc = _DEV_STATE["proc"]
        _DEV_STATE["proc"] = None
    if proc is not None:
        _kill_proc_tree(proc)
        with _DEV_LOCK:
            _DEV_STATE["exit_code"] = proc.poll()
            _DEV_STATE["logs"].append(f"[Side Coder] Dev server stopped ({datetime.now().strftime('%H:%M:%S')})")
    return get_dev_server_status()


def start_dev_server(
    command: str | None = None,
    url: str | None = None,
    auto_restart: bool | None = None,
    pin_hub: bool | None = None,
) -> dict:
    cfg = load_project_config()
    updates: dict = {}
    if command is not None:
        updates["dev_server_cmd"] = command.strip()
    if url is not None:
        updates["dev_server_url"] = url.strip()
    if auto_restart is not None:
        updates["dev_server_auto_restart"] = bool(auto_restart)
    if pin_hub is not None:
        updates["dev_server_pin_hub"] = bool(pin_hub)
    if updates:
        cfg = save_project_config(updates)

    cmd = str(cfg.get("dev_server_cmd", "")).strip()
    if not cmd:
        raise ValueError("Please set a dev server start command first.")
    for pat in DANGEROUS_CMD_PATTERNS:
        if re.search(pat, cmd, flags=re.IGNORECASE):
            raise ValueError(f"Security block: dangerous command pattern rejected -> {cmd}")

    stop_dev_server()

    env = {
        **os.environ,
        "PYTHONUTF8": "1",
        "PYTHONIOENCODING": "utf-8",
        "PYTHONUNBUFFERED": "1",
        "NO_COLOR": "1",
        "FORCE_COLOR": "0",
    }
    kwargs: dict = {
        "cwd": str(ROOT_DIR),
        "shell": True,
        "env": env,
        "stdin": subprocess.DEVNULL,
        "stdout": subprocess.PIPE,
        "stderr": subprocess.STDOUT,
    }
    if os.name == "nt":
        kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        kwargs["start_new_session"] = True

    proc = subprocess.Popen(cmd, **kwargs)
    now_str = datetime.now().strftime("%H:%M:%S")
    with _DEV_LOCK:
        _DEV_STATE["proc"] = proc
        _DEV_STATE["command"] = cmd
        _DEV_STATE["started_at"] = now_str
        _DEV_STATE["exit_code"] = None
        _DEV_STATE["logs"].clear()
        _DEV_STATE["logs"].append(f"[Side Coder] Started ({now_str}): {cmd}")

    threading.Thread(target=_dev_log_reader, args=(proc,), daemon=True).start()
    time.sleep(0.25)
    return get_dev_server_status()


def restart_dev_server(only_if_running: bool = False) -> dict:
    status = get_dev_server_status()
    if only_if_running and not status["running"]:
        return {"restarted": False, **status}
    new_status = start_dev_server()
    return {"restarted": True, **new_status}


def clear_dev_server_logs() -> dict:
    with _DEV_LOCK:
        _DEV_STATE["logs"].clear()
    return get_dev_server_status()


def read_system_clipboard() -> str:
    """零依赖读取系统剪贴板纯文本，失败时静默返回空字符串。"""
    if os.name == "nt":
        try:
            import ctypes
            user32 = ctypes.windll.user32
            kernel32 = ctypes.windll.kernel32
            user32.OpenClipboard.argtypes = [ctypes.c_void_p]
            user32.OpenClipboard.restype = ctypes.c_int
            user32.IsClipboardFormatAvailable.argtypes = [ctypes.c_uint]
            user32.IsClipboardFormatAvailable.restype = ctypes.c_int
            user32.GetClipboardData.argtypes = [ctypes.c_uint]
            user32.GetClipboardData.restype = ctypes.c_void_p
            user32.CloseClipboard.argtypes = []
            user32.CloseClipboard.restype = ctypes.c_int
            kernel32.GlobalLock.argtypes = [ctypes.c_void_p]
            kernel32.GlobalLock.restype = ctypes.c_void_p
            kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]
            kernel32.GlobalUnlock.restype = ctypes.c_int

            cf_unicode_text = 13
            if not user32.IsClipboardFormatAvailable(cf_unicode_text):
                return ""
            if not user32.OpenClipboard(None):
                return ""
            try:
                handle = user32.GetClipboardData(cf_unicode_text)
                if not handle:
                    return ""
                ptr = kernel32.GlobalLock(handle)
                if not ptr:
                    return ""
                try:
                    return ctypes.wstring_at(ptr) or ""
                finally:
                    kernel32.GlobalUnlock(handle)
            finally:
                user32.CloseClipboard()
        except Exception:
            return ""
    if sys.platform == "darwin":
        try:
            proc = subprocess.run(
                ["pbpaste"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=1.0,
            )
            return proc.stdout if proc.returncode == 0 else ""
        except Exception:
            return ""
    for cmd in (["wl-paste", "--no-newline"], ["xclip", "-o", "-selection", "clipboard"], ["xsel", "--clipboard", "--output"]):
        try:
            proc = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=1.0,
            )
            if proc.returncode == 0:
                return proc.stdout
        except Exception:
            continue
    return ""


def get_clipboard_sequence_number() -> str:
    """Windows 下读取系统剪贴板序列号（每次复制递增），其他平台返回空字符串。"""
    if os.name == "nt":
        try:
            import ctypes
            user32 = ctypes.windll.user32
            user32.GetClipboardSequenceNumber.argtypes = []
            user32.GetClipboardSequenceNumber.restype = ctypes.c_uint
            seq = user32.GetClipboardSequenceNumber()
            return str(seq) if seq else ""
        except Exception:
            return ""
    return ""


def get_current_clipboard_hash() -> str:
    """计算当前系统剪贴板哈希，与 inspect_clipboard_for_project 保持一致。"""
    seq = get_clipboard_sequence_number()
    text = read_system_clipboard()
    if not text or len(text) > 1024 * 1024:
        return ""
    text_hash = hashlib.sha256(text.encode("utf-8", errors="replace")).hexdigest()[:16]
    return f"{seq}:{text_hash}" if seq else text_hash


def write_system_clipboard(text: str, expected_hash: str = "") -> dict:
    """零依赖写入系统剪贴板纯文本，并返回写入后的剪贴板哈希供前端静默去重。"""
    if expected_hash:
        cur_hash = get_current_clipboard_hash()
        if cur_hash != expected_hash:
            return {"ok": False, "skipped": True, "reason": "clipboard_changed", "hash": cur_hash}

    content = str(text or "")
    ok = False
    if os.name == "nt":
        try:
            import ctypes
            user32 = ctypes.windll.user32
            kernel32 = ctypes.windll.kernel32
            user32.OpenClipboard.argtypes = [ctypes.c_void_p]
            user32.OpenClipboard.restype = ctypes.c_int
            user32.EmptyClipboard.argtypes = []
            user32.EmptyClipboard.restype = ctypes.c_int
            user32.SetClipboardData.argtypes = [ctypes.c_uint, ctypes.c_void_p]
            user32.SetClipboardData.restype = ctypes.c_void_p
            user32.CloseClipboard.argtypes = []
            user32.CloseClipboard.restype = ctypes.c_int
            kernel32.GlobalAlloc.argtypes = [ctypes.c_uint, ctypes.c_size_t]
            kernel32.GlobalAlloc.restype = ctypes.c_void_p
            kernel32.GlobalLock.argtypes = [ctypes.c_void_p]
            kernel32.GlobalLock.restype = ctypes.c_void_p
            kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]
            kernel32.GlobalUnlock.restype = ctypes.c_int
            kernel32.GlobalFree.argtypes = [ctypes.c_void_p]
            kernel32.GlobalFree.restype = ctypes.c_void_p

            gmem_moveable = 0x0002
            cf_unicode_text = 13
            raw_bytes = content.encode("utf-16-le") + b"\x00\x00"
            h_mem = kernel32.GlobalAlloc(gmem_moveable, len(raw_bytes))
            if h_mem:
                ptr = kernel32.GlobalLock(h_mem)
                if ptr:
                    ctypes.memmove(ptr, raw_bytes, len(raw_bytes))
                    kernel32.GlobalUnlock(h_mem)
                    if user32.OpenClipboard(None):
                        try:
                            user32.EmptyClipboard()
                            if user32.SetClipboardData(cf_unicode_text, h_mem):
                                ok = True
                                h_mem = None
                        finally:
                            user32.CloseClipboard()
                if h_mem:
                    kernel32.GlobalFree(h_mem)
        except Exception:
            ok = False
    elif sys.platform == "darwin":
        try:
            proc = subprocess.run(
                ["pbcopy"],
                input=content,
                text=True,
                encoding="utf-8",
                timeout=1.5,
            )
            ok = proc.returncode == 0
        except Exception:
            ok = False
    else:
        for cmd in (["wl-copy"], ["xclip", "-selection", "clipboard"], ["xsel", "--clipboard", "--input"]):
            try:
                proc = subprocess.run(
                    cmd,
                    input=content,
                    text=True,
                    encoding="utf-8",
                    timeout=1.5,
                )
                if proc.returncode == 0:
                    ok = True
                    break
            except Exception:
                continue

    seq = get_clipboard_sequence_number()
    text_hash = hashlib.sha256(content.encode("utf-8", errors="replace")).hexdigest()[:16] if content else ""
    clip_hash = f"{seq}:{text_hash}" if (seq and text_hash) else text_hash
    return {"ok": ok, "hash": clip_hash}


def inspect_clipboard_for_project(last_hash: str = "") -> dict:
    seq = get_clipboard_sequence_number()
    text = read_system_clipboard()
    if not text or len(text) > 1024 * 1024:
        return {"changed": bool(last_hash), "hash": "", "kind": "none"}

    text_hash = hashlib.sha256(text.encode("utf-8", errors="replace")).hexdigest()[:16]
    clip_hash = f"{seq}:{text_hash}" if seq else text_hash
    if last_hash and clip_hash == last_hash:
        return {"changed": False, "hash": clip_hash}

    clean = text.replace("\r\n", "\n").strip()
    clean = re.sub(r"^`{3,}[a-zA-Z0-9_-]*\n", "", clean)
    clean = re.sub(r"\n`{3,}$", "", clean)

    proj_match = re.search(r"^PROJECT:\s*(.+)$", clean, flags=re.MULTILINE)
    declared_project = proj_match.group(1).strip() if proj_match else ""
    if not declared_project or declared_project != PROJECT_NAME:
        return {"changed": True, "hash": clip_hash, "kind": "none"}

    file_matches = re.findall(r"^(?:===+\s*)?FILE:\s*(.+?)(?:\s*===+)?\s*$", clean, flags=re.MULTILINE)
    mode_match = re.search(r"^MODE:\s*(PATCH|FULL|DELETE)\s*$", clean, flags=re.MULTILINE | re.IGNORECASE)
    if file_matches and mode_match:
        if is_project_readonly():
            return {"changed": True, "hash": clip_hash, "kind": "none"}
        return {
            "changed": True,
            "hash": clip_hash,
            "kind": "patch",
            "count": len(file_matches),
            "project": declared_project,
            "text": text,
        }

    sel_match = re.search(r"^(SELECT_ADD|SELECT):(.*)$", clean, flags=re.MULTILINE | re.IGNORECASE)
    if sel_match:
        tail_lines = clean[sel_match.start():].splitlines()
        count = 0
        first_tail = sel_match.group(2).strip()
        if first_tail and not first_tail.startswith(("（", "(")):
            count += 1
        for line in tail_lines[1:]:
            s = line.strip()
            if not s:
                continue
            if s.startswith("```"):
                break
            count += 1
        if count > 0:
            return {
                "changed": True,
                "hash": clip_hash,
                "kind": "select",
                "count": count,
                "project": declared_project,
                "text": text,
            }

    return {"changed": True, "hash": clip_hash, "kind": "none"}


class CodeDeskHandler(BaseHTTPRequestHandler):
    def _send_json(self, obj: dict, status: int = 200):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _send_static(self, rel_name: str):
        target = (STATIC_DIR / rel_name.lstrip("/")).resolve()
        try:
            target.relative_to(STATIC_DIR)
        except ValueError:
            self.send_error(403)
            return
        if not target.is_file():
            self.send_error(404, f"Static file not found: {rel_name}")
            return
        data = target.read_bytes()
        if rel_name.lstrip("/") == "index.html":
            html = data.decode("utf-8", errors="replace")
            i18n_boot = get_i18n_boot_payload(ROOT_DIR)
            boot_json = json.dumps(i18n_boot, ensure_ascii=False).replace("</", "<\\/")
            token_script = (
                f"<script>window.__CODE_DESK_TOKEN__ = {json.dumps(SESSION_TOKEN)};"
                f"window.__CODE_DESK_I18N_BOOT__ = {boot_json};</script></head>"
            )
            if "</head>" in html:
                html = html.replace("</head>", token_script, 1)
            data = html.encode("utf-8")
        ctype = CONTENT_TYPES.get(target.suffix.lower(), "application/octet-stream")
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _verify_post_security(self, path: str) -> str | None:
        origin = self.headers.get("Origin", "").strip()
        if origin:
            o = urlparse(origin)
            if o.hostname not in ("127.0.0.1", "localhost"):
                return "Cross-origin request rejected: Origin is not localhost."
        token = self.headers.get("X-CodeDesk-Token", "").strip()
        if path == "/api/shutdown" and not origin and not token:
            return None
        if token != SESSION_TOKEN:
            return "Session token verification failed. Please refresh the page and retry."
        return None

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length).decode("utf-8") if length else "{}"
        return json.loads(raw)

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/":
            self._send_static("index.html")
            return

        if parsed.path.startswith("/static/"):
            self._send_static(parsed.path[len("/static/"):])
            return

        if parsed.path == "/api/meta":
            cfg = load_project_config()
            dev_status = get_dev_server_status()
            hub_settings = load_hub_settings()
            theme_info = get_project_theme_info(ROOT_DIR, PROJECT_NAME)
            self._send_json({
                "version": VERSION,
                "project": PROJECT_NAME,
                "project_version": theme_info["version"],
                "root": str(ROOT_DIR),
                "readonly": bool(READONLY_MODE or theme_info.get("readonly", False)),
                "theme_enabled": bool(hub_settings.get("theme_enabled", True)),
                "theme": theme_info["theme"],
                "depth": theme_info["depth"],
                "lang": str(hub_settings.get("lang", "auto") or "auto"),
                "lang_trial_dismissed": bool(hub_settings.get("lang_trial_dismissed", False)),
                "custom_ai_rules_global": str(hub_settings.get("custom_ai_rules", "") or ""),
                "custom_ai_rules_project": str(cfg.get("custom_ai_rules", "") or ""),
                "auto_test_enabled": bool(cfg.get("auto_test_enabled", False)),
                "auto_test_cmd": str(cfg.get("auto_test_cmd", "")),
                "dev_server_cmd": dev_status["command"],
                "dev_server_url": dev_status["url"],
                "dev_server_auto_restart": dev_status["auto_restart"],
                "dev_server_pin_hub": dev_status["pin_hub"],
                "dev_server_running": dev_status["running"],
                "recent_changes": get_recent_changes(),
                "dev_ports": get_dev_ports_summary(),
            })
            return

        if parsed.path == "/api/dev/ports":
            self._send_json(get_dev_ports_summary())
            return

        if parsed.path == "/api/recent-changes":
            self._send_json({"items": get_recent_changes()})
            return

        if parsed.path == "/api/files":
            files, dirs, mtimes = list_project_entries_with_mtime()
            self._send_json({
                "files": files,
                "dirs": dirs,
                "mtimes": mtimes,
                "git_status": get_git_file_status_map(),
            })
            return
        if parsed.path == "/api/trash":
            self._send_json({"items": list_trash_items()})
            return
        if parsed.path == "/api/help":
            qs = parse_qs(parsed.query)
            topic = qs.get("topic", [""])[0]
            try:
                self._send_json(read_help_doc(topic))
            except Exception as e:
                self._send_json({"error": str(e)}, status=400)
            return

        if parsed.path == "/api/dev/status":
            self._send_json(get_dev_server_status())
            return
        if parsed.path == "/api/clipboard":
            sec_err = self._verify_post_security(parsed.path)
            if sec_err:
                self._send_json({"error": sec_err}, status=403)
                return
            qs = parse_qs(parsed.query)
            last_hash = qs.get("last_hash", [""])[0]
            self._send_json(inspect_clipboard_for_project(last_hash))
            return
        if parsed.path == "/api/projects":
            registry = load_registry()
            items = []
            for name, info in sorted(registry.items()):
                root_str = str(info.get("root", ""))
                port = info.get("port", "")
                is_cur = False
                if root_str:
                    try:
                        is_cur = Path(root_str).resolve() == ROOT_DIR
                    except Exception:
                        is_cur = False
                items.append({
                    "name": name,
                    "root": root_str,
                    "port": port,
                    "url": f"http://127.0.0.1:{port}" if port else "",
                    "is_current": is_cur,
                })
            self._send_json({"projects": items})
            return
        if parsed.path == "/api/git/status":
            try:
                self._send_json(get_git_status())
            except Exception as e:
                self._send_json({"error": str(e)}, status=400)
            return

        if parsed.path.startswith("/preview/"):
            rel = unquote(parsed.path[len("/preview/"):])
            try:
                target = safe_resolve(rel)
                if target.is_dir():
                    idx_file = (target / "index.html").resolve()
                    idx_file.relative_to(ROOT_DIR)
                    if idx_file.is_file():
                        target = idx_file
                if not target.is_file():
                    self.send_error(404, f"File not found: {rel}")
                    return
                final_rel = target.relative_to(ROOT_DIR).as_posix()
                parts = final_rel.split("/")
                if (
                    is_sensitive_file(final_rel)
                    or _is_tool_internal_path(final_rel)
                    or any(p in IGNORE_DIRS for p in parts[:-1])
                    or parts[-1] in IGNORE_FILES
                ):
                    self.send_error(403, "Blocked reading restricted or internal file")
                    return
                suffix = target.suffix.lower()
                if suffix not in PREVIEW_ALLOWED_SUFFIXES:
                    self.send_error(403, f"File type not allowed in preview: {suffix or '(none)'}")
                    return
                if target.stat().st_size > MAX_PREVIEW_FILE_SIZE:
                    self.send_error(413, "Preview file too large (max 10MB)")
                    return
                data = target.read_bytes()
                ctype = CONTENT_TYPES.get(suffix)
                if not ctype:
                    guessed, _ = mimetypes.guess_type(str(target))
                    ctype = guessed or "application/octet-stream"
                    if ctype.startswith("text/") and "charset=" not in ctype:
                        ctype += "; charset=utf-8"
                self.send_response(200)
                self.send_header("Content-Type", ctype)
                self.send_header("Cache-Control", "no-store")
                self.send_header("X-Content-Type-Options", "nosniff")
                if suffix in PREVIEW_HTML_SUFFIXES:
                    self.send_header("Content-Security-Policy", "sandbox allow-scripts allow-forms")
                elif suffix in PREVIEW_STRICT_SANDBOX_SUFFIXES:
                    self.send_header(
                        "Content-Security-Policy",
                        "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
                    )
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            except Exception as e:
                self.send_error(400, str(e))
            return

        if parsed.path == "/api/raw":
            qs = parse_qs(parsed.query)
            rel = qs.get("path", [""])[0]
            try:
                if is_sensitive_file(rel):
                    self.send_error(403, "Blocked reading sensitive file")
                    return
                target = safe_resolve(rel)
                if not target.is_file():
                    self.send_error(404, f"File not found: {rel}")
                    return
                suffix = target.suffix.lower()
                if suffix not in (IMAGE_LIST_SUFFIXES | {".svg"}):
                    self.send_error(403, "Only image files are served via /api/raw")
                    return
                if target.stat().st_size > MAX_IMAGE_LIST_SIZE:
                    self.send_error(413, "Image file too large")
                    return
                data = target.read_bytes()
                ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
                if suffix == ".webp":
                    ctype = "image/webp"
                elif suffix == ".svg":
                    ctype = "image/svg+xml"
                self.send_response(200)
                self.send_header("Content-Type", ctype)
                self.send_header("Cache-Control", "no-store")
                self.send_header("X-Content-Type-Options", "nosniff")
                if suffix in PREVIEW_STRICT_SANDBOX_SUFFIXES:
                    self.send_header(
                        "Content-Security-Policy",
                        "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
                    )
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            except Exception as e:
                self.send_error(400, str(e))
            return

        if parsed.path == "/api/file":
            qs = parse_qs(parsed.query)
            rel = qs.get("path", [""])[0]
            try:
                target = safe_resolve(rel)
                content = read_text_file(rel)
                payload = {"path": rel, "content": content, "base_hash": calc_file_hash(target)}
                if target.is_file() and target.suffix.lower() in IMAGE_LIST_SUFFIXES:
                    st_size = target.stat().st_size
                    payload["is_image"] = True
                    payload["size_bytes"] = st_size
                    payload["size_label"] = _format_size(st_size)
                self._send_json(payload)
            except Exception as e:
                self._send_json({"error": str(e)}, status=400)
            return

        self.send_error(404)

    def do_POST(self):
        parsed = urlparse(self.path)
        sec_err = self._verify_post_security(parsed.path)
        if sec_err:
            self._send_json({"error": sec_err}, status=403)
            return
        readonly_blocked = {
            "/api/apply",
            "/api/undo",
            "/api/create",
            "/api/rename",
            "/api/delete",
            "/api/trash/restore",
            "/api/trash/empty",
            "/api/git/commit",
            "/api/git/remote",
            "/api/git/gitignore",
            "/api/git/identity",
            "/api/lang/init-project",
            "/api/lang/promote",
            "/api/run",
            "/api/export",
            "/api/auto-test",
            "/api/dev/config",
            "/api/dev/start",
            "/api/dev/restart",
        }
        if (parsed.path in readonly_blocked or parsed.path == "/api/recent-changes/clear") and is_project_readonly():
            self._send_json(
                {"error": "Project is in read-only mode; file modifications are disabled."},
                status=403,
            )
            return
        try:
            payload = self._read_json()
            if parsed.path == "/api/preview":
                res = preview_operations(payload.get("raw_text", ""))
                self._send_json(res)
                return
            if parsed.path == "/api/apply":
                declared_project = str(payload.get("project", "") or "").strip()
                if declared_project and declared_project != PROJECT_NAME:
                    raise ValueError(
                        f"Project mismatch! Patch declares '{declared_project}', "
                        f"but current workspace is '{PROJECT_NAME}'."
                    )
                res = backup_and_write(
                    payload.get("changes", []),
                    summary=str(payload.get("summary", "") or ""),
                    source=str(payload.get("source", "patch") or "patch"),
                )
                self._send_json(res)
                return

            if parsed.path == "/api/recent-changes/clear":
                clear_recent_changes()
                self._send_json({"ok": True, "items": []})
                return
            if parsed.path == "/api/undo":
                res = undo_last_change(force=bool(payload.get("force", False)))
                self._send_json(res)
                return
            if parsed.path == "/api/export":
                res = export_project_zip()
                self._send_json(res)
                return
            if parsed.path == "/api/create":
                res = create_project_entry(payload.get("type", ""), payload.get("path", ""))
                self._send_json(res)
                return
            if parsed.path == "/api/rename":
                res = rename_project_entry(payload.get("old_path", ""), payload.get("new_path", ""))
                self._send_json(res)
                return
            if parsed.path == "/api/delete":
                res = delete_project_entry(payload.get("path", ""))
                self._send_json(res)
                return
            if parsed.path == "/api/trash/restore":
                res = restore_trash_item(payload.get("id", ""))
                self._send_json(res)
                return
            if parsed.path == "/api/trash/empty":
                res = empty_trash(payload.get("id"))
                self._send_json(res)
                return
            if parsed.path == "/api/git/commit":
                res = git_commit_and_push(
                    payload.get("message", ""),
                    bool(payload.get("push", False)),
                    payload.get("files"),
                )
                self._send_json(res)
                return
            if parsed.path == "/api/git/remote":
                res = git_set_remote(
                    payload.get("url", ""),
                    payload.get("name", "origin"),
                )
                self._send_json(res)
                return
            if parsed.path == "/api/git/gitignore":
                res = git_ensure_gitignore()
                self._send_json(res)
                return
            if parsed.path == "/api/git/identity":
                res = git_set_identity(
                    payload.get("name", ""),
                    payload.get("email", ""),
                )
                self._send_json(res)
                return
            if parsed.path == "/api/lang":
                raw_lang = str(payload.get("lang", "auto") or "auto").strip().lower()
                valid_codes = (
                    {"auto"}
                    | {item["code"] for item in list_builtin_locales()}
                    | {item["code"] for item in list_global_locales()}
                )
                if raw_lang not in valid_codes:
                    raw_lang = "auto"
                settings = save_hub_settings({"lang": raw_lang})
                self._send_json({"ok": True, "lang": settings.get("lang", "auto")})
                return
            if parsed.path == "/api/lang/dismiss-trial":
                dismissed = bool(payload.get("dismissed", True))
                settings = save_hub_settings({"lang_trial_dismissed": dismissed})
                self._send_json({"ok": True, "lang_trial_dismissed": bool(settings.get("lang_trial_dismissed", False))})
                return
            if parsed.path == "/api/custom-rules":
                scope = str(payload.get("scope", "project") or "project").strip().lower()
                clear_proj = bool(payload.get("clear_project", False))
                if (scope != "global" or clear_proj) and is_project_readonly():
                    self._send_json(
                        {"error": "Project is in read-only mode; project-level settings cannot be written."},
                        status=403,
                    )
                    return
                res = save_custom_ai_rules(
                    scope=scope,
                    text=str(payload.get("text", "")),
                    mode=str(payload.get("mode", "replace") or "replace"),
                    clear_project=clear_proj,
                )
                self._send_json(res)
                return
            if parsed.path == "/api/lang/init-project":
                res = init_project_lang_file(
                    payload.get("messages") or {},
                    str(payload.get("code", "")),
                    str(payload.get("name", "")),
                    overwrite=bool(payload.get("overwrite", False)),
                )
                self._send_json(res)
                return
            if parsed.path == "/api/lang/promote":
                res = promote_project_lang_to_global(
                    delete_project_file=bool(payload.get("delete_project_file", True)),
                    overwrite=bool(payload.get("overwrite", False)),
                )
                self._send_json(res)
                return

            if parsed.path == "/api/auto-test":
                enabled = bool(payload.get("enabled", False))
                cmd = str(payload.get("command", "")).strip()
                if enabled and not cmd:
                    raise ValueError("Please set a test command before enabling auto-test.")
                cfg = save_project_config({
                    "auto_test_enabled": enabled,
                    "auto_test_cmd": cmd,
                })
                self._send_json({
                    "ok": True,
                    "auto_test_enabled": bool(cfg.get("auto_test_enabled", False)),
                    "auto_test_cmd": str(cfg.get("auto_test_cmd", "")),
                })
                return
            if parsed.path == "/api/run":
                res = run_project_command(
                    payload.get("command", ""),
                    int(payload.get("timeout", 30) or 30),
                )
                self._send_json(res)
                return
            if parsed.path == "/api/log":
                res = read_log_tail(
                    payload.get("path", ""),
                    int(payload.get("lines", 100) or 100),
                )
                self._send_json(res)
                return

            if parsed.path == "/api/dev/config":
                res = save_dev_server_config(
                    str(payload.get("command", "")),
                    str(payload.get("url", "")),
                    bool(payload.get("auto_restart", False)),
                    bool(payload.get("pin_hub", False)) if "pin_hub" in payload else None,
                )
                self._send_json(res)
                return

            if parsed.path == "/api/dev/start":
                res = start_dev_server(
                    payload.get("command") if "command" in payload else None,
                    payload.get("url") if "url" in payload else None,
                    payload.get("auto_restart") if "auto_restart" in payload else None,
                    bool(payload.get("pin_hub", False)) if "pin_hub" in payload else None,
                )
                self._send_json(res)
                return

            if parsed.path == "/api/dev/stop":
                self._send_json(stop_dev_server())
                return

            if parsed.path == "/api/dev/restart":
                res = restart_dev_server(only_if_running=bool(payload.get("only_if_running", False)))
                self._send_json(res)
                return

            if parsed.path == "/api/dev/logs/clear":
                self._send_json(clear_dev_server_logs())
                return
            if parsed.path == "/api/projects/remove":
                name = str(payload.get("name", "")).strip()
                if not name:
                    raise ValueError("Please specify the project name to remove.")
                registry = load_registry()
                if name not in registry:
                    raise ValueError(f"Project '{name}' not found in registry.")
                registry.pop(name, None)
                save_registry(registry)
                self._send_json({"ok": True, "removed": name})
                return
            if parsed.path == "/api/clipboard/write":
                res = write_system_clipboard(
                    str(payload.get("text", "")),
                    expected_hash=str(payload.get("expected_hash", "") or ""),
                )
                self._send_json(res)
                return

            if parsed.path == "/api/shutdown":
                self._send_json({"ok": True, "message": "Side Coder is stopping..."})
                def _graceful_stop():
                    stop_dev_server()
                    self.server.shutdown()
                threading.Thread(target=_graceful_stop, daemon=True).start()
                return
            self.send_error(404)
        except Exception as e:
            self._send_json({"error": str(e)}, status=400)

    def log_message(self, format, *args):
        pass


def is_hub_running(port: int, host: str = "127.0.0.1") -> bool:
    try:
        with urlopen(f"http://{host}:{port}/api/hub/meta", timeout=0.5) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return data.get("mode") == "hub"
    except Exception:
        return False


def launch_hub_in_background(port: int, host: str = "127.0.0.1") -> bool:
    py_exe = Path(sys.executable)
    if os.name == "nt":
        pyw = py_exe.with_name("pythonw.exe")
        if pyw.exists():
            py_exe = pyw
    cmd = [
        str(py_exe),
        str(Path(__file__).resolve()),
        "--hub",
        "--port", str(port),
        "--no-open",
    ]
    kwargs: dict = {
        "stdin": subprocess.DEVNULL,
        "stdout": subprocess.DEVNULL,
        "stderr": subprocess.DEVNULL,
        "close_fds": True,
    }
    if os.name == "nt":
        kwargs["creationflags"] = (
            subprocess.DETACHED_PROCESS
            | subprocess.CREATE_NEW_PROCESS_GROUP
            | subprocess.CREATE_NO_WINDOW
        )
    else:
        kwargs["start_new_session"] = True
    subprocess.Popen(cmd, **kwargs)
    for _ in range(30):
        if is_hub_running(port, host):
            return True
        time.sleep(0.15)
    return False


_HUB_APPS_LOCK = threading.Lock()
_HUB_APPS: dict[str, dict] = {}


def _is_hub_app_running(name: str) -> bool:
    with _HUB_APPS_LOCK:
        entry = _HUB_APPS.get(name)
        if not entry:
            return False
        proc = entry.get("proc")
        if proc is not None and proc.poll() is None:
            return True
        _HUB_APPS.pop(name, None)
        return False


def hub_start_app(name: str) -> dict:
    alias = str(name or "").strip()
    registry = load_registry()
    if alias not in registry:
        raise ValueError(f"Project '{alias}' not found in registry.")
    info = registry[alias]
    root_dir = resolve_registry_root(str(info.get("root", "")))
    if not root_dir or not root_dir.is_dir():
        raise ValueError(f"Project directory does not exist: {root_dir or info.get('root', '')}")
    cfg = load_project_config(root_dir)
    cmd = str(cfg.get("dev_server_cmd", "") or "").strip()
    url = str(cfg.get("dev_server_url", "") or "").strip()
    if not cmd:
        raise ValueError(f"No dev server command configured for '{alias}'.")
    for pat in DANGEROUS_CMD_PATTERNS:
        if re.search(pat, cmd, flags=re.IGNORECASE):
            raise ValueError(f"Security block: dangerous command pattern rejected -> {cmd}")

    if _is_hub_app_running(alias):
        return {"ok": True, "name": alias, "url": url, "already_running": True}

    probed = _probe_project_entry(alias, info)
    if probed.get("dev_running"):
        return {"ok": True, "name": alias, "url": probed.get("dev_url") or url, "already_running": True}

    env = {**os.environ, "PYTHONUTF8": "1", "PYTHONIOENCODING": "utf-8", "PYTHONUNBUFFERED": "1"}
    kwargs: dict = {
        "cwd": str(root_dir),
        "shell": True,
        "env": env,
        "stdin": subprocess.DEVNULL,
        "stdout": subprocess.DEVNULL,
        "stderr": subprocess.DEVNULL,
    }
    if os.name == "nt":
        kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        kwargs["start_new_session"] = True

    proc = subprocess.Popen(cmd, **kwargs)
    with _HUB_APPS_LOCK:
        _HUB_APPS[alias] = {"proc": proc, "cmd": cmd, "url": url}
    time.sleep(0.25)
    if proc.poll() is not None:
        with _HUB_APPS_LOCK:
            _HUB_APPS.pop(alias, None)
        raise RuntimeError(f"App '{alias}' exited immediately (code {proc.returncode}). Open workbench to check logs.")
    return {"ok": True, "name": alias, "url": url, "already_running": False}


def hub_stop_app(name: str) -> dict:
    alias = str(name or "").strip()
    proc = None
    with _HUB_APPS_LOCK:
        entry = _HUB_APPS.pop(alias, None)
        if entry:
            proc = entry.get("proc")
    if proc is not None:
        _kill_proc_tree(proc)
        return {"ok": True, "name": alias, "stopped": True}
    return {"ok": True, "name": alias, "stopped": False}


def hub_stop_all_apps() -> list[str]:
    with _HUB_APPS_LOCK:
        items = list(_HUB_APPS.items())
        _HUB_APPS.clear()
    stopped = []
    for name, entry in items:
        proc = entry.get("proc")
        if proc is not None and proc.poll() is None:
            _kill_proc_tree(proc)
            stopped.append(name)
    return stopped


def hub_unpin_app(name: str) -> dict:
    alias = str(name or "").strip()
    registry = load_registry()
    if alias not in registry:
        raise ValueError(f"Project '{alias}' not found in registry.")
    hub_stop_app(alias)
    info = registry[alias]
    root_dir = resolve_registry_root(str(info.get("root", "")))
    if root_dir and root_dir.is_dir():
        save_project_config({"dev_server_pin_hub": False}, root_dir)
    return {"ok": True, "name": alias}


def _probe_project_entry(name: str, info: dict) -> dict:
    root_str = str(info.get("root", "")).strip()
    port = int(info.get("port", 0) or 0)
    root_path = resolve_registry_root(root_str)
    exists = bool(root_path and root_path.is_dir())
    running = False
    dev_running = False
    dev_url = ""
    cfg = load_project_config(root_path) if (exists and root_path is not None) else {}
    pin_hub = bool(cfg.get("dev_server_pin_hub", False))
    app_cmd = str(cfg.get("dev_server_cmd", "") or "").strip()
    app_url = str(cfg.get("dev_server_url", "") or "").strip()
    if port and exists and root_path is not None:
        try:
            with urlopen(f"http://127.0.0.1:{port}/api/meta", timeout=0.35) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                if Path(data.get("root", "")).resolve() == root_path:
                    running = True
                    dev_running = bool(data.get("dev_server_running", False))
                    dev_url = str(data.get("dev_server_url", "") or "")
        except Exception:
            running = False
    hub_app_running = _is_hub_app_running(name)
    app_running = hub_app_running or dev_running
    depth = str(info.get("depth", "light") or "light").strip()
    if depth not in VALID_THEME_DEPTHS:
        depth = "light"
    return {
        "name": name,
        "root": root_str,
        "port": port,
        "version": normalize_project_version(info.get("version")),
        "description": str(info.get("description", "") or "").strip(),
        "readonly": bool(info.get("readonly", False)),
        "theme": str(info.get("theme", "") or "").strip(),
        "depth": depth,
        "url": f"http://127.0.0.1:{port}" if port else "",
        "exists": exists,
        "running": running,
        "dev_running": dev_running,
        "dev_url": dev_url,
        "pin_hub": pin_hub,
        "app_cmd": app_cmd,
        "app_url": dev_url or app_url,
        "app_running": app_running,
        "app_managed_by_hub": hub_app_running,
    }


def list_hub_projects() -> list[dict]:
    registry = load_registry()
    if not registry:
        return []
    entries = list(reversed(list(registry.items())))
    with ThreadPoolExecutor(max_workers=min(8, len(entries))) as pool:
        results = list(pool.map(lambda kv: _probe_project_entry(kv[0], kv[1]), entries))
    return results


def _excluded_ports_for(registry: dict, alias: str, root_dir: Path) -> set[int]:
    excluded: set[int] = set()
    for k, v in registry.items():
        if not v.get("port"):
            continue
        if alias and k == alias:
            continue
        reg_root = v.get("root", "")
        if reg_root:
            try:
                if resolve_registry_root(reg_root) == root_dir:
                    continue
            except Exception:
                pass
        excluded.add(int(v["port"]))
    return excluded


PROJECT_ALIAS_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")


def validate_project_alias(name: str) -> str:
    alias = str(name or "").strip()
    if not alias:
        raise ValueError("Project alias is required.")
    if not PROJECT_ALIAS_RE.match(alias):
        raise ValueError(
            "Invalid project alias: use 1-64 English letters, digits, '-' or '_', and start with a letter or digit."
        )
    return alias


def find_registered_alias_for_root(registry: dict, root_dir: Path, exclude_alias: str = "") -> str | None:
    for existing_name, existing_info in registry.items():
        if exclude_alias and existing_name == exclude_alias:
            continue
        if not isinstance(existing_info, dict):
            continue
        existing_root = resolve_registry_root(str(existing_info.get("root", "")))
        if existing_root is not None and existing_root == root_dir:
            return existing_name
    return None


def hub_add_project(
    name: str,
    root: str,
    create: bool = False,
    start: bool = False,
    description: str = "",
    version: str = DEFAULT_PROJECT_VERSION,
    readonly: bool = False,
) -> dict:
    alias = validate_project_alias(name)
    root_raw = str(root or "").strip()
    desc = str(description or "").strip()[:120]
    ver = normalize_project_version(version)
    is_ro = bool(readonly)
    if not root_raw:
        raise ValueError("Project folder path is required.")
    root_dir = Path(root_raw).expanduser().resolve()
    if root_dir.exists() and not root_dir.is_dir():
        raise ValueError(f"Path exists and is not a directory: {root_dir}")
    if not root_dir.exists():
        if create and not is_ro:
            root_dir.mkdir(parents=True, exist_ok=True)
        else:
            raise ValueError(f"Directory does not exist: {root_dir}")

    registry = load_registry()
    conflict_alias = find_registered_alias_for_root(registry, root_dir, exclude_alias=alias)
    if conflict_alias:
        raise ValueError(
            f"Directory '{root_dir}' is already registered under project alias '{conflict_alias}'."
        )
    reg_entry = registry.get(alias, {})
    preferred_port = int(reg_entry.get("port", 0) or 0)
    excluded = _excluded_ports_for(registry, alias, root_dir)
    port, already_running = resolve_project_port(
        root_dir,
        requested_port=0,
        preferred_port=preferred_port,
        excluded_ports=excluded,
        readonly=is_ro,
    )
    entry = {"root": str(root_dir), "port": port, "version": ver}
    if desc:
        entry["description"] = desc
    if is_ro:
        entry["readonly"] = True
    if reg_entry.get("theme"):
        entry["theme"] = str(reg_entry["theme"]).strip()
    if reg_entry.get("depth") in VALID_THEME_DEPTHS:
        entry["depth"] = str(reg_entry["depth"]).strip()
    registry[alias] = entry
    save_registry(registry)

    started = already_running
    if start and not already_running:
        started = launch_in_background(root_dir, port, alias)
        if not started:
            raise RuntimeError(f"Registered '{alias}', but background startup timed out.")
    return {
        "ok": True,
        "name": alias,
        "root": str(root_dir),
        "port": port,
        "version": ver,
        "description": desc,
        "readonly": is_ro,
        "url": f"http://127.0.0.1:{port}",
        "running": started,
    }


def hub_update_project_description(
    name: str,
    description: str = "",
    version: str | None = None,
    readonly: bool | None = None,
) -> dict:
    alias = str(name or "").strip()
    desc = str(description or "").strip()[:120]
    registry = load_registry()
    if alias not in registry:
        raise ValueError(f"Project '{alias}' not found in registry.")
    entry = dict(registry[alias])
    if desc:
        entry["description"] = desc
    else:
        entry.pop("description", None)
    if version is not None:
        entry["version"] = normalize_project_version(version)
    if readonly is not None:
        if readonly:
            entry["readonly"] = True
        else:
            entry.pop("readonly", None)
    registry[alias] = entry
    save_registry(registry)
    return {
        "ok": True,
        "name": alias,
        "description": desc,
        "version": normalize_project_version(entry.get("version")),
        "readonly": bool(entry.get("readonly", False)),
    }


def hub_update_project_theme(name: str, theme: str = "", depth: str = "light") -> dict:
    alias = str(name or "").strip()
    theme_id = str(theme or "").strip()[:40]
    depth_id = str(depth or "light").strip()
    if depth_id not in VALID_THEME_DEPTHS:
        depth_id = "light"
    registry = load_registry()
    if alias not in registry:
        raise ValueError(f"Project '{alias}' not found in registry.")
    entry = dict(registry[alias])
    if theme_id:
        entry["theme"] = theme_id
    else:
        entry.pop("theme", None)
    entry["depth"] = depth_id
    registry[alias] = entry
    save_registry(registry)
    return {"ok": True, "name": alias, "theme": theme_id, "depth": depth_id}


def hub_pick_directory(initial_dir: str = "") -> dict:
    init_str = str(initial_dir or "").strip()
    if init_str:
        try:
            p = Path(init_str).expanduser().resolve()
            if p.is_dir():
                init_str = str(p)
            elif p.parent.is_dir():
                init_str = str(p.parent)
            else:
                init_str = ""
        except Exception:
            init_str = ""
    if sys.platform == "darwin":
        script = (
            "on run argv\n"
            '  if (count of argv) > 0 and item 1 of argv is not "" then\n'
            "    set initLoc to POSIX file (item 1 of argv)\n"
            "    set chosen to choose folder default location initLoc\n"
            "  else\n"
            "    set chosen to choose folder\n"
            "  end if\n"
            "  return POSIX path of chosen\n"
            "end run"
        )
        try:
            proc = subprocess.run(
                ["osascript", "-e", script, init_str],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=120,
            )
        except subprocess.TimeoutExpired:
            return {"ok": True, "path": "", "cancelled": True}
        except Exception as e:
            raise RuntimeError(f"Failed to open macOS folder picker: {e}")
        if proc.returncode != 0:
            err = (proc.stderr or "").strip()
            if "-128" in err or "User canceled" in err:
                return {"ok": True, "path": "", "cancelled": True}
            raise RuntimeError(f"Folder picker failed: {err}")
        picked = (proc.stdout or "").strip()
        if picked:
            picked = str(Path(picked).resolve())
        return {"ok": True, "path": picked, "cancelled": not bool(picked)}

    code = (
        "import os, sys, tkinter as tk\n"
        "from tkinter import filedialog\n"
        "if os.name == 'nt':\n"
        "    try:\n"
        "        import ctypes\n"
        "        ctypes.windll.shcore.SetProcessDpiAwareness(2)\n"
        "    except Exception:\n"
        "        try:\n"
        "            ctypes.windll.user32.SetProcessDPIAware()\n"
        "        except Exception:\n"
        "            pass\n"
        "root = tk.Tk()\n"
        "root.withdraw()\n"
        "try:\n"
        "    root.attributes('-topmost', True)\n"
        "except Exception:\n"
        "    pass\n"
        "init_dir = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] else None\n"
        "path = filedialog.askdirectory(initialdir=init_dir) or ''\n"
        "print(path)\n"
    )
    kwargs: dict = {
        "capture_output": True,
        "text": True,
        "encoding": "utf-8",
        "errors": "replace",
        "timeout": 120,
    }
    if os.name == "nt":
        kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW
    try:
        proc = subprocess.run([sys.executable, "-c", code, init_str], **kwargs)
    except subprocess.TimeoutExpired:
        return {"ok": True, "path": "", "cancelled": True}
    except Exception as e:
        raise RuntimeError(f"Failed to open folder picker: {e}")
    if proc.returncode != 0:
        err = (proc.stderr or "").strip()
        raise RuntimeError(f"Folder picker unavailable: {err or 'tkinter not installed'}")
    picked = (proc.stdout or "").strip()
    if picked:
        picked = str(Path(picked).resolve())
    return {"ok": True, "path": picked, "cancelled": not bool(picked)}


def hub_start_project(name: str) -> dict:
    alias = str(name or "").strip()
    registry = load_registry()
    if alias not in registry:
        raise ValueError(f"Project '{alias}' not found in registry.")
    info = registry[alias]
    root_str = str(info.get("root", "")).strip()
    root_dir = resolve_registry_root(root_str)
    if not root_dir or not root_dir.is_dir():
        raise ValueError(f"Project directory does not exist: {root_dir or root_str}")
    preferred_port = int(info.get("port", 0) or 0)
    excluded = _excluded_ports_for(registry, alias, root_dir)
    port, already_running = resolve_project_port(
        root_dir,
        requested_port=0,
        preferred_port=preferred_port,
        excluded_ports=excluded,
        readonly=bool(info.get("readonly", False)),
    )
    if port != preferred_port:
        updated_info = dict(info)
        if not updated_info.get("root"):
            updated_info["root"] = str(root_dir)
        updated_info["port"] = port
        registry[alias] = updated_info
        save_registry(registry)
    if not already_running:
        ok = launch_in_background(root_dir, port, alias)
        if not ok:
            raise RuntimeError(f"Failed to start '{alias}' in background (timeout).")
    return {
        "ok": True,
        "name": alias,
        "port": port,
        "url": f"http://127.0.0.1:{port}",
        "already_running": already_running,
    }


def hub_stop_project(name: str) -> dict:
    alias = str(name or "").strip()
    registry = load_registry()
    if alias not in registry:
        raise ValueError(f"Project '{alias}' not found in registry.")
    info = registry[alias]
    port = int(info.get("port", 0) or 0)
    root_str = str(info.get("root", "")).strip()
    root_dir = resolve_registry_root(root_str)
    stopped = bool(port and stop_running_project(port, root_dir if (root_dir and root_dir.is_dir()) else None))
    return {"ok": True, "name": alias, "stopped": stopped}


def hub_stop_all_projects() -> dict:
    projects = list_hub_projects()
    stopped = []
    for p in projects:
        if p["running"] and p["port"]:
            root_dir = Path(p["root"]).resolve() if p["exists"] else None
            if stop_running_project(p["port"], root_dir):
                stopped.append(p["name"])
    stopped_apps = hub_stop_all_apps()
    return {"ok": True, "stopped": stopped, "stopped_apps": stopped_apps}


class HubHandler(BaseHTTPRequestHandler):
    def _send_json(self, obj: dict, status: int = 200):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _send_static(self, rel_name: str):
        target = (STATIC_DIR / rel_name.lstrip("/")).resolve()
        try:
            target.relative_to(STATIC_DIR)
        except ValueError:
            self.send_error(403)
            return
        if not target.is_file():
            self.send_error(404, f"Static file not found: {rel_name}")
            return
        data = target.read_bytes()
        if rel_name.lstrip("/") == "hub.html":
            html = data.decode("utf-8", errors="replace")
            i18n_boot = get_i18n_boot_payload(None)
            boot_json = json.dumps(i18n_boot, ensure_ascii=False).replace("</", "<\\/")
            token_script = (
                f"<script>window.__CODE_DESK_TOKEN__ = {json.dumps(SESSION_TOKEN)};"
                f"window.__CODE_DESK_I18N_BOOT__ = {boot_json};</script></head>"
            )
            if "</head>" in html:
                html = html.replace("</head>", token_script, 1)
            data = html.encode("utf-8")
        ctype = CONTENT_TYPES.get(target.suffix.lower(), "application/octet-stream")
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _verify_post_security(self, path: str) -> str | None:
        origin = self.headers.get("Origin", "").strip()
        if origin:
            o = urlparse(origin)
            if o.hostname not in ("127.0.0.1", "localhost"):
                return "Cross-origin request rejected: Origin is not localhost."
        token = self.headers.get("X-CodeDesk-Token", "").strip()
        if path == "/api/shutdown" and not origin and not token:
            return None
        if token != SESSION_TOKEN:
            return "Session token verification failed. Please refresh the page and retry."
        return None

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length).decode("utf-8") if length else "{}"
        return json.loads(raw)

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/":
            self._send_static("hub.html")
            return
        if parsed.path.startswith("/static/"):
            self._send_static(parsed.path[len("/static/"):])
            return
        if parsed.path == "/api/hub/meta":
            settings = load_hub_settings()
            default_tab = str(settings.get("default_tab", "projects") or "projects")
            if default_tab not in ("projects", "apps"):
                default_tab = "projects"
            self._send_json({
                "mode": "hub",
                "version": VERSION,
                "port": self.server.server_port,
                "registry_path": str(REGISTRY_PATH),
                "theme_enabled": bool(settings.get("theme_enabled", True)),
                "default_tab": default_tab,
                "lang": str(settings.get("lang", "auto") or "auto"),
            })
            return
        if parsed.path == "/api/hub/projects":
            self._send_json({"projects": list_hub_projects()})
            return
        if parsed.path == "/api/hub/locales":
            self._send_json({"locales": list_global_locales()})
            return
        self.send_error(404)

    def do_POST(self):
        parsed = urlparse(self.path)
        sec_err = self._verify_post_security(parsed.path)
        if sec_err:
            self._send_json({"error": sec_err}, status=403)
            return
        try:
            payload = self._read_json()
            if parsed.path == "/api/hub/projects/add":
                res = hub_add_project(
                    payload.get("name", ""),
                    payload.get("root", ""),
                    create=bool(payload.get("create", False)),
                    start=bool(payload.get("start", False)),
                    description=str(payload.get("description", "")),
                    version=str(payload.get("version", DEFAULT_PROJECT_VERSION)),
                    readonly=bool(payload.get("readonly", False)),
                )
                self._send_json(res)
                return
            if parsed.path == "/api/hub/projects/update":
                res = hub_update_project_description(
                    payload.get("name", ""),
                    str(payload.get("description", "")),
                    version=payload.get("version") if "version" in payload else None,
                    readonly=bool(payload.get("readonly")) if "readonly" in payload else None,
                )
                self._send_json(res)
                return
            if parsed.path == "/api/hub/projects/theme":
                res = hub_update_project_theme(
                    payload.get("name", ""),
                    str(payload.get("theme", "")),
                    str(payload.get("depth", "light")),
                )
                self._send_json(res)
                return
            if parsed.path == "/api/hub/settings":
                updates = {}
                if "theme_enabled" in payload:
                    updates["theme_enabled"] = bool(payload.get("theme_enabled", True))
                if "default_tab" in payload:
                    tab = str(payload.get("default_tab", "projects") or "projects")
                    if tab in ("projects", "apps"):
                        updates["default_tab"] = tab
                if "lang" in payload:
                    raw_lang = str(payload.get("lang", "auto") or "auto").strip().lower()
                    valid_codes = (
                        {"auto"}
                        | {item["code"] for item in list_builtin_locales()}
                        | {item["code"] for item in list_global_locales()}
                    )
                    if raw_lang in valid_codes:
                        updates["lang"] = raw_lang
                settings = save_hub_settings(updates)
                self._send_json({"ok": True, **settings})
                return
            if parsed.path == "/api/hub/locales/import":
                res = import_global_locale(
                    payload.get("data") or {},
                    str(payload.get("code", "")),
                    str(payload.get("name", "")),
                    overwrite=bool(payload.get("overwrite", False)),
                )
                self._send_json(res)
                return
            if parsed.path == "/api/hub/locales/delete":
                res = delete_global_locale(str(payload.get("code", "")))
                self._send_json(res)
                return
            if parsed.path == "/api/hub/browse":
                res = hub_pick_directory(str(payload.get("initial_dir", "")))
                self._send_json(res)
                return
            if parsed.path == "/api/hub/projects/start":
                res = hub_start_project(payload.get("name", ""))
                self._send_json(res)
                return
            if parsed.path == "/api/hub/projects/stop":
                res = hub_stop_project(payload.get("name", ""))
                self._send_json(res)
                return
            if parsed.path == "/api/hub/apps/start":
                res = hub_start_app(payload.get("name", ""))
                self._send_json(res)
                return
            if parsed.path == "/api/hub/apps/stop":
                res = hub_stop_app(payload.get("name", ""))
                self._send_json(res)
                return
            if parsed.path == "/api/hub/apps/unpin":
                res = hub_unpin_app(payload.get("name", ""))
                self._send_json(res)
                return
            if parsed.path == "/api/hub/projects/stop-all":
                res = hub_stop_all_projects()
                self._send_json(res)
                return
            if parsed.path == "/api/hub/projects/remove":
                name = str(payload.get("name", "")).strip()
                if not name:
                    raise ValueError("Please specify the project name to remove.")
                registry = load_registry()
                if name not in registry:
                    raise ValueError(f"Project '{name}' not found in registry.")
                if payload.get("stop_if_running", True):
                    try:
                        hub_stop_project(name)
                    except Exception:
                        pass
                    try:
                        hub_stop_app(name)
                    except Exception:
                        pass
                registry.pop(name, None)
                save_registry(registry)
                self._send_json({"ok": True, "removed": name})
                return
            if parsed.path == "/api/shutdown":
                self._send_json({"ok": True, "message": "Side Coder Hub is stopping..."})
                def _stop_hub():
                    hub_stop_all_apps()
                    self.server.shutdown()
                threading.Thread(target=_stop_hub, daemon=True).start()
                return
            self.send_error(404)
        except Exception as e:
            self._send_json({"error": str(e)}, status=400)

    def log_message(self, format, *args):
        pass


def main():
    global ROOT_DIR, PROJECT_NAME, READONLY_MODE
    parser = argparse.ArgumentParser(description="Side Coder - Local Code Workbench")
    parser.add_argument("--hub", action="store_true", help="Start the Side Coder Hub launcher dashboard (default port 49999)")
    parser.add_argument("--root", default=None, help="Target project root directory")
    parser.add_argument("--name", default="", help="Project alias (remembers path & fixed port for future --name launches)")
    parser.add_argument("--port", type=int, default=0, help="Listen port (default 0: auto-pick free port from 50000)")
    parser.add_argument("--project", default="", help="Custom display project name (defaults to alias or folder name)")
    parser.add_argument("-c", "--create", action="store_true", help="Auto-create --root directory if it does not exist")
    parser.add_argument("--bg", action="store_true", help="Run silently in background without a terminal window")
    parser.add_argument("--stop", action="store_true", help="Stop the running server for this project")
    parser.add_argument("--list", action="store_true", help="List all registered project aliases")
    parser.add_argument("--readonly", action="store_true", help="Open project in read-only mode (block all file writes)")
    parser.add_argument("--no-open", action="store_true", help="Do not auto-open browser on startup")
    args = parser.parse_args()
    READONLY_MODE = bool(args.readonly)

    if args.list:
        print_registry()
        return

    if args.hub:
        hub_port = args.port or HUB_DEFAULT_PORT
        hub_url = f"http://127.0.0.1:{hub_port}"
        if args.stop:
            if is_hub_running(hub_port) and stop_running_project(hub_port, None):
                print(f"[Side Coder Hub] Stopped (port {hub_port}).")
            else:
                print(f"[Side Coder Hub] Not running on port {hub_port}.")
            return
        if not STATIC_DIR.is_dir():
            raise SystemExit(f"Error: static frontend directory not found -> {STATIC_DIR}")
        if is_hub_running(hub_port):
            print(f"[Side Coder Hub] Already running: {hub_url}")
            if not args.no_open:
                webbrowser.open(hub_url)
            return
        if args.bg:
            if launch_hub_in_background(hub_port):
                print(f"[Side Coder Hub] Started in background: {hub_url}")
                if not args.no_open:
                    webbrowser.open(hub_url)
                return
            raise SystemExit("Error: Hub background startup timed out. Run without --bg to inspect errors.")
        server = ThreadingHTTPServer(("127.0.0.1", hub_port), HubHandler)
        print(f"[Side Coder Hub] URL:      {hub_url}")
        print(f"[Side Coder Hub] Registry: {REGISTRY_PATH}")
        print("Press Ctrl+C to stop.")
        if not args.no_open:
            webbrowser.open(hub_url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nSide Coder Hub stopped.")
        finally:
            hub_stop_all_apps()
        return

    registry = load_registry()
    alias = args.name.strip()
    if alias:
        try:
            alias = validate_project_alias(alias)
        except ValueError as e:
            raise SystemExit(f"Error: {e}")
    reg_entry = registry.get(alias, {}) if alias else {}

    if args.root is not None:
        ROOT_DIR = Path(args.root).resolve()
    elif alias:
        saved_root = reg_entry.get("root", "")
        if not saved_root:
            raise SystemExit(f"Error: project alias '{alias}' is not registered. Pass --root on first run.")
        resolved = resolve_registry_root(saved_root)
        if not resolved:
            raise SystemExit(f"Error: invalid path for project alias '{alias}'.")
        ROOT_DIR = resolved
    else:
        ROOT_DIR = Path.cwd().resolve()

    if ROOT_DIR.exists() and not ROOT_DIR.is_dir():
        raise SystemExit(f"Error: path exists and is not a directory -> {ROOT_DIR}")
    if args.stop:
        target_port = args.port or int(reg_entry.get("port", 0) or 0)
        if not target_port:
            cfg_path = ROOT_DIR / CONFIG_FILENAME
            if cfg_path.exists():
                try:
                    target_port = int(json.loads(cfg_path.read_text(encoding="utf-8")).get("port", 0))
                except Exception:
                    target_port = 0
        if not target_port:
            raise SystemExit(f"No saved port found for project '{alias or ROOT_DIR.name}'; cannot stop.")
        if stop_running_project(target_port, ROOT_DIR if ROOT_DIR.is_dir() else None):
            print(f"[Side Coder] Stopped project '{alias or ROOT_DIR.name}' (port {target_port}).")
        else:
            print(f"[Side Coder] Project '{alias or ROOT_DIR.name}' (port {target_port}) is not running.")
        return

    if not ROOT_DIR.exists():
        if args.create:
            try:
                ROOT_DIR.mkdir(parents=True, exist_ok=True)
                print(f"[Side Coder] Created project directory: {ROOT_DIR}")
            except OSError as e:
                raise SystemExit(f"Error: failed to create directory -> {ROOT_DIR} ({e})")
        else:
            raise SystemExit(f"Error: directory does not exist -> {ROOT_DIR}\nPass -c or --create to create it automatically.")
    if not STATIC_DIR.is_dir():
        raise SystemExit(f"Error: static frontend directory not found -> {STATIC_DIR}")

    PROJECT_NAME = args.project.strip() or alias or ROOT_DIR.name
    if alias:
        conflict_alias = find_registered_alias_for_root(registry, ROOT_DIR, exclude_alias=alias)
        if conflict_alias:
            raise SystemExit(
                f"Error: directory '{ROOT_DIR}' is already registered under project alias '{conflict_alias}'."
            )
    preferred_port = int(reg_entry.get("port", 0) or 0)
    excluded_ports = {
        int(v["port"])
        for k, v in registry.items()
        if k != alias and v.get("port")
    }

    excluded_ports = set()
    for k, v in registry.items():
        if not v.get("port"):
            continue
        if alias and k == alias:
            continue
        reg_root = v.get("root", "")
        if reg_root:
            try:
                if Path(reg_root).resolve() == ROOT_DIR:
                    continue
            except Exception:
                pass
        excluded_ports.add(int(v["port"]))

    port, already_running = resolve_project_port(
        ROOT_DIR,
        requested_port=args.port,
        preferred_port=preferred_port,
        excluded_ports=excluded_ports,
        readonly=bool(READONLY_MODE or (isinstance(reg_entry, dict) and reg_entry.get("readonly", False))),
    )

    if alias:
        updated_entry = dict(reg_entry) if isinstance(reg_entry, dict) else {}
        updated_entry["root"] = str(ROOT_DIR)
        updated_entry["port"] = port
        registry[alias] = updated_entry
        save_registry(registry)

    url = f"http://127.0.0.1:{port}"
    if already_running:
        print(f"[Side Coder] Project '{PROJECT_NAME}' is already running: {url}")
        if not args.no_open:
            webbrowser.open(url)
        return

    if args.bg:
        if launch_in_background(ROOT_DIR, port, PROJECT_NAME):
            print(f"[Side Coder] Started '{PROJECT_NAME}' in background: {url}")
            print(f"[Side Coder] Click 'Stop Server' in the UI or run with --stop to exit.")
            if not args.no_open:
                webbrowser.open(url)
            return
        raise SystemExit("Error: background startup timed out. Run without --bg to inspect errors.")

    server = ThreadingHTTPServer(("127.0.0.1", port), CodeDeskHandler)

    print(f"[Side Coder] Project: {PROJECT_NAME}")
    print(f"[Side Coder] Root:    {ROOT_DIR}")
    print(f"[Side Coder] Static:  {STATIC_DIR}")
    print(f"[Side Coder] URL:     {url}")
    print("Press Ctrl+C to stop.")

    if not args.no_open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nSide Coder stopped.")
    finally:
        stop_dev_server()


if __name__ == "__main__":
    main()