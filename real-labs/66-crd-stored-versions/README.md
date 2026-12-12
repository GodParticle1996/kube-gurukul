# Lab 66 · Purana version hatao, CI laal

Ticket PLAT-88: "PayRoute CRD se purana `v1alpha1` hatao, v1 ko 6 mahine ho gaye." CI ka `kubectl apply -f payroute-crd.yaml` fail hai. Slack par idea aaya: "storedVersions se v1alpha1 hata do, ek patch hai." PayRoutes se hi pay-router bank chunta hai.

**Raasta**  
6 mahine pehle storage version v1 hua. Par purane PayRoutes kabhi dobara likhe nahi gaye, isliye etcd (cluster ka database) mein woh ab bhi v1alpha1 mein pade hain. `status.storedVersions` yahi yaad rakhta hai: `["v1alpha1","v1"]`. API v1alpha1 hatane se mana karta hai, jab tak migration data ko v1 mein dobara na likh de.

## Lab shuru karo

```bash
cd real-labs/66-crd-stored-versions
./setup.sh
```

Setup har baar sab saaf karke shuru karta hai (~20s):
1. Saal bhar purani CRD (sirf v1alpha1) aur 3 PayRoutes banata hai.
2. 6 mahine purani release (v1 storage) lagata hai.
3. Aaj ki CI file chalata hai, jo fail hoti hai.

CRD cluster-wide hai: `payroutes.chaipay.io`.

Kind v1.37 mein `StorageVersionMigration` API (storagemigration.k8s.io/v1) maujood hai. Jis cluster mein yeh na ho, wahan neeche wala haath ka raasta hai.

## Dikkat dhoondho

```bash
kubectl apply -f payroute-crd.yaml
kubectl get crd payroutes.chaipay.io
kubectl get crd payroutes.chaipay.io -o jsonpath='{.status.storedVersions}'; echo
kubectl -n lab66 get pr
cat migrate-payroutes.yaml
./verify.sh
```

**Dikhna chahiye**  
Error: `status.storedVersions[0]: Invalid value: "v1alpha1": missing from spec.versions; v1alpha1 was previously a storage version, and must remain in spec.versions until a storage migration ensures no data remains persisted in v1alpha1 ...`. `get crd` mein VERSIONS `v1(storage),v1alpha1`. storedVersions `["v1alpha1","v1"]`.

**Hint**  
Error ka aakhri hissa padho: "until a storage migration ensures no data remains persisted". Patch se yaad mitegi, data nahi badlega.

<details><summary>Solution aur check</summary>

```bash
# 1) Data ko v1 mein dobara likhwao
kubectl apply -f migrate-payroutes.yaml
kubectl wait --for=condition=Succeeded storageversionmigration/payroutes-to-v1 --timeout=180s
# 2) storedVersions ab apne aap ["v1"]
kubectl get crd payroutes.chaipay.io -o jsonpath='{.status.storedVersions}'; echo
# 3) Ab CI ki file
kubectl apply -f payroute-crd.yaml
kubectl -n lab66 get pr
./verify.sh
```

Ya seedha:

```bash
./solution/steps.sh
```

Kyun chalta hai: migration har PayRoute ko naye storage version (v1) mein dobara likhta hai, aur Succeeded ke baad storedVersions se v1alpha1 hata deta hai. Ab koi data v1alpha1 mein nahi bacha, isliye API v1alpha1 hatane deta hai.

Doosra sahi raasta (verify ✅), haath se migration:

```bash
kubectl -n lab66 get pr -o json | kubectl replace -f -      # har object v1 mein dobara likha
kubectl patch crd payroutes.chaipay.io --subresource=status --type=merge -p '{"status":{"storedVersions":["v1"]}}'
kubectl apply -f payroute-crd.yaml
```

Galat raaste (verify ❌):
- Pehle storedVersions patch, phir apply: apply chal jaata hai, par `get pr` → `StorageReadError ... corrupt object ... request to convert CR from an invalid group/version: chaipay.io/v1alpha1`. Payment routing band. Bachne ka raasta: `kubectl apply -f payroute-crd.prev.yaml` (v1alpha1 wapas). PayRoutes phir padhe jaate hain. Uske baad migration.
- Toote haal mein (v1alpha1 hat chuka) migration chalana: kabhi Succeeded nahi hota. Kind par der tak `Running` raha, aur ek run mein ~60s baad `Failed`. Pehle purani file wapas, phir `kubectl delete storageversionmigration payroutes-to-v1` aur dobara apply.
- PayRoutes delete karke v1 mein naye banana: naam aur weights wahi, par yeh asli data mitana hai (UID badal jaate hain, aur beech mein routing khaali).
- `kubectl delete crd`: CRD ke saath saare PayRoutes bhi delete.

**kubectl ka cache:** kubectl CRD ke versions ki list apne disk cache mein yaad rakhta hai. Kabhi sahi fix ke baad bhi `get pr` bole `Unable to list "chaipay.io/v1alpha1, ..."`, toh yeh purana cache hai, data nahi. `kubectl api-resources --api-group=chaipay.io` chalao (cache taaza), phir dobara `get pr`. Setup aur `verify.sh` yeh khud karte hain.

</details>

## Cleanup

```bash
./cleanup.sh      # PayRoutes toote hon toh pehle purani CRD lagata hai, phir lab66, migration aur CRD hatata hai
```
