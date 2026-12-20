#!/usr/bin/env python3
"""Local server for Hand Sculpt that tells the browser never to cache, so a reload always runs the latest code.

Usage: python3 serve.py [port]   (default 5173), then open http://localhost:5173
"""
import functools
import http.server
import os
import sys


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, must-revalidate')
        self.send_header('Expires', '0')
        super().end_headers()


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 5173
    root = os.path.dirname(os.path.abspath(__file__))
    handler = functools.partial(NoCacheHandler, directory=root)
    print(f'Hand Sculpt on http://localhost:{port}  (Ctrl+C to stop)')
    http.server.ThreadingHTTPServer(('', port), handler).serve_forever()
