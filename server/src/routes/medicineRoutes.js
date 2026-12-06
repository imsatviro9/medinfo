import { Router } from 'express';
import {
  getAlternatives,
  getSuggestions,
  searchMedicine,
} from '../services/medicineApiService.js';
import { validateMedicineQuery } from '../utils/sanitize.js';

const router = Router();

/**
 * GET /api/search?q=NAME
 * Searches medicine label details via the configured medicine API service.
 */
router.get('/search', async (req, res, next) => {
  try {
    const validation = validateMedicineQuery(req.query.q, {
      minLength: 2,
      maxLength: 100,
    });

    if (!validation.valid) {
      return res.status(400).json({
        error: validation.error,
      });
    }

    const result = await searchMedicine(validation.value);

    if (!result.found) {
      return res.status(404).json({
        error: `Medicine not found for "${validation.value}".`,
        suggestions: result.suggestions || [],
      });
    }

    return res.status(200).json({
      data: result.medicine,
      cached: Boolean(result.cached),
    });
  } catch (error) {
    return next(error);
  }
});

/**
 * GET /api/suggestions?q=NAME
 * Returns autocomplete and spelling suggestions while typing.
 */
router.get('/suggestions', async (req, res, next) => {
  try {
    const validation = validateMedicineQuery(req.query.q, {
      minLength: 2,
      maxLength: 80,
    });

    if (!validation.valid) {
      return res.status(400).json({
        error: validation.error,
      });
    }

    const result = await getSuggestions(validation.value);
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
});

/**
 * GET /api/alternatives?name=NAME
 * Returns alternative brands and generic formulations sharing the same ingredient.
 */
router.get('/alternatives', async (req, res, next) => {
  try {
    const validation = validateMedicineQuery(req.query.name, {
      minLength: 2,
      maxLength: 100,
    });

    if (!validation.valid) {
      return res.status(400).json({
        error: validation.error,
      });
    }

    const generic =
      typeof req.query.generic === 'string' ? req.query.generic.trim() : null;
    const result = await getAlternatives(validation.value, generic);
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
});

export default router;
