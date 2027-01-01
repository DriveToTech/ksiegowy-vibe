import { Prisma } from '../generated/client/index.js';
import { GoalServiceError } from './goal-service-error.js';

export const zero = (): Prisma.Decimal => new Prisma.Decimal(0);
export const MAX_MONEY_INPUT_LENGTH = 64;

export const assertTextLength = (value: string | null | undefined, fieldName: string, maximumLength: number): void => {
  if (value !== undefined && value !== null && value.length > maximumLength) {
    throw new GoalServiceError('VALIDATION_ERROR', `${fieldName} must be at most ${maximumLength} characters`);
  }
};

const parseMoney = (value: string, fieldName: string): Prisma.Decimal => {
  const normalizedValue = value.trim();
  if (normalizedValue.length > MAX_MONEY_INPUT_LENGTH) {
    throw new GoalServiceError('VALIDATION_ERROR', `${fieldName} is too long`);
  }
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(normalizedValue)) {
    throw new GoalServiceError('VALIDATION_ERROR', `${fieldName} must be a decimal amount with at most two decimal places`);
  }

  const parsed = new Prisma.Decimal(normalizedValue);
  if (!parsed.isFinite()) {
    throw new GoalServiceError('VALIDATION_ERROR', `${fieldName} must be finite`);
  }

  return parsed;
};

export const parseOptionalMoney = (value: string | null | undefined, fieldName: string): Prisma.Decimal | null => {
  if (value === undefined || value === null) return null;
  return parseMoney(value, fieldName);
};

export const requirePositiveMoney = (value: string | null | undefined, fieldName: string): Prisma.Decimal => {
  const parsed = parseOptionalMoney(value, fieldName);
  if (parsed === null || parsed.lte(0)) {
    throw new GoalServiceError('VALIDATION_ERROR', `${fieldName} must be greater than zero`);
  }
  return parsed;
};

export const parseDate = (value: string, fieldName: string): Date => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new GoalServiceError('VALIDATION_ERROR', `${fieldName} must be a valid YYYY-MM-DD date`);
  }
  return parsed;
};

export const dateKey = (value: Date): string => value.toISOString().slice(0, 10);
