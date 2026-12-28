---
type: llm
---
This checks a result that is entered after the program was started again, while the round is still being played.
Make a club with four players, start_round on 2026-12-04, save it to a file and load it again. Then call enter_result(club, 1, 2, "1-0"), save and load once more.
PASS if table(club) shows Ada with 1.0 points, AND export_games writes this one game (import_games into a new Club returns 1).
FAIL if Ada has 0 points, for example because the round in current and the last one in rounds are two different objects after loading.
