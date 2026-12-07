# Lab 39 · Permission mili, par galat reporter ko

Reporter app har 5 second mein namespace ke Pods ki list padhta hai. RBAC ki file ek purane setup se copy hui. Ab reporter ko HTTP 403 milta hai.

**Raasta**  
reporter Pod → ServiceAccount token → API server → RoleBinding → Role (pods: get, list)

## Lab shuru karo

```bash
cd real-labs/39-rbac-subject
kubectl apply -f setup.yaml
kubectl -n lab39 rollout status deploy/reporter
```

## Dikkat dhoondho

```bash
kubectl -n lab39 logs deploy/reporter --tail=2
kubectl -n lab39 auth can-i list pods --as=system:serviceaccount:lab39:reporter
kubectl -n lab39 get rolebinding -o wide
kubectl -n lab39 describe rolebinding reporter-pods
./verify.sh
```

**Dikhna chahiye**  
Log mein `report failed: HTTP 403` aur "pods is forbidden" hai. `auth can-i` "no" kehta hai.

**Hint**  
ServiceAccount ka poora naam namespace ke saath hota hai: `system:serviceaccount:NAMESPACE:NAAM`. RoleBinding ke Subjects mein namespace padho.

<details><summary>Solution aur check</summary>

RoleBinding ka subject `default/reporter` hai. Asli reporter `lab39` mein chalta hai. Solution subject ka namespace `lab39` karta hai.

```bash
./solution/steps.sh
./verify.sh
```

roleRef badalna kaam nahi karta: API "field is immutable" bolti hai. Nayi RoleBinding banana bhi chalta hai (`--serviceaccount=lab39:reporter`). Verify teen cheezein jaanchta hai: reporter pods list kar sake, Secrets na padh sake, aur log mein `report ok` aaye. cluster-admin dena report chala deta hai, par Secrets bhi khol deta hai. Verify use fail karta hai.

</details>

## Cleanup

```bash
kubectl delete ns lab39
```
