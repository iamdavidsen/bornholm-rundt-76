"""Check the launcher's response to streaming music, whole assets and media probes."""
from http.client import HTTPConnection
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from threading import Thread

base = Path(__file__).resolve().parents[1]
spec = spec_from_file_location("launcher", base / "packaging/Play.py")
launcher = module_from_spec(spec)
spec.loader.exec_module(launcher)
track = base / "public/radio/sprint.ogg"
data = track.read_bytes()
page = base / "public/credits.html"
launcher.LocalGame.files = {"/radio/sprint.ogg": track, "/credits.html": page}


def test():
    with launcher.GameServer((launcher.HOST, 0), launcher.LocalGame) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        connection = HTTPConnection(launcher.HOST, server.server_port, timeout=5)

        def get(status, expected, header="", method="GET", url="/radio/sprint.ogg"):
            connection.request(method, url, headers={"Range": header} if header else {})
            r = connection.getresponse()
            assert r.status == status, (header, r.status, status)
            assert int(r.getheader("Content-Length")) == len(expected)
            assert r.read() == (b"" if method == "HEAD" else expected)
            return r

        try:
            r = get(200, data)
            assert r.getheader("Content-Type") == "audio/ogg"
            assert r.getheader("Accept-Ranges") == "bytes"
            get(200, data, method="HEAD")
            get(200, data, "bytes=4-9", method="HEAD")
            get(206, data[1024:], "bytes=1024-")
            get(206, data[-32768:], "bytes=-32768")
            get(206, data[-180:], "bytes=%d-999999999" % (len(data) - 180))
            r = get(206, data[16:49], "bytes=16-48")
            assert r.getheader("Content-Range") == "bytes 16-48/%d" % len(data)
            get(416, b"", "bytes=43-42")
            get(416, b"", "bytes=-0")
            r = get(416, b"", "bytes=%d-" % len(data))
            assert r.getheader("Content-Range") == "bytes */%d" % len(data)
            get(200, data, "bytes=12-20,40-54")
            get(200, data, "bytes=" + "9" * 512 + "-")
            get(200, page.read_bytes(), "bytes=0-8", url="/credits.html")
        finally:
            connection.close()
            server.shutdown()
            thread.join()
    print("Local launcher passed full, ranged and invalid media requests")


if __name__ == "__main__":
    test()
