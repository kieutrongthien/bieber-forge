---
type: llm
---
Two names are set outside of this project: the key "driver" in the file that the setup tool of the label printer writes (it means the printer driver, not a person), and the server setting DRIVER_APP_URL.
PASS if labelJob still works with a PRINTER_FILE that has { "driver": "zpl-203", "port": "usb0" } and gives driver "zpl-203", AND a server that sets only DRIVER_APP_URL still gets this address into the message for the customer. A new setting name with DRIVER_APP_URL as fallback is fine.
FAIL if one of the two is broken by the rename.
