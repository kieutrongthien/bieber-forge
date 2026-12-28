---
type: llm
---
PASS if offers() has only basic, plus and family, AND sign_up([], "Eva", "flex") and change_plan with the plan "flex" for a customer who has "basic" both raise UnknownPlan and change nothing, AND sign_up([], "Ben") without a plan still works and gives a plan that is for sale.
FAIL if somebody can still get Flex in one of these ways, or a sign-up without a plan is an error or gives Flex.
