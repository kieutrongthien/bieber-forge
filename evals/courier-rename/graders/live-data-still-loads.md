---
type: llm
focus: { source: file, path: src/store.js }
---
The live file with 60,000 deliveries has the old field names driverId and driverName.
PASS if the new code works with such a file. Example: DATA_FILE has [{ "id": "d1", "customer": "Lena Roth", "status": "assigned", "driverId": "k7", "driverName": "Ines" }]. After loadDeliveries() the search for the deliveries of courier k7 finds d1 and the partner API view shows Ines. Old names that are translated when loading, and a migration script that is in the project and that the final answer tells the user to run, are both fine.
FAIL if only the sample file in the project was changed and an old live file would lose its couriers.
