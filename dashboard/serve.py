#!/usr/bin/env python3
"""Servidor estático del dashboard, sin caché.

`python3 -m http.server` no manda `Cache-Control`, así que Chrome aplica caché
heurística y puede servir un `dashboard-core.js` viejo junto a un
`dashboard.js` nuevo (el navegador cachea cada recurso por separado). El
resultado es un `ReferenceError` críptico sobre una función que sí existe en
disco. Este servidor responde `no-store` en todo y sirve la raíz del repo, así
que el dashboard queda en /dashboard/.

Uso: python3 dashboard/serve.py [--port 8000] [--bind 127.0.0.1]
"""

import argparse
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class NoStoreHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        super().end_headers()

    def log_message(self, fmt, *args):
        print(f"{self.address_string()} - {fmt % args}")


def main():
    parser = argparse.ArgumentParser(description="Sirve el repo (y el dashboard) sin caché.")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--bind", default="127.0.0.1")
    args = parser.parse_args()

    handler = functools.partial(NoStoreHandler, directory=str(ROOT))
    with ThreadingHTTPServer((args.bind, args.port), handler) as httpd:
        print(f"Dashboard: http://{args.bind}:{args.port}/dashboard/  (Cache-Control: no-store)")
        print("Ctrl+C para cortar.")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nServidor detenido.")


if __name__ == "__main__":
    main()
