"""Local BodyFit Studio server. Run: python studio/server.py [--exe PATH] [--no-browser]."""

import argparse
from collections import Counter
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import urlsplit
import uuid
import webbrowser

if __package__:
    from .model import parse_geom, render_geom
else:
    from model import parse_geom, render_geom


STUDIO = Path(__file__).resolve().parent
ROOT = STUDIO.parent
EXAMPLES = ROOT / "examples"
EXAMPLE_TITLES = {
    "complex_ghosts": "三孔凹槽",
    "channel": "均匀流道",
    "channel_v2": "分层流道",
    "channel_ghosts": "含虚拟层的流道",
}
STATIC = {
    "index.html": "text/html; charset=utf-8",
    "studio.css": "text/css; charset=utf-8",
    "studio.js": "text/javascript; charset=utf-8",
    "viewport.js": "text/javascript; charset=utf-8",
}


def find_engine(path=None):
    if path:
        path = Path(path).resolve()
        if not path.is_file():
            raise FileNotFoundError(f"找不到生成器 {path}")
        return path
    name = "bodyfit.exe" if os.name == "nt" else "bodyfit"
    for directory in (ROOT, ROOT / "build" / "Release", ROOT / "build",
                      ROOT / "build" / "Debug", STUDIO):
        candidate = directory / name
        if candidate.is_file():
            return candidate
    raise FileNotFoundError("未找到 bodyfit。请先用 CMake 编译，或通过 --exe 指定生成器路径。")


def load_preview(path):
    """Read our ASCII VTK in a single pass; only thin the on-screen preview."""
    with path.open(encoding="ascii") as stream:
        header = next((line for line in stream if line.startswith("POINTS ")), None)
        if header is None:
            raise RuntimeError("生成器输出缺少 VTK POINTS")
        count = int(header.split()[1])
        stride = max(1, math.ceil(count / 150_000))
        preview = []
        for i in range(count):
            line = next(stream)
            if i % stride == 0:
                x, y, _ = map(float, line.split())
                preview.append([x, y, 0, 0])

        counts = Counter()
        boundary_loops = {}
        edge_counts = Counter()
        for line in stream:
            if not line.startswith("SCALARS "):
                continue
            name = line.split()[1]
            if name not in ("particle_kind", "loop_id", "curve_id", "layer_index"):
                continue
            next(stream)  # LOOKUP_TABLE
            for i in range(count):
                value = int(next(stream))
                if name == "particle_kind":
                    counts[value] += 1
                    if i % stride == 0:
                        preview[i // stride][2] = value
                elif name == "loop_id" and value >= 0:
                    boundary_loops[i] = value
                elif name == "curve_id" and value >= 0:
                    edge_counts[boundary_loops[i], value] += 1
                elif name == "layer_index" and i % stride == 0:
                    preview[i // stride][3] = value
            if name == "layer_index":
                break
    if sum(counts.values()) != count:
        raise RuntimeError("生成器输出缺少粒子类型")
    if sum(edge_counts.values()) != counts[1] + counts[2]:
        raise RuntimeError("VTK 曲线标记数与边界粒子数不一致")
    return {
        "points": preview, "previewCount": len(preview), "total": count,
        "edgeCounts": [[loop, curve, n] for (loop, curve), n in sorted(edge_counts.items())],
        "counts": dict(zip(("interior", "boundary", "corner", "ghost"),
                           (counts[i] for i in range(4)))),
    }


class StudioServer(ThreadingHTTPServer):
    # Finish active requests before disposing their working files.
    daemon_threads = False

    def __init__(self, host, port, engine):
        super().__init__((host, port), Handler)
        self.engine = engine
        self.storage = tempfile.TemporaryDirectory(prefix="bodyfit-studio-")
        self.examples = {p.stem: p for p in sorted(EXAMPLES.glob("*.geom"))}

    @property
    def base_url(self):
        return f"http://127.0.0.1:{self.server_port}"

    def server_close(self):
        super().server_close()
        if hasattr(self, "storage"):
            self.storage.cleanup()

    def generate(self, model):
        with tempfile.TemporaryDirectory(dir=self.storage.name) as job:
            folder = Path(job)
            (folder / "model.geom").write_text(render_geom(model), encoding="utf-8")
            # Temp cwd + ASCII relative arguments allow non-ASCII user/temp paths
            # even on Windows builds of the engine using main(char**).
            command = [str(self.engine), "model.geom", "particles.vtk"]
            process = subprocess.run(command, cwd=folder, capture_output=True, shell=False,
                                     creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            log = process.stdout.decode("utf-8", "replace").strip()
            if process.returncode:
                error = process.stderr.decode("utf-8", "replace").strip()
                raise ValueError(error or f"生成器退出码 {process.returncode}")
            output = folder / "particles.vtk"
            result = load_preview(output)
            result_name = uuid.uuid4().hex + ".vtk"
            output.replace(Path(self.storage.name) / result_name)
            result.update(log=log, vtkUrl="/api/results/" + result_name)
            return result


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        if sys.stderr is not None:
            super().log_message(fmt, *args)

    def local_request(self):
        port = self.server.server_port
        hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        if port == 80:
            hosts.update(("127.0.0.1", "localhost"))
        host = self.headers.get("Host", "").lower()
        origin = self.headers.get("Origin")
        if host not in hosts or (origin is not None and origin != "http://" + host):
            self.reply_json({"error": "仅接受来自本机工作台的请求"}, 403)
            return False
        return True

    def headers_for(self, status, content_type, length):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                         "img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
        if content_type == "application/octet-stream":
            self.send_header("Content-Disposition", "attachment")
        self.end_headers()

    def reply_json(self, result, status=200):
        data = json.dumps(result, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()
        self.headers_for(status, "application/json; charset=utf-8", len(data))
        self.wfile.write(data)

    def send_path(self, path, content_type):
        if not path.is_file():
            self.reply_json({"error": "找不到此文件"}, 404)
            return
        with path.open("rb") as source:
            self.headers_for(200, content_type, os.fstat(source.fileno()).st_size)
            shutil.copyfileobj(source, self.wfile)

    def do_GET(self):
        if not self.local_request():
            return
        path = urlsplit(self.path).path
        asset = path[1:] or "index.html"
        try:
            if asset in STATIC:
                self.send_path(STUDIO / asset, STATIC[asset])
            elif path == "/api/examples":
                examples = [{"id": name, "name": EXAMPLE_TITLES.get(name, name)}
                            for name in self.server.examples]
                self.reply_json({"examples": examples})
            elif path.startswith("/api/examples/"):
                source = self.server.examples.get(path[len("/api/examples/"):])
                if source is None:
                    self.reply_json({"error": "找不到算例"}, 404)
                else:
                    self.reply_json({"model": parse_geom(source.read_text(encoding="utf-8-sig"))})
            elif re.fullmatch(r"/api/results/[0-9a-f]{32}\.vtk", path):
                self.send_path(Path(self.server.storage.name) / path.split("/")[-1],
                               "application/octet-stream")
            else:
                self.reply_json({"error": "找不到此地址"}, 404)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            return
        except (OSError, ValueError) as err:
            self.reply_json({"error": str(err)}, 500)

    def do_POST(self):
        if not self.local_request():
            return
        path = urlsplit(self.path).path
        if path not in ("/api/import", "/api/export", "/api/generate"):
            self.reply_json({"error": "找不到此地址"}, 404)
            return
        if self.headers.get_content_type() != "application/json":
            self.reply_json({"error": "请求必须为 JSON"}, 415)
            return
        try:
            size = int(self.headers.get("Content-Length", "-1"))
            if not 0 <= size <= 16 * 1024 ** 2:
                self.reply_json({"error": "请求内容缺少长度或超过 16 MiB"}, 413)
                return
            body = json.loads(self.rfile.read(size).decode("utf-8"))
            if not isinstance(body, dict):
                raise ValueError("请求必须包含模型对象")
            if path == "/api/import":
                result = {"model": parse_geom(body.get("text"))}
            elif path == "/api/export":
                result = {"text": render_geom(body.get("model"))}
            else:
                result = self.server.generate(body.get("model"))
            self.reply_json(result)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            return
        except (ValueError, RecursionError) as err:
            self.reply_json({"error": str(err)}, 400)
        except (OSError, RuntimeError, StopIteration) as err:
            self.reply_json({"error": f"生成器或文件错误：{err}"}, 500)


def make_server(host="127.0.0.1", port=0, exe=None):
    """Context manager; call shutdown from another thread, join serve_forever, then close."""
    if host not in ("127.0.0.1", "localhost"):
        raise ValueError("工作台只监听本地回环地址")
    return StudioServer("127.0.0.1", port, find_engine(exe))


def main():
    parser = argparse.ArgumentParser(description="BodyFit Studio 本地粒子工作台")
    parser.add_argument("--exe", type=Path, help="已编译的 bodyfit 可执行文件")
    parser.add_argument("--port", type=int, default=0, help="本地端口，默认自动分配")
    parser.add_argument("--no-browser", action="store_true", help="显示地址，手动打开浏览器")
    args = parser.parse_args()
    try:
        with make_server(port=args.port, exe=args.exe) as server:
            print(server.base_url, flush=True)
            if not args.no_browser:
                webbrowser.open(server.base_url)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except (OSError, ValueError, OverflowError) as err:
        parser.exit(1, f"BodyFit Studio: {err}\n")


if __name__ == "__main__":
    main()
