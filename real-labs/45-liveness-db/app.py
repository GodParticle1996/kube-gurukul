import http.server, os, signal, socket, threading, time
START = time.time()
WARM = int(os.environ.get("WARMUP_SECONDS", "45"))
DB = os.environ.get("DB_ADDR", "db:5432")

def warm():
    return time.time() - START >= WARM

def db_ok():
    host, port = DB.split(":")
    try:
        socket.create_connection((host, int(port)), timeout=1).close()
        return True
    except OSError:
        return False

class H(http.server.BaseHTTPRequestHandler):
    def reply(self, code, msg):
        body = (msg + "\n").encode()
        self.send_response(code)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/livez":
            return self.reply(200, "alive")
        if not warm():
            return self.reply(503, "cache warm-up chal raha")
        if not db_ok():
            print("health: DB se connect nahi hua", flush=True)
            return self.reply(503, "db down")
        if self.path == "/health":
            return self.reply(200, "ok")
        return self.reply(200, "payment ok")

    def log_message(self, *args):
        pass

def announce():
    time.sleep(WARM)
    print("cache warm-up poora: payments ready", flush=True)

signal.signal(signal.SIGTERM, lambda *a: os._exit(0))
print(f"pay-api v3 start: cache warm-up {WARM}s", flush=True)
threading.Thread(target=announce, daemon=True).start()
http.server.ThreadingHTTPServer(("", 8080), H).serve_forever()
