@echo off
cd /d C:\Users\User\Documents\3d-life-sim-work\wt2-performance
node scripts/input-latency.mjs benchmarks/results/rtx5090-input-latency.json > latency.log 2>&1
node scripts/init-cost.mjs benchmarks/results/rtx5090-init-cost.json > initcost.log 2>&1
node scripts/sustained-run.mjs benchmarks/results/rtx5090-sustained-run.json > sustained.log 2>&1
echo DONE > chain.done
