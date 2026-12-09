# Lab 55 · Naam badla, raasta toota

`pay-api` v2 abhi release hua (UPI timeout fix). Platform ka naya style guide bolta hai: HTTP port ka naam `web` ho. Developer ne container port ka naam `http` se `web` kar diya. Rollout green, dono Pods Ready, metrics port bhi chal raha hai. Par checkout band: har call "connection refused".

**Raasta**  
Service ka `targetPort: http` (naam, number nahi) → Kubernetes har Pod mein `http` naam ka container port dhoondhta hai → v2 mein woh naam `web` hai → api port (80) ke Endpoints khaali → call kisi Pod tak nahi jaati → connection refused. Metrics port ka naam nahi badla, isliye woh chalta raha. Readiness probe number (8080) par hai, isliye Pods Ready dikhe.

## Lab shuru karo

```bash
cd real-labs/55-port-rename
./setup.sh
```

Setup pehle v1 chalata hai (checkout theek), phir v2 release karta hai (~1 minute).

## Dikkat dhoondho

```bash
kubectl -n lab55 exec client -- curl -s pay-api          # kuch nahi, exit code 7
kubectl -n lab55 exec client -- curl -s pay-api:9090     # up 1
kubectl -n lab55 get pods
kubectl -n lab55 get endpoints pay-api
kubectl -n lab55 describe svc pay-api
kubectl -n lab55 describe pod <pay-api-Pod>
./verify.sh
```

**Dikhna chahiye**  
`curl -s`: sirf `command terminated with exit code 7`. Pods `1/1 Running`. `get endpoints`: sirf `:9090` wale pairs. `describe svc`: port `api` ka `TargetPort: http/TCP` aur `Endpoints:` khaali; port `metrics` ke Endpoints bhare. `describe pod`: `Ports: 8080/TCP (web), 9090/TCP (metrics)`.

**Hint**  
Pods Ready hain aur metrics chalta hai, toh Service bhi hai aur Pods bhi. Service ke har port ke Endpoints alag dekho. Khaali wale port ka TargetPort naam Pod ke ports ke naam se milao.

<details><summary>Solution aur check</summary>

`pay-api-svc.yaml` mein api port ka targetPort naye naam par:

```yaml
  - name: api
    port: 80
    targetPort: web
```

phir `kubectl apply -f pay-api-svc.yaml`, phir `./verify.sh`. Ya seedha:

```bash
./solution/steps.sh
```

Kyun chalta hai: Kubernetes ab har Pod mein `web` naam dhoondhta hai, aur use 8080 milta hai. Api port ke Endpoints bhar jaate hain. v2 aur metrics port wahi rehte hain.

Doosre sahi raaste (verify ✅): `targetPort: 8080` (number; chalega, par port number badla toh phir chupke se tootega), ya Deployment mein naam wapas `http` (chalega, par style guide ke khilaaf).

Galat raaste (verify ❌):
- `kubectl rollout restart`: naye Pods mein bhi naam `web` hi hai.
- `targetPort: api`: `api` Service ke port ka naam hai, Pod ka nahi.
- `kubectl patch svc ... --type merge` sirf port 80 ke saath: merge patch poori ports list badal deta hai, metrics port (9090) gayab.
- `kubectl rollout undo`: checkout chala (v1), par UPI timeout fix gaya. (Pehle `rollout restart` kiya tha? Toh undo pichhla v2 hi laata hai, aur checkout band hi rehta hai.)

Galat naam bhi API mana karti hai: `targetPort: Http_Port` → `must contain only alpha-numeric characters (a-z, 0-9), and hyphens (-)`.

</details>

## Cleanup

```bash
kubectl delete ns lab55
```
