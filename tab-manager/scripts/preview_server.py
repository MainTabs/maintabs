"""预览服务器：静态文件 + CNB 代理（解决纯网页预览时 api.cnb.cool 的 CORS 限制）。

路由：
  /               → tab-manager 静态文件
  /cnb-api/<path> → https://api.cnb.cool/<path>   （透传 Authorization）
  /cnb-git/<path> → https://cnb.cool/<path>       （git Smart HTTP）

用法：python3 scripts/preview_server.py
"""

import http.server
import os
import socketserver
import urllib.error
import urllib.request

PORT = 8642
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

PROXY_ROUTES = (
    ('/cnb-api/', 'https://api.cnb.cool/'),
    ('/cnb-git/', 'https://cnb.cool/'),
    ('/cnb-html/', 'https://cnb.cool/'),  # 强制 text/html 的 raw 路由（iframe 远程页面用）
)


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def _proxy_target(self):
        for prefix, base in PROXY_ROUTES:
            if self.path.startswith(prefix):
                return base + self.path[len(prefix):]
        return None

    def _proxy(self):
        target = self._proxy_target()
        if target is None:
            self.send_error(404)
            return
        length = int(self.headers.get('Content-Length') or 0)
        body = self.rfile.read(length) if length else None
        req = urllib.request.Request(target, data=body, method=self.command)
        for header in ('Authorization', 'Content-Type', 'Accept'):
            value = self.headers.get(header)
            if value:
                req.add_header(header, value)
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                self._relay(resp.status, resp.read(), resp.headers.get('Content-Type'))
        except urllib.error.HTTPError as err:
            self._relay(err.code, err.read(), err.headers.get('Content-Type'))
        except Exception as err:  # 网络错误等
            self.send_error(502, str(err))

    def _relay(self, status, data, content_type):
        self.send_response(status)
        # /cnb-html/ 路由：raw 文本强制按 text/html 提供（iframe 远程页面加载用，
        # 且代理响应自身无 CSP/XFO，iframe 内远程 script 可执行）
        if self.path.startswith('/cnb-html/'):
            content_type = 'text/html; charset=utf-8'
        self.send_header('Content-Type', content_type or 'application/octet-stream')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self._proxy_target():
            self._proxy()
        else:
            super().do_GET()

    def do_POST(self):
        if self._proxy_target():
            self._proxy()
        else:
            self.send_error(405)

    def do_PUT(self):
        if self._proxy_target():
            self._proxy()
        else:
            self.send_error(405)

    def do_OPTIONS(self):
        if self._proxy_target():
            self._proxy()
        else:
            self.send_error(405)

    def log_message(self, fmt, *args):
        pass  # 静默访问日志


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


if __name__ == '__main__':
    with Server(('127.0.0.1', PORT), Handler) as httpd:
        print(f'preview server: http://127.0.0.1:{PORT}  (static + /cnb-api + /cnb-git proxy)')
        httpd.serve_forever()
