# Lab 70 · Refund ka raasta kabhi bana hi nahi

Support par 40 tickets: "refund link kholo toh 404 page". Refund team ne 3 din pehle naya route `/refunds` joda tha (PR #812), aur CI pipeline hari thi. Pichhle hafte cluster upgrade hua tha.

**Raasta**  
Repo ki file abhi bhi `extensions/v1beta1` mein hai. Yeh Ingress API Kubernetes 1.22 mein hat gayi, toh CI ka `kubectl apply` 3 din se fail ho raha hai. Step par `allow_failure: true` tha, isliye pipeline hari dikhi. Live Ingress mein sirf `/` hai: `/refunds/R-1001` bhi pay-web par jaata hai.

## Lab shuru karo

```bash
cd real-labs/70-ingress-api
./setup.sh
```

Setup har baar `lab70` naya banata hai, aur `pay-web-ingress.yaml` ko saaf copy (`pay-web-ingress.orig.yaml`) se bharta hai. Kind mein ingress controller nahi hai, isliye `./smoke-test.sh` Ingress ke rules padh kar batata hai ki kaunsa URL kahan jaayega.

## Dikkat dhoondho

```bash
./smoke-test.sh                                  # /refunds → pay-web (FAIL)
kubectl apply -f pay-web-ingress.yaml            # CI wala error khud dekho
kubectl -n lab70 describe ingress pay-web        # live mein sirf /
kubectl api-resources | grep -i ingress          # ab sirf networking.k8s.io/v1
./verify.sh
```

**Dikhna chahiye**  
`no matches for kind "Ingress" in version "extensions/v1beta1"` aur `ensure CRDs are installed first`.

**Hint**  
Sirf `apiVersion` badalna kaafi nahi. v1 mein backend ka roop badal gaya: `backend.service.name` aur `backend.service.port.name` (ya `number`). Har path par `pathType` bhi zaroori hai. `kubectl explain ingress.spec.rules.http.paths` dekho.

<details><summary>Solution aur check</summary>

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: pay-web
  namespace: lab70
  annotations:
    kubernetes.io/ingress.class: nginx
spec:
  rules:
  - host: pay.chaipay.example
    http:
      paths:
      - path: /refunds
        pathType: Prefix
        backend:
          service:
            name: pay-refunds
            port:
              name: http
      - path: /
        pathType: Prefix
        backend:
          service:
            name: pay-web
            port:
              name: http
```

```bash
kubectl apply -f pay-web-ingress.yaml           # configured
./smoke-test.sh                                 # SMOKE OK
./verify.sh
```

Ya seedha:

```bash
./solution/steps.sh
```

Kyun chalta hai: file ab us API version mein hai jo cluster jaanta hai, toh CI phir se apply kar sakta hai. `Prefix` se `/refunds` aur uske neeche ke saare URL (`/refunds/R-1001`) pay-refunds par jaate hain. Sabse lamba match jeetta hai, isliye `/` baaki sab le leta hai.

Doosra sahi raasta (verify ✅): annotation ki jagah `spec.ingressClassName: nginx`, aur `port.number: 80`.

Galat raaste (verify ❌ ya apply hi fail):
- Sirf `apiVersion: networking.k8s.io/v1`: `strict decoding error: unknown field "spec.rules[0].http.paths[0].backend.serviceName"`.
- `pathType` nahi diya: `pathType: Required value: pathType must be specified`.
- `port: {number: http}`: `unrecognized type: int32`. Naam ke liye `name: http`.
- `pathType: prefix` (chhota p): `Unsupported value: "prefix"`.
- `/refunds` par `pathType: Exact`: apply chalta hai, par `/refunds/R-1001` abhi bhi pay-web par. Smoke ❌.
- `kubectl edit ingress pay-web`: live theek, par file purani. CI ka agla run phir fail, aur `kubectl diff` ❌.
- Ingress delete karke banaya: beech mein poori site band.

Asli prod mein: upgrade se pehle hatne wali APIs dhoondho (pluto ya kubent jaise tools), aur deploy step par `allow_failure` kabhi mat lagao.

</details>

## Cleanup

```bash
kubectl delete ns lab70
```
