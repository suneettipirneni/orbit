# Updating a query after a local card edit

Run from the workspace root with the native build prerequisites installed.
The isolated npm prefix keeps D2TS out of the app and its dependency graph.

```sh
(cd packages/anki-core && node native/build.ts --debug)
export D2_PREFIX="$(mktemp -d)"
npm install --prefix "$D2_PREFIX" --ignore-scripts --no-audit --no-fund @electric-sql/d2ts@0.1.8
for mode in sql rows delta d2 seeded table; do
  node packages/sync-client/bench/cards.mjs "$mode" 100000 200
done
```

Each process creates a disposable Anki collection with 100,000 synthetic
card rows. Half match `queue = 2 AND due <= 50`. Each edit moves one card
across that boundary. Every initial count and all 220 updates per process
matched an independent SQLite count. The first 20 edits warm up the process.

One run on an Apple M1, Node 24.22.3, debug native binding. Times in ms.
Peak memory is process high-water RSS in MiB, including setup and validation.

| Strategy                                         | Initial | Median edit | p95 edit | Peak MiB |
| ------------------------------------------------ | ------: | ----------: | -------: | -------: |
| Reload, filter and sort all rows on table change |  165.29 |     146.789 |  152.356 |      487 |
| Orbit maintained filtered list                   |  165.73 |       0.259 |    0.363 |      245 |
| Reread SQL count on table change                 |    8.19 |       7.429 |    7.672 |      132 |
| SQL count plus benchmark-only TS counter         |    8.13 |       0.135 |    0.173 |      132 |
| D2TS count initialized from all rows             |  219.16 |       0.165 |    0.249 |      259 |
| D2TS count initialized with SQL count            |   18.37 |       0.162 |    0.232 |      136 |

The first two strategies retain an ordered list and report its length.
The others compute only the count. The weighted D2TS seed works because
each filtered card has the same contribution. It cannot initialize a
general join. The small TS counter is a control for this one predicate.

Initial time includes the first query and any dynamic D2TS import. Edit
time starts before the native SQL write and ends at the updated result,
including change capture, bridge serialization and incremental work.
The verification query runs outside that timer and can warm SQLite pages.
No network, React render, scheduler or real grade is involved. These
results support incremental maintenance for warm views. They do not
predict Home latency or establish a winner for more complex joins.
