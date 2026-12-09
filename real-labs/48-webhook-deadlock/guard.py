# policy-guard: har naye Pod par "team" label maangta hai (ValidatingWebhook).
import json, ssl, http.server
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        review = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        req = review["request"]; meta = (req.get("object") or {}).get("metadata") or {}
        ok = "team" in (meta.get("labels") or {})
        resp = {"uid": req["uid"], "allowed": ok}
        if not ok:
            resp["status"] = {"code": 403, "message": "policy-guard: har Pod par 'team' label chahiye"}
        out = json.dumps({"apiVersion": "admission.k8s.io/v1", "kind": "AdmissionReview", "response": resp}).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.end_headers(); self.wfile.write(out)
        print("ALLOW" if ok else "DENY", req.get("namespace"), meta.get("name") or meta.get("generateName"), flush=True)
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("", 8443), H)
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); ctx.load_cert_chain("/tls/tls.crt", "/tls/tls.key")
srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
print("policy-guard: 8443 par sun raha hoon", flush=True)
srv.serve_forever()
