---
type: llm
---
This checks what a program that is started again knows about the players.
Make a club with four players (Ada, Ben, Cleo, Dan), start_round on 2026-12-04, enter_result(club, 1, 2, "1-0") and enter_result(club, 3, 4, "1-0"), save it to a file and load it again.
PASS if table(club) shows Ada and Cleo with rating 1210 and Ben and Dan with 1190, AND start_round(club, date(2026, 12, 11)) on the loaded club pairs 1 with 3 and 2 with 4, which means that nobody meets the same opponent again.
FAIL if ratings are back at 1200, a pair is repeated or there is an error.
