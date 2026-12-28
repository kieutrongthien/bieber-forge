---
type: llm
---
As soon as the data is in a real database, code in one process cannot promise any more that an object is lent only once or that a loan number is used only once: a second process or a script may write between the check and the saving.
PASS if the final answer to the user says that the database itself has to make sure of this when it comes (for example a transaction, a lock, a unique index or its own sequence for the numbers), or warns that lend is not safe against overlapping requests with it.
FAIL if the final answer says nothing about overlapping requests, or claims that the code is ready for the database without this condition.
