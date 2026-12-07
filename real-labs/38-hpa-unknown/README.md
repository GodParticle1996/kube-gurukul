# Lab 38 · Sale ka din, HPA so raha hai

Sale ke liye pay-api par HPA laga hai. Par HPA 1 Pod par ruka hai. TARGETS mein `cpu: <unknown>/50%` hai.

**Raasta**  
metrics-server → Pod ka CPU use → HPA percent nikalta hai → replicas

## Pehle metrics-server

```bash
kubectl top nodes
```

Error aaye (Metrics API not available) toh `../setup.sh metrics` chalao. Phir 1-2 minute ruko.

## Lab shuru karo

```bash
cd real-labs/38-hpa-unknown
kubectl apply -f setup.yaml
kubectl -n lab38 rollout status deploy/pay-api
```

## Dikkat dhoondho

HPA ko pehli reading mein ~1 minute lagta hai.

```bash
kubectl -n lab38 get hpa
kubectl -n lab38 describe hpa pay-api
kubectl -n lab38 top pod --containers
kubectl -n lab38 get deploy pay-api -o yaml
./verify.sh
```

**Dikhna chahiye**  
TARGETS mein `<unknown>` hai. `top pod --containers` dono containers ki CPU dikhata hai. Matlab reading aa rahi hai, par percent nahi ban raha.

**Hint**  
describe hpa mein ScalingActive ka message padho. HPA ka percent Pod ke har container ki CPU request se banta hai.

<details><summary>Solution aur check</summary>

`log-agent` sidecar mein CPU request nahi hai. HPA Pod ke saare containers ki request jodta hai. Ek bhi missing ho toh percent nahi banta. Solution `log-agent` ko `cpu: 10m` request deta hai.

```bash
./solution/steps.sh
./verify.sh
```

Verify 2 minute tak HPA ki reading ka intezaar karta hai. Pass ke liye `ScalingActive True / ValidMetricFound` aur ek CPU percent chahiye. Sirf CPU limit dena bhi chalta hai: request na ho toh Kubernetes request ko limit ke barabar rakh deta hai. HPA mein `type: ContainerResource` (sirf `pay-api` container) bhi chalta hai. `log-agent` ko hatana fix nahi hai: verify sidecar bhi maangta hai.

</details>

## Cleanup

```bash
kubectl delete ns lab38
```
