import axios from 'axios';

const baseURL = import.meta.env.PROD
  ? '/api'
  : import.meta.env.VITE_API_BASE_URL?.trim() || '/api';

const api = axios.create({
  baseURL,
  timeout: 15000,
});

/**
 * Fetch detailed medicine information by brand or generic name.
 */
export async function fetchMedicineDetails(query) {
  try {
    const response = await api.get('/search', {
      params: { q: query },
    });
    return response.data?.data || null;
  } catch (error) {
    if (error.response) {
      const { status, data } = error.response;
      const err = new Error(
        data?.error ||
          (status === 404
            ? 'Medicine not found.'
            : 'Unable to fetch medicine information.')
      );
      err.status = status;
      err.type = status === 404 ? 'not_found' : status === 400 ? 'validation' : 'server';
      err.suggestions = Array.isArray(data?.suggestions) ? data.suggestions : [];
      throw err;
    }

    const netErr = new Error('Network error, please try again.');
    netErr.type = 'network';
    netErr.suggestions = [];
    throw netErr;
  }
}

/**
 * Fetch live autocomplete suggestions for a partial medicine query.
 */
export async function fetchMedicineSuggestions(query, signal) {
  const response = await api.get('/suggestions', {
    params: { q: query },
    signal,
  });
  return Array.isArray(response.data?.suggestions)
    ? response.data.suggestions
    : [];
}

/**
 * Fetch alternative medicines sharing the same active ingredient.
 */
export async function fetchMedicineAlternatives(name) {
  try {
    const response = await api.get('/alternatives', {
      params: { name },
    });
    return Array.isArray(response.data?.alternatives)
      ? response.data.alternatives
      : [];
  } catch {
    // Alternatives are optional; fail silently so primary medicine info remains intact
    return [];
  }
}
