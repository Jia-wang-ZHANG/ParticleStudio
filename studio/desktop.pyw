"""Run the local particle workbench in a dedicated Windows browser app window."""
import ctypes
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import winreg


def browser_executable():
    # App Paths also covers non-default and per-user installations.
    for name in ("msedge.exe", "chrome.exe"):
        for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
            try:
                with winreg.OpenKey(hive, rf"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{name}") as key:
                    candidate = Path(winreg.QueryValueEx(key, "")[0].strip('"'))
                if candidate.is_file():
                    return candidate
            except OSError:
                pass
    for prefix in ("PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA"):
        if prefix not in os.environ:
            continue
        for relative in ("Microsoft/Edge/Application/msedge.exe", "Google/Chrome/Application/chrome.exe"):
            candidate = Path(os.environ[prefix]) / relative
            if candidate.is_file():
                return candidate
    raise RuntimeError("未找到 Microsoft Edge 或 Google Chrome。也可运行 studio/server.py，在本机浏览器中打开工作台。")


def main():
    from server import make_server

    browser = browser_executable()
    with make_server() as server, tempfile.TemporaryDirectory(prefix="particle-studio-ui-", ignore_cleanup_errors=True) as profile:
        worker = threading.Thread(target=server.serve_forever, name="particle-studio-http")
        worker.start()
        try:
            subprocess.run([str(browser), "--app=" + server.base_url, "--user-data-dir=" + profile,
                            "--window-size=1500,960", "--no-first-run", "--no-default-browser-check",
                            "--disable-background-mode", "--disable-sync"], check=True)
        finally:
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        ctypes.windll.user32.MessageBoxW(None, str(error), "Particle Studio · 启动失败", 0x10)
