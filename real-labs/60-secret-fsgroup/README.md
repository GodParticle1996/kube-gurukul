# Lab 60 · Audit paas, signer fail

Security audit ke baad team ne signer ko root se hata diya (`runAsUser: 10001`). Audit paas ho gaya. Par signer ke dono Pods start hote hi crash ho rahe hain (`0/2`), aur receipts par sign band hai. Change wapas lo toh audit fail.

**Raasta**  
signer start par Secret se `/etc/tls/tls.key` padhta hai. Secret ki file ka owner root hai, aur mode `0400` (sirf owner padhe). Ab app root nahi hai, toh file padh hi nahi sakti → `PermissionError` → crash.

## Lab shuru karo

```bash
cd real-labs/60-secret-fsgroup
./setup.sh
```

Setup ~1 minute leta hai: purana signer (root), phir audit wala `signer.yaml` apply.

## Dikkat dhoondho

```bash
kubectl -n lab60 get pods
kubectl -n lab60 logs <crash-wala-pod>
kubectl -n lab60 get rs
kubectl -n lab60 describe secret signer-tls
cat signer.yaml
./verify.sh
```

**Dikhna chahiye** (kind par aisa aaya)  
Dono Pods `Error` / `CrashLoopBackOff`, restarts badhte hue. Logs mein `PermissionError: [Errno 13] Permission denied: '/etc/tls/tls.key'`. `get rs` mein purana ReplicaSet `0`: purane Pods bhi hat chuke hain. Crash wale Pod mein `exec` nahi chalta (container chal hi nahi raha). Secret ki file Kubernetes root (uid 0, group 0) ke naam se banata hai, aur `0400` = sirf owner (root) padhe.

**Hint**  
App ka user badalna nahi hai (audit). File ka owner Kubernetes tay karta hai. Pod ke `securityContext` mein kaunsi setting volume ki files ka **group** badalti hai?

<details><summary>Solution aur check</summary>

`signer.yaml` mein `securityContext` ke andar ek line jodo:

```yaml
      securityContext:
        runAsNonRoot: true
        runAsUser: 10001
        runAsGroup: 10001
        fsGroup: 10001
```

```bash
kubectl apply -f signer.yaml
kubectl -n lab60 rollout status deploy/signer
kubectl -n lab60 logs <naya-pod>
kubectl -n lab60 exec <naya-pod> -- ls -ln /etc/tls/..data/
./verify.sh
```

Ya seedha:

```bash
./solution/steps.sh
```

Kyun chalta hai: `fsGroup` lagane par Kubernetes volume ki files ka group 10001 kar deta hai, aur group ko padhne ki permission jod deta hai. Kind par file `-r--r----- 1 0 10001` ban gayi (mode 0440). App root nahi hai, sirf group ki permission se padhti hai. Logs mein `signer ready: key 114 bytes, port 8443`.

Galat raaste (verify ❌):
- `defaultMode: 0444`: crash band, par ab Pod ka koi bhi user key padh sakta hai. Audit ka matlab hi khatam.
- `runAsUser: 0` (root wapas): audit fail. `runAsNonRoot: true` ke saath toh Pod start hi nahi hota (`CreateContainerConfigError`).
- `defaultMode: 400` (bina 0): YAML ise decimal maanta hai = octal 0620. Matlab galat permission.

</details>

## Cleanup

```bash
kubectl delete ns lab60
```
