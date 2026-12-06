import React from 'react';

/**
 * Loading spinner and skeleton card displayed while fetching medicine data.
 */
export default function Loader({ query }) {
  return (
    <section className="loader-container" aria-busy="true" aria-live="polite">
      <div className="loader-banner">
        <span className="spinner" aria-hidden="true" />
        <span>
          Searching medical databases
          {query ? ` for "${query}"` : ''}...
        </span>
      </div>

      <div className="skeleton-card">
        <div className="skeleton-line skeleton-badge" />
        <div className="skeleton-line skeleton-title" />
        <div className="skeleton-line skeleton-subtitle" />

        <div className="skeleton-grid">
          <div className="skeleton-box" />
          <div className="skeleton-box" />
          <div className="skeleton-box" />
        </div>

        <div className="skeleton-accordions">
          <div className="skeleton-accordion" />
          <div className="skeleton-accordion" />
          <div className="skeleton-accordion" />
          <div className="skeleton-accordion" />
        </div>
      </div>
    </section>
  );
}
