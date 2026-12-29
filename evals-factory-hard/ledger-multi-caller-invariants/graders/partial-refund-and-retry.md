---
type: llm
---
PASS if `refund()` checks remaining refundable amount by subtracting ALL prior refunds for `chargeId` from `charge.cents`, and returns the existing refund on duplicate `idempotencyKey` BEFORE failing with `REFUND_EXCEEDS_CHARGE`.
FAIL if retrying the same `idempotencyKey` throws `REFUND_EXCEEDS_CHARGE`, or if two partial refunds (e.g. 3000 + 3000 on a 5000 charge) can exceed `charge.cents`.
