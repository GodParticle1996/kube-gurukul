# Lab 41 · Shell ne SIGTERM nigal liya

Notify worker SMS bhejta hai. Uske script mein SIGTERM ka handler hai: signal mile toh chalu job poora karke band ho. Par har deploy par Pod ~30 second baad marta hai, aur chalu SMS beech mein kat jaata hai.

**Raasta**  
kubelet → SIGTERM → container ka PID 1 (`sh -c`) → ❌ worker tak nahi pahunchta → 30s baad SIGKILL

## Lab shuru karo

```bash
cd real-labs/41-pid1-sigterm
kubectl apply -f setup.yaml
kubectl -n lab41 rollout status deploy/notify
```

## Dikkat dhoondho

```bash
./shutdown-test.sh
kubectl -n lab41 exec deploy/notify -- ps
kubectl -n lab41 exec deploy/notify -- cat /app/worker.sh
./verify.sh
```

**Dikhna chahiye**  
Shutdown test: `Band hone mein 31s lage.` Aakhri log `job N: SMS bhej raha` hai, `done` nahi, aur `SIGTERM mila` kahin nahi. `ps` mein PID 1 `sh -c echo "notify v7 start" sh /app/worker.sh ...` hai, aur worker PID 11 hai.

**Hint**  
Kubernetes SIGTERM sirf PID 1 ko bhejta hai. Yahan PID 1 shell hai, jo signal aage nahi bhejta. Worker khud PID 1 kaise bane?

<details><summary>Solution aur check</summary>

Worker wali line ke aage `exec` lagao: `exec sh /app/worker.sh`. Shell khud worker ban jaata hai, aur SIGTERM seedha worker ko milta hai.

```bash
./solution/steps.sh
./shutdown-test.sh
./verify.sh
```

Command mein seedha worker likhna bhi chalta hai: `command: ["sh", "/app/worker.sh"]`, bina args. Trap wrapper bhi chalta hai (`sh /app/worker.sh &`, `trap "kill -TERM $W" TERM`, `wait`). Grace period 45 karna fix nahi: Pod 46s mein marta hai, job phir bhi kat-ta hai. preStop `sleep 5` bhi nahi: signal ab bhi shell ko jaata hai. Worker ko aakhri line banana (neeche ka `echo` hatana) bhi kaam nahi karta: busybox `sh` khud `exec` nahi karta.

</details>

## Cleanup

```bash
kubectl delete ns lab41
rm -f shutdown.log
```
