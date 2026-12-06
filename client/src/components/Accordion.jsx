import React, { useState } from 'react';

/**
 * Reusable accessible collapsible accordion section for medicine details.
 */
export default function Accordion({
  title,
  icon,
  content,
  defaultOpen = false,
  tone = 'default',
}) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const text = typeof content === 'string' ? content.trim() : '';
  const isAvailable = Boolean(text);

  return (
    <div
      className={`accordion-item ${isOpen ? 'open' : ''} tone-${tone}`}
    >
      <button
        type="button"
        className="accordion-trigger"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
      >
        <span className="accordion-title-wrap">
          {icon && (
            <span className="accordion-icon" aria-hidden="true">
              {icon}
            </span>
          )}
          <span className="accordion-title">{title}</span>
          {!isAvailable && (
            <span className="unavailable-pill">Not listed</span>
          )}
        </span>
        <span className="accordion-chevron" aria-hidden="true">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </span>
      </button>

      {isOpen && (
        <div className="accordion-panel">
          {isAvailable ? (
            <p className="accordion-text">{text}</p>
          ) : (
            <p className="accordion-empty">Information not available</p>
          )}
        </div>
      )}
    </div>
  );
}
