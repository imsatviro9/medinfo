import React from 'react';
import Accordion from './Accordion';

const safeText = (value) =>
  typeof value === 'string' && value.trim()
    ? value.trim()
    : 'Information not available';

const SOURCE_LABELS = {
  'local-india': 'local-india',
  openFDA: 'openFDA',
  dailymed: 'dailymed',
  'ai-generated': 'ai-generated',
  merged: 'merged',
};

/**
 * Displays complete normalized medicine information with source badge,
 * AI notice (when applicable), and collapsible sections.
 */
export default function MedicineCard({ medicine }) {
  if (!medicine) return null;

  const brandName = safeText(medicine.name?.brand);
  const genericName = safeText(medicine.name?.generic);
  const displayTitle =
    medicine.name?.display ||
    medicine.name?.brand ||
    medicine.name?.generic ||
    medicine.query ||
    'Unknown Medicine';

  const ingredients =
    Array.isArray(medicine.activeIngredients) &&
    medicine.activeIngredients.length > 0
      ? medicine.activeIngredients.join(', ')
      : 'Information not available';

  const strength = safeText(medicine.strength);
  const manufacturer = safeText(medicine.manufacturer);
  const category = safeText(medicine.category);

  const sourceKey = medicine.source || 'openFDA';
  const sourceLabel = SOURCE_LABELS[sourceKey] || sourceKey;
  const isAiGenerated =
    sourceKey === 'ai-generated' || Boolean(medicine.aiAssisted);

  const sections = [
    {
      key: 'uses',
      title: 'Uses / Indications',
      content: medicine.uses,
      defaultOpen: true,
      tone: 'primary',
      icon: '🩺',
    },
    {
      key: 'dosage',
      title: 'Dosage & Administration',
      content: medicine.dosage,
      defaultOpen: true,
      tone: 'primary',
      icon: '💊',
    },
    {
      key: 'sideEffects',
      title: 'Side Effects',
      content: medicine.sideEffects,
      defaultOpen: false,
      tone: 'warning',
      icon: '⚠️',
    },
    {
      key: 'warnings',
      title: 'Warnings & Precautions',
      content: medicine.warnings,
      defaultOpen: false,
      tone: 'warning',
      icon: '🛡️',
    },
    {
      key: 'contraindications',
      title: 'Contraindications',
      content: medicine.contraindications,
      defaultOpen: false,
      tone: 'danger',
      icon: '🚫',
    },
    {
      key: 'drugInteractions',
      title: 'Drug Interactions',
      content: medicine.drugInteractions,
      defaultOpen: false,
      tone: 'warning',
      icon: '🔄',
    },
    {
      key: 'pregnancyBreastfeeding',
      title: 'Pregnancy & Breastfeeding Information',
      content: medicine.pregnancyBreastfeeding,
      defaultOpen: false,
      tone: 'info',
      icon: '🤰',
    },
    {
      key: 'storage',
      title: 'Storage Information',
      content: medicine.storage,
      defaultOpen: false,
      tone: 'info',
      icon: '📦',
    },
  ];

  return (
    <article className="medicine-card" aria-label={`Details for ${displayTitle}`}>
      <div className="medicine-card-header">
        <div className="medicine-title-block">
          <div className="badge-row">
            <span
              className={`med-badge source-badge source-${sourceKey}`}
              title={
                Array.isArray(medicine.sourceDetails) &&
                medicine.sourceDetails.length > 0
                  ? `Sources: ${medicine.sourceDetails.join(', ')}`
                  : undefined
              }
            >
              Source: {sourceLabel}
            </span>

            {Array.isArray(medicine.sourceDetails) &&
              medicine.sourceDetails.length > 1 && (
                <span className="med-badge med-badge-subtle">
                  {medicine.sourceDetails.join(' + ')}
                </span>
              )}

            {medicine.resolvedFrom && (
              <span className="med-badge med-badge-teal">
                Matched via {medicine.resolvedFrom}
              </span>
            )}
          </div>

          <h2 className="medicine-title">{displayTitle}</h2>

          <div className="name-pair">
            <span>
              <strong>Brand Name:</strong> {brandName}
            </span>
            <span className="dot-sep" aria-hidden="true">
              •
            </span>
            <span>
              <strong>Generic Name:</strong> {genericName}
            </span>
          </div>
        </div>
      </div>

      {isAiGenerated && (
        <div className="ai-notice" role="note">
          <span aria-hidden="true">ℹ️</span>
          <span>
            AI-generated information. Verify with a doctor or pharmacist.
          </span>
        </div>
      )}

      <div className="medicine-meta-grid medicine-meta-grid-4">
        <div className="meta-box">
          <span className="meta-label">Active Ingredient(s)</span>
          <span className="meta-value">{ingredients}</span>
        </div>

        <div className="meta-box">
          <span className="meta-label">Strength</span>
          <span className="meta-value">{strength}</span>
        </div>

        <div className="meta-box">
          <span className="meta-label">Category</span>
          <span className="meta-value">{category}</span>
        </div>

        <div className="meta-box">
          <span className="meta-label">Manufacturer</span>
          <span className="meta-value">{manufacturer}</span>
        </div>
      </div>

      <div className="accordion-list">
        {sections.map((section) => (
          <Accordion
            key={section.key}
            title={section.title}
            icon={section.icon}
            content={section.content}
            defaultOpen={section.defaultOpen}
            tone={section.tone}
          />
        ))}
      </div>
    </article>
  );
}
