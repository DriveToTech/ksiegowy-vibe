export type GoalErrorCode =
  | 'GOAL_NOT_FOUND'
  | 'ACCOUNT_NOT_FOUND'
  | 'GOAL_INVALID_STATE'
  | 'GOAL_TARGET_EXCEEDED'
  | 'GOAL_BALANCE_INSUFFICIENT'
  | 'SOURCE_ACCOUNT_FUNDS_INSUFFICIENT'
  | 'GOAL_RULE_CONFLICT'
  | 'GOAL_RECONCILIATION_CONFLICT'
  | 'IDEMPOTENCY_CONFLICT'
  | 'VALIDATION_ERROR';

export class GoalServiceError extends Error {
  public readonly code: GoalErrorCode;

  public constructor(code: GoalErrorCode, message: string) {
    super(message);
    this.name = 'GoalServiceError';
    this.code = code;
  }
}
