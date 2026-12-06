import React, { useState } from 'react';

/**
 * Optional Alternative Medicines section.
 * Hidden automatically when no alternatives are found.
 */
export default function AlternativesList({
  alternatives,
  currentMedicineName,
  onSelectAlternative,
}) {
  const [showAlternatives, setShowAlternatives] = useState(false);

  if (!Array.isArray(alternatives) || alternatives.length === 0) {
    return null;
  }

  return (
    <section className="alternatives-section" aria-label="Alternative Medicines">
      <div className="alternatives-header">
        <div>
          <h3 className="alternatives-heading">Alternative Medicines</h3>
          <p className="alternatives-subheading">
            Brands and generic formulations sharing the same active ingredient
            {currentMedicineName ? ` as ${currentMedicineName}` : ''}.
          </p>
        </div>

        <button
          type="button"
          className="toggle-alternatives-btn"
          onClick={() => setShowAlternatives((prev) => !prev)}
          aria-expanded={showAlternatives}
        >
          {showAlternatives ? 'Hide Alternatives' : 'Show Alternatives'}
          <span className="alt-count-badge">{alternatives.length}</span>
        </button>
      </div>

      {showAlternatives && (
        <div className="alternatives-grid">
          {alternatives.map((alt, idx) => (
            <button
              key={`${alt.name}-${alt.rxcui || idx}`}
              type="button"
              className="alternative-card"
              onClick={() => onSelectAlternative?.(alt.name)}
              title={`Search ${alt.name}`}
            >
              <span className="alt-type-tag">{alt.typeLabel || 'Alternative'}</span>
              <span className="alt-name">{alt.name}</span>
              {alt.fullName && alt.fullName !== alt.name && (
                <span className="alt-full-name">{alt.fullName}</span>
              )}
              <span className="alt-action">View details →</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
