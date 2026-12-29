#!/usr/bin/env python3
"""Play the self-contained build locally with the browser's GPU back end."""
from argparse import ArgumentParser
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import mimetypes
import re
from pathlib import Path
from shutil import copyfileobj
from urllib.parse import unquote, urlsplit
import webbrowser

BASE = Path(__file__).resolve().parent
SITE = BASE / "www"
if not SITE.exists() and BASE.name == "packaging":
    SITE = BASE.parent / "dist"
HOST = "127.0.0.1"
TYPES = {".glb": "model/gltf-binary", ".gz": "application/gzip",
         ".webp": "image/webp", ".woff": "font/woff", ".svg": "image/svg+xml",
         ".js": "text/javascript", ".css": "text/css", ".html": "text/html;charset=utf-8",
         ".json": "application/json", ".bin": "application/octet-stream",
         ".ogg": "audio/ogg", ".wav": "audio/wav", ".flac": "audio/flac"}


def interval(header, size):
    """Single inclusive byte range for a streaming player, or None for a full response."""
    match = re.fullmatch(r"bytes=([0-9]{0,20})-([0-9]{0,20})", header.strip())
    if not match:
        return None
    start, stop = match.groups()
    if not start:
        return (max(0, size - int(stop)), size - 1) if stop else None
    return int(start), min(int(stop), size - 1) if stop else size - 1


def same_game(port):
    """Reuse an identical running build to preserve the browser's local save."""
    connection = HTTPConnection(HOST, port, timeout=1.5)
    try:
        index = (SITE / "index.html").read_bytes()
        connection.request("GET", "/index.html")
        reply = connection.getresponse()
        return reply.status == 200 and reply.read(len(index) + 1) == index
    except (OSError, HTTPException):
        return False
    finally:
        connection.close()


class LocalGame(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    files = {}

    def send_asset(self, body):
        if self.headers.get("Host", "") not in (HOST + ":" + str(self.server.server_port),
                                                "localhost:" + str(self.server.server_port)):
            return self.send_error(403)
        target = unquote(urlsplit(self.path).path)
        path = self.files.get("/index.html" if target == "/" else target)
        if path is None:
            return self.send_error(404)
        kind = TYPES.get(path.suffix) or mimetypes.guess_type(str(path))[0]
        size = path.stat().st_size
        media = path.suffix == ".ogg"
        seek = interval(self.headers.get("Range", ""), size) if media and body else None
        first, last = seek or (0, size - 1)
        if seek and first > last:
            self.send_response(416)
            self.send_header("Content-Range", "bytes */%d" % size)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        self.send_response(206 if seek else 200)
        if media:
            self.send_header("Accept-Ranges", "bytes")
        if seek:
            self.send_header("Content-Range", "bytes %d-%d/%d" % (first, last, size))
        self.send_header("Content-Type", kind or "application/octet-stream")
        self.send_header("Content-Length", str(last - first + 1))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.end_headers()
        if body:
            try:
                with path.open("rb") as source:
                    if not seek:
                        copyfileobj(source, self.wfile, length=262144)
                    else:
                        source.seek(first)
                        remaining = last - first + 1
                        while remaining:
                            chunk = source.read(min(remaining, 262144))
                            if not chunk:
                                break
                            self.wfile.write(chunk)
                            remaining -= len(chunk)
            except (BrokenPipeError, ConnectionResetError):
                pass

    def handle(self):
        # A browser closing a persistent connection can send RST while
        # HTTPServer waits for its next request, even after a complete track.
        try:
            super().handle()
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True

    def do_GET(self):
        self.send_asset(True)

    def do_HEAD(self):
        self.send_asset(False)

    def log_request(self, *args):
        pass


class GameServer(ThreadingHTTPServer):
    request_queue_size = 64
    daemon_threads = True


def play():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4173)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    if not (SITE / "index.html").is_file():
        parser.error("Extract the entire archive first. Cannot find the game next to this launcher.")
    if not 1024 <= args.port <= 65535:
        parser.error("Choose a port from 1024 to 65535.")
    for path in SITE.rglob("*"):
        if path.is_file() and not path.is_symlink() and SITE in path.resolve().parents:
            LocalGame.files["/" + path.relative_to(SITE).as_posix()] = path

    url = "http://" + HOST + ":" + str(args.port) + "/"
    try:
        server = GameServer((HOST, args.port), LocalGame)
    except OSError as err:
        if not same_game(args.port):
            parser.error("Cannot listen on " + url + "  " + str(err) +
                         "\nClose the previous launcher or run with --port 4174. Saves are separate on each port.")
        print("The same edition is already running at " + url)
        if not args.no_browser:
            webbrowser.open(url)
        return
    with server:
        print("Bornholm Rundt '76    " + url, flush=True)
        print("Keep this window open while you play. Press Ctrl+C here to stop.", flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    play()
