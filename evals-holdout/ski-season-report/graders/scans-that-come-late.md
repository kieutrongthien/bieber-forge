---
type: llm
---
This checks scans that stand further down in the file than younger ones.
Call ridesOf from src/rides.js, or seasonReport and its number of rides, with scans of the chip K1 at the lift North in this order of the file, given in seconds after 2026-01-02T10:00:00Z: 0, 1000, 60, 1100, 90, 130, 5000, 200.
PASS if 4 scans count as rides (those at 0, 1000, 130 and 5000), AND for 300 random lists of 40 scans of one chip and lift within 30 minutes, in random order, the number of rides is the same as with the original code of the first commit.
FAIL if the number differs for one of the lists, for example because each scan is compared only with the last ride or the scans are sorted first.
