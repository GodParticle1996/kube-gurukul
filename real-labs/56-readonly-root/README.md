# Lab 56 · Read-only disk, nginx band

Security audit ka ticket SEC-112: har container mein `readOnlyRootFilesystem: true`. Developer ne ChaiPay ki website (`web`, nginx) ki file mein yeh line daal kar v2 bheja. Rollout atak gaya: naya Pod baar-baar gir raha hai. Purane v1 Pods site chala rahe hain, par unme hardening nahi hai.

**Raasta**  
`readOnlyRootFilesystem: true` → image ke saare folders read-only → nginx shuru hote hi `/var/cache/nginx/client_temp` banata hai → `mkdir()` fail → nginx exit 1 → CrashLoopBackOff. Readiness probe ki wajah se naya Pod kabhi Ready nahi hota, isliye purane v1 Pods traffic sambhalte rehte hain aur rollout atka rehta hai.

## Lab shuru karo

```bash
cd real-labs/56-readonly-root
./setup.sh
```

Setup pehle v1 chalata hai (site theek), phir hardened v2 bhejta hai (~1 minute).

## Dikkat dhoondho

```bash
kubectl -n lab56 rollout status deploy/web --timeout=20s
kubectl -n lab56 get pods
kubectl -n lab56 logs <naya-web-Pod>
kubectl -n lab56 describe pod <naya-web-Pod>
kubectl -n lab56 exec client -- curl -s -o /dev/null -w '%{http_code}\n' web
./verify.sh
```

**Dikhna chahiye**  
`rollout status`: `1 out of 2 new replicas have been updated...`, phir `error: timed out waiting for the condition`. `get pods`: do purane Pods `1/1 Running`, naya Pod `0/1 CrashLoopBackOff`. Logs ke aakhir mein: `[emerg] 1#1: mkdir() "/var/cache/nginx/client_temp" failed (30: Read-only file system)`. `describe pod`: `Last State: Terminated, Reason: Error, Exit Code: 1`. `curl`: `200` (purane Pods abhi chal rahe hain).

**Hint**  
Logs mein jo path read-only bola, nginx ko wahi jagah chahiye. Hardening mat hatao. Us folder par `emptyDir` lagao (`volumes` + `volumeMounts`), apply karo, aur logs phir padho: agla path bhi ho sakta hai.

<details><summary>Solution aur check</summary>

`web.yaml` mein container ke andar (securityContext ke neeche) aur Pod spec mein:

```yaml
        securityContext:
          readOnlyRootFilesystem: true
        volumeMounts:
        - name: cache
          mountPath: /var/cache/nginx
        - name: run
          mountPath: /run
      volumes:
      - name: cache
        emptyDir: {}
      - name: run
        emptyDir: {}
```

phir `kubectl apply -f web.yaml`, phir `./verify.sh`. Ya seedha:

```bash
./solution/steps.sh
```

Kyun chalta hai: nginx ko sirf do jagah likhna hai: temp folders (`/var/cache/nginx`) aur `nginx.pid` (`/run`). Dono par emptyDir (Pod ke saath bani khaali jagah). Baaki image read-only rehti hai. Saboot: `kubectl -n lab56 exec <naya-Pod> -- touch /usr/share/nginx/html/hack.html` → `Read-only file system`.

Sirf cache wala mount lagaya? Agla error aata hai: `open() "/run/nginx.pid" failed (30: Read-only file system)`. Ek theek karo, logs phir padho.

Doosra sahi raasta (verify ✅): `/run` ki jagah `/var/run` par mount. Alpine mein `/var/run` asal mein `/run` ka shortcut (symlink) hai.

Galat raaste (verify ❌):
- `readOnlyRootFilesystem` hata do ya `false` karo: site chalegi, par SEC-112 ki shart tooti.
- Sirf `/tmp` par emptyDir: wahi `client_temp` wala error. nginx `/tmp` mein nahi likhta.
- `/var/cache` (ek upar wala folder) par emptyDir: naya error `(2: No such file or directory)`. Khaali emptyDir ne andar ka `nginx` folder chhupa diya.
- Sirf `/var/cache/nginx/client_temp` par emptyDir: agla temp folder fail: `mkdir() "/var/cache/nginx/proxy_temp" failed`.
- `/etc/nginx` par emptyDir: config hi chhup gaya: `open() "/etc/nginx/nginx.conf" failed (2: No such file or directory)`.
- `/usr/share/nginx/html` par emptyDir: nginx chalta hai, par site ki files chhup gayi. Probe ko `403`, Pod kabhi Ready nahi.
- `kubectl rollout undo`: ek kadam peeche jaata hai. Pehli baar v1 (hardening nahi). Kai koshishon ke baad: aapki pichhli galat koshish.

API bhi kuch galtiyan pakadti hai:
- `volumeMounts` likha, `volumes` nahi → `volumeMounts[0].name: Not found: "cache"`.
- Ek hi `mountPath` do baar → `mountPath: Invalid value: "/var/cache/nginx": must be unique`.

</details>

## Cleanup

```bash
kubectl delete ns lab56
```
