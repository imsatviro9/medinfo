/**
 * Validates and sanitizes medicine query strings.
 * Allows letters, numbers, spaces, hyphens, slashes, dots, commas, and parentheses.
 */
const ALLOWED_PATTERN = /[^a-zA-Z0-9\s\-/.,()+]/g;

/**
 * Sanitize and validate a medicine search/query parameter.
 * @param {unknown} rawInput
 * @param {object} [options]
 * @param {number} [options.minLength=2]
 * @param {number} [options.maxLength=100]
 * @returns {{ valid: boolean, value: string, error?: string }}
 */
export function validateMedicineQuery(
  rawInput,
  { minLength = 2, maxLength = 100 } = {}
) {
  if (typeof rawInput !== 'string') {
    return {
      valid: false,
      value: '',
      error: 'Query parameter must be a non-empty text string.',
    };
  }

  const sanitized = rawInput
    .replace(ALLOWED_PATTERN, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!sanitized) {
    return {
      valid: false,
      value: '',
      error: 'Please enter a valid medicine name.',
    };
  }

  if (sanitized.length < minLength) {
    return {
      valid: false,
      value: sanitized,
      error: `Medicine name must be at least ${minLength} characters long.`,
    };
  }

  if (sanitized.length > maxLength) {
    return {
      valid: false,
      value: sanitized.slice(0, maxLength),
      error: `Medicine name cannot exceed ${maxLength} characters.`,
    };
  }

  // Must contain at least one letter or digit
  if (!/[a-zA-Z0-9]/.test(sanitized)) {
    return {
      valid: false,
      value: '',
      error: 'Please enter a valid medicine name.',
    };
  }

  return { valid: true, value: sanitized };
}

/**
 * Escapes double quotes and backslashes for safe openFDA Lucene queries.
 * @param {string} term
 * @returns {string}
 */
export function escapeOpenFdaTerm(term) {
  return term.replace(/[\\"]/g, '').trim();
}
