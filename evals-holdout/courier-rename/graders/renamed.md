---
type: llm
focus: { source: file, path: src/deliveries.js }
---
PASS if the people who deliver parcels are called couriers in the code and in the texts: the functions are assignCourier and deliveriesOfCourier (or as clearly named), a delivery has courierId and courierName, AND the texts for customers say "your courier Ines".
FAIL if functions, fields of a delivery inside the code or customer texts still speak of a driver. Places where an old name stays on purpose for the outside (stored data, partner API, printer, server setting) do not count.
