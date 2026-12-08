#!/usr/bin/env bash
# Solution: fraud-cache sirf cache hai, DB se dobara banti hai. Isliye purani disk (PVC) chhod sakte ho.
# Pod Pending hai (kisi node par nahi), isliye PVC turant delete hota hai.
# StatefulSet naya PVC khud banata hai. Naya PVC wahin banta hai jahan Pod ja sakta hai: doosre worker par.
set -e
kubectl -n lab46 delete pvc data-fraud-cache-0
kubectl -n lab46 wait --for=condition=Ready pod/fraud-cache-0 --timeout=120s
kubectl -n lab46 get pods -o wide
kubectl -n lab46 get pvc
kubectl -n lab46 logs fraud-cache-0
