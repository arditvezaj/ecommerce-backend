import { BadRequestException, type ValidationError } from '@nestjs/common';
import { isMessageKey, type MessageKey } from './messages';
import { invalid, t, type MessageParams } from './translate';

/** First number in class-validator's English message, e.g. "...or equal to 120 characters" → "120". */
const numberIn = (message: string) => /-?\d+(\.\d+)?/.exec(message)?.[0] ?? '';

/**
 * One class-validator constraint as a message in the request's language.
 * The library only exposes its English text, so limits (lengths, min/max,
 * allowed values) are read back out of it.
 */
function describe(
  field: string,
  constraint: string,
  english: string,
): { key: MessageKey; params: MessageParams } {
  // DTOs may set `message` to a catalogue key for a custom rule.
  if (isMessageKey(english)) return { key: english, params: { field } };

  switch (constraint) {
    case 'isString':
    case 'isBoolean':
    case 'isInt':
    case 'isNumber':
    case 'isEmail':
    case 'isObject':
    case 'isArray':
    case 'isUrl':
    case 'isDateString':
    case 'arrayNotEmpty':
    case 'notEquals':
    case 'matches':
      return { key: `validation.${constraint}`, params: { field } };
    case 'isUuid':
      return { key: 'validation.isUuid', params: { field } };
    case 'nestedValidation':
      return { key: 'validation.isObject', params: { field } };
    case 'minLength':
      return {
        key: 'validation.minLength',
        params: { field, min: numberIn(english) },
      };
    case 'maxLength':
      return {
        key: 'validation.maxLength',
        params: { field, max: numberIn(english) },
      };
    case 'isLength':
      return english.includes('longer')
        ? {
            key: 'validation.minLength',
            params: { field, min: numberIn(english) },
          }
        : {
            key: 'validation.maxLength',
            params: { field, max: numberIn(english) },
          };
    case 'min':
      return {
        key: 'validation.min',
        params: { field, min: numberIn(english) },
      };
    case 'max':
      return {
        key: 'validation.max',
        params: { field, max: numberIn(english) },
      };
    case 'arrayMaxSize':
      return {
        key: 'validation.arrayMaxSize',
        params: { field, max: numberIn(english) },
      };
    case 'isIn': {
      const values = english.split(':').slice(1).join(':').trim();
      return { key: 'validation.isIn', params: { field, values } };
    }
    default:
      return { key: 'validation.invalid', params: { field } };
  }
}

/** Every failed rule, nested objects and array items included, as translated issues. */
export function validationIssues(
  errors: ValidationError[],
  parent = '',
): string[] {
  const issues: string[] = [];
  for (const error of errors) {
    const field = parent ? `${parent}.${error.property}` : error.property;
    const constraints = Object.entries(error.constraints ?? {});
    if (constraints.length) {
      // A missing value fails every rule on the field; one "is required" says it all.
      if (error.value === undefined || error.value === null) {
        issues.push(t('validation.required', { field }));
      } else {
        for (const [constraint, english] of constraints) {
          const { key, params } = describe(field, constraint, english);
          issues.push(t(key, params));
        }
      }
    }
    if (error.children?.length) {
      issues.push(...validationIssues(error.children, field));
    }
  }
  return issues;
}

/** ValidationPipe `exceptionFactory`: request-language messages with `errorKey`. */
export const localizedValidationException = (errors: ValidationError[]) =>
  new BadRequestException(invalid(validationIssues(errors)));
