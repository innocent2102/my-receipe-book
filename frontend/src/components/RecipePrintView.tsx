'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from '../i18n/LanguageProvider';
import { recipePdfContent, type RecipePdfSource } from '../lib/recipePdf';
import { useDisplaySystem } from '../lib/measurementPreference';

/**
 * Text-only copy of the recipe used when the page is printed. It is rendered straight into
 * <body> so the print styles in globals.css can hide everything else (header, photo, video,
 * buttons) and print the same content as the PDF download.
 */
export function RecipePrintView({ recipe }: { recipe: RecipePdfSource }) {
  const { t, locale } = useTranslation();
  const [system] = useDisplaySystem();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;

  const content = recipePdfContent(recipe, t, locale, system);
  return createPortal(
    <article className="recipe-print" data-testid="recipe-print" aria-hidden="true">
      <h1>{content.title}</h1>
      {content.facts.length > 0 ? <p className="recipe-print-facts">{content.facts.join('   ·   ')}</p> : null}
      {content.ingredients.length > 0 ? (
        <section>
          <h2>{content.headings.ingredients}</h2>
          <ul>
            {content.ingredients.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {content.steps.length > 0 ? (
        <section>
          <h2>{content.headings.instructions}</h2>
          <ol>
            {content.steps.map((step, index) => (
              <li key={index}>{step}</li>
            ))}
          </ol>
        </section>
      ) : null}
      {content.source ? <p className="recipe-print-source">{content.source}</p> : null}
    </article>,
    document.body
  );
}
