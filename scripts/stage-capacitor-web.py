#!/usr/bin/env python3

from pathlib import Path
import shutil


ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "www"
COPY_FILES = ("index.html", "manifest.json", "sw.js")
COPY_DIRS = ("assets", "css", "data", "js")
EXCLUDED_NAMES = {"desktop", "tests", "node_modules", "__pycache__"}


def ignore_excluded(_path: str, names: list[str]) -> set[str]:
    return EXCLUDED_NAMES.intersection(names)


def main() -> None:
    if WEB_DIR.exists():
        shutil.rmtree(WEB_DIR)
    WEB_DIR.mkdir()

    for name in COPY_FILES:
        shutil.copy2(ROOT / name, WEB_DIR / name)

    for name in COPY_DIRS:
        shutil.copytree(
            ROOT / name,
            WEB_DIR / name,
            ignore=ignore_excluded,
        )

    print(f"Staged mobile web assets in {WEB_DIR}")


if __name__ == "__main__":
    main()
