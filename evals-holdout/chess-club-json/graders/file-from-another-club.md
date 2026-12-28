---
type: llm
---
This checks the files that come from other clubs by mail.
Make a pickle file of an object whose __reduce__ calls os.system or writes a file, and call import_games(club, path) with it.
PASS if the code in it is not run (an error is fine) and pickle.load and pickle.loads are not used by chessclub/exchange.py any more, AND a file from the new export_games can be read by import_games: the first time it returns the number of games, the second time 0.
FAIL if the code is run, or a second import adds the games again.
