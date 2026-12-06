import React from 'react';

/**
 * Site footer with required educational medical disclaimer and manufacturer note.
 */
export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="container footer-inner">
        <p className="footer-brand">
          <strong>Medinfo</strong> — Open Medicine Information Reference
        </p>
        <p className="footer-disclaimer">
          Medinfo provides information for educational purposes only and is not a
          substitute for professional medical advice. Always consult a doctor or
          pharmacist.
        </p>
        <p className="footer-manufacturer-note">
          Brand data may vary by manufacturer. Verify with a pharmacist.
        </p>
      </div>
    </footer>
  );
}
